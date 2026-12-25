import { randomBytes } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, all, get, run, tx, norm, hashPw, checkPw, nextStudentNo, addQuiz, day } from './db.js';
import { enqueue, notify, notifyStaff, prefsOf, pushKey, unreadOf } from './push.js';
import { validSub } from './webpush.js';

/* ---------- التحقق من المدخلات ---------- */
const fail = (status, msg) => { throw Object.assign(new Error(msg), { status }); };
function str(v, name, min = 1, max = 255) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min) fail(400, min > 1 ? `${name}: ${min} أحرف على الأقل` : `${name} مطلوب`);
  if (s.length > max) fail(400, `${name}: الحد الأقصى ${max} حرف`);
  return s;
}
const opt = (v, max = 255) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const oneOf = (v, list, name) => (list.includes(v) ? v : fail(400, `${name}: قيمة غير صالحة`));
function email(v) {
  const s = str(v, 'البريد الإلكتروني').toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : fail(400, 'البريد الإلكتروني غير صحيح');
}
function link(v, name) {
  const s = opt(v, 1000);
  return !s || /^(https:\/\/|\/(?!\/))/.test(s) ? s : fail(400, `${name}: لازم يبدأ بـ https://`);
}
const date = (v, name) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : fail(400, `${name}: تاريخ غير صالح`));
const pass = (v) => (typeof v === 'string' && v.length >= 8 && v.length <= 200 ? v : fail(400, 'كلمة المرور: 8 أحرف على الأقل'));

const setting = (k) => get('SELECT v FROM settings WHERE k=?', k)?.v;
const PROFILE = ['id', 'first', 'last', 'email', 'phone', 'country', 'nationality', 'education', 'division', 'telegram', 'role', 'student_no', 'created'];
const me = (u) => ({ ...Object.fromEntries(PROFILE.map((k) => [k, u[k]])), can_edit: u.role === 'admin' || !!get('SELECT 1 x FROM teacher_courses WHERE user_id=? AND edit=1', u.id) });

const hits = new Map();
export function limit(key, max, ms = 9e5) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < ms);
  if (list.length >= max) fail(429, 'محاولات كثيرة. انتظر ربع ساعة ثم حاول مجددًا.');
  if (hits.size > 5000) hits.clear();
  list.push(now);
  hits.set(key, list);
}
function session(c, uid) {
  const t = randomBytes(32).toString('base64url');
  run('INSERT INTO sessions VALUES(?,?,?)', c.sha(t), uid, Date.now() + 30 * 864e5);
  c.cookie(t, 30 * 86400);
}

/* ---------- صلاحيات المحتوى ---------- */
const VIS = "(c.division='all' OR c.division=? OR ?='admin' OR c.id IN (SELECT course_id FROM teacher_courses WHERE user_id=?))";
const vis = (u) => [u.division, u.role, u.id];
/** هل المقرر تحت مسؤولية هذا الحساب؟ edit: هل يضيف ويعدّل فيه أيضًا؟ */
const owns = (u, course, edit = false) => u.role === 'admin' || !!get('SELECT 1 x FROM teacher_courses WHERE user_id=? AND course_id=? AND edit>=?', u.id, course, edit ? 1 : 0);
const mustEdit = (u, course) => owns(u, course, true) || fail(403, 'هذا المقرر ليس ضمن صلاحياتك');
const OWN = "(?='admin' OR c.id IN (SELECT course_id FROM teacher_courses WHERE user_id=?))";
const courseFor = (u, id) => get(`SELECT c.* FROM courses c WHERE c.id=? AND ${VIS}`, id, ...vis(u)) || fail(404, 'المقرر غير موجود');
function lessonFor(u, id) {
  const l = get(`SELECT l.*, c.title course, c.term FROM lessons l JOIN courses c ON c.id=l.course_id WHERE l.id=? AND ${VIS}`, id, ...vis(u)) || fail(404, 'الدرس غير موجود');
  if (l.date > day() && !owns(u, l.course_id)) fail(403, `هذا الدرس يُفتح يوم ${l.date}`);
  return l;
}
const lessonsOf = (u, extra = '', ...a) => all(`SELECT l.id,l.course_id,l.pos,l.title,l.date,l.teacher,c.title course,c.term,c.kind,(p.lesson_id IS NOT NULL) done
  FROM lessons l JOIN courses c ON c.id=l.course_id LEFT JOIN progress p ON p.lesson_id=l.id AND p.user_id=?
  WHERE ${VIS} ${extra} ORDER BY l.date,l.course_id,l.pos`, u.id, ...vis(u), ...a);
function streak(u) {
  const days = new Set(all('SELECT DISTINCT done_on d FROM progress WHERE user_id=?', u.id).map((r) => r.d));
  let n = 0, i = days.has(day()) ? 0 : -1;
  while (days.has(day(i))) { n++; i--; }
  return n;
}

/* ---------- الاختبارات ---------- */
const GRACE = 20_000;
const gradeName = (p) => (p >= 85 ? 'ممتاز' : p >= 75 ? 'جيد جدًا' : p >= 65 ? 'جيد' : p >= 50 ? 'مقبول' : 'لم يجتز');
const pct = (s, t) => (t ? Math.round((s / t) * 100) : 0);
const quizRow = (id) => get('SELECT * FROM quizzes WHERE id=?', id);

function finish(a, quiz) {
  const saved = JSON.parse(a.answers);
  const qs = all('SELECT * FROM quiz_questions WHERE quiz_id=? ORDER BY id', quiz.id);
  const score = qs.filter((q) => JSON.parse(q.correct).join() === [...(saved[q.id] || [])].sort((x, y) => x - y).join()).length;
  run('UPDATE attempts SET submitted=?,score=?,total=? WHERE id=? AND submitted IS NULL', Date.now(), score, qs.length, a.id);
}
function deadline(a, q) {
  const ends = [];
  if (q.minutes) ends.push(a.started + q.minutes * 60e3);
  if (q.closes) ends.push(new Date(q.closes + 'T23:59:59').getTime());
  return ends.length ? Math.min(...ends) : null;
}
// أي محاولة انتهى وقتها تُسلَّم تلقائيًا بآخر إجابات محفوظة
function settle(a, q) {
  const d = deadline(a, q);
  if (a.submitted || !d || Date.now() <= d + GRACE) return a;
  finish(a, q);
  return get('SELECT * FROM attempts WHERE id=?', a.id);
}
const settleAll = (u) => all('SELECT * FROM attempts WHERE user_id=? AND submitted IS NULL', u.id).forEach((a) => settle(a, quizRow(a.quiz_id)));
const quizFor = (u, id) => get(`SELECT q.*, c.title course FROM quizzes q JOIN courses c ON c.id=q.course_id WHERE q.id=? AND ${VIS}`, id, ...vis(u)) || fail(404, 'الاختبار غير موجود');
const attemptFor = (u, id) => get('SELECT * FROM attempts WHERE id=? AND user_id=?', id, u.id) || fail(404, 'المحاولة غير موجودة');

function cleanAnswers(quizId, input) {
  const out = {};
  for (const q of all('SELECT id,type,options FROM quiz_questions WHERE quiz_id=?', quizId)) {
    const n = JSON.parse(q.options).length, v = input?.[q.id];
    if (!Array.isArray(v)) continue;
    const ok = [...new Set(v)].filter((i) => Number.isInteger(i) && i >= 0 && i < n);
    if (ok.length) out[q.id] = q.type === 'single' ? ok.slice(0, 1) : ok;
  }
  return out;
}
function quizList(u, kind, courseId = null) {
  settleAll(u);
  const today = day();
  return all(`SELECT q.id,q.title,q.kind,q.minutes,q.opens,q.closes,q.course_id,q.lesson_id,c.title course,c.term,
      (SELECT COUNT(*) FROM quiz_questions x WHERE x.quiz_id=q.id) count
    FROM quizzes q JOIN courses c ON c.id=q.course_id
    WHERE q.kind=? AND ${VIS} AND (? IS NULL OR q.course_id=?) ORDER BY q.opens,q.id`, kind, ...vis(u), courseId, courseId)
    .map((q) => {
      const a = get('SELECT id,submitted,score,total FROM attempts WHERE quiz_id=? AND user_id=? ORDER BY submitted IS NULL DESC, id DESC LIMIT 1', q.id, u.id);
      const state = a?.submitted ? 'done' : q.opens && q.opens > today ? 'soon' : q.closes && q.closes < today ? 'closed' : a ? 'running' : 'open';
      return { ...q, state, attempt: a || null };
    });
}
function degrees(u) {
  settleAll(u);
  const rows = all(`SELECT q.id,q.title,c.term,c.title course,a.score,a.total FROM quizzes q JOIN courses c ON c.id=q.course_id
    LEFT JOIN attempts a ON a.quiz_id=q.id AND a.user_id=? AND a.submitted IS NOT NULL
    WHERE q.kind='exam' AND ${VIS} ORDER BY c.term,q.id`, u.id, ...vis(u));
  return [1, 2, 3, 4].map((term) => {
    const exams = rows.filter((r) => r.term === term).map((r) => {
      const percent = r.total == null ? null : pct(r.score, r.total);
      return { ...r, percent, grade: percent == null ? null : gradeName(percent) };
    });
    const taken = exams.filter((e) => e.percent != null);
    const score = taken.reduce((s, e) => s + e.score, 0), total = taken.reduce((s, e) => s + e.total, 0);
    const percent = pct(score, total);
    return { term, exams, score, total, percent, grade: taken.length ? gradeName(percent) : null,
      certified: exams.length > 0 && taken.length === exams.length && taken.every((e) => e.percent >= 50) };
  });
}

/* ---------- المرفقات ---------- */
const FILES = {
  question: { table: 'attachments', key: 'question_id', url: '/api/attachments/' },
  ticket: { table: 'ticket_files', key: 'ticket_id', url: '/api/ticket-files/' },
};
function filesOf(kind, id) {
  const { table, key, url } = FILES[kind];
  const list = all(`SELECT id,side,name,mime,size FROM ${table} WHERE ${key}=? ORDER BY id`, id).map((f) => ({ ...f, url: url + f.id }));
  return { files: list.filter((f) => f.side === 'q'), answer_files: list.filter((f) => f.side === 'a') };
}

/* ---------- أسئلة الطلاب ---------- */
function questions(u, where = '', ...args) {
  return all(`SELECT q.id,q.text,q.anon,q.answer,q.answered_at,q.created,q.user_id,q.lesson_id,l.title lesson,c.title course,c.id course_id,c.term,
      us.first||' '||us.last author,(f.user_id IS NOT NULL) fav
    FROM questions q JOIN lessons l ON l.id=q.lesson_id JOIN courses c ON c.id=l.course_id JOIN users us ON us.id=q.user_id
    LEFT JOIN favs f ON f.question_id=q.id AND f.user_id=?
    WHERE ${VIS} ${where} ORDER BY q.id DESC LIMIT 200`, u.id, ...vis(u), ...args)
    .map(({ user_id, ...q }) => {
      const hide = q.anon && u.role !== 'admin' && user_id !== u.id;
      const { files, answer_files } = filesOf('question', q.id);
      return {
        ...q, mine: user_id === u.id, author: hide ? 'طالب (مجهول)' : q.author,
        // اسم الملف قد يكشف صاحب السؤال المجهول
        files: files.map((f, i) => (hide ? { ...f, name: `مرفق ${i + 1}` } : f)), answer_files,
      };
    });
}
const questionFor = (u, id) => questions(u, 'AND q.id=?', id)[0] || fail(404, 'السؤال غير موجود');

/* ---------- رفع المرفقات ---------- */
const MAX_FILES = 3, MAX_SIZE = 5e6;
const upload = (f) => join(DATA, 'uploads', f);
const unlink = (list) => list.forEach((x) => { try { unlinkSync(upload(x.file)); } catch { /* الملف محذوف من قبل */ } });
// النوع من محتوى الملف نفسه، وليس من اسمه أو ما يرسله المتصفح
function sniff(b) {
  const s = b.subarray(0, 12).toString('latin1');
  return s.startsWith('%PDF-') ? 'application/pdf' : s.startsWith('\xff\xd8\xff') ? 'image/jpeg' : s.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png'
    : s.startsWith('RIFF') && s.endsWith('WEBP') ? 'image/webp' : fail(400, 'المرفقات: صور JPG أو PNG أو WebP، أو ملفات PDF فقط');
}
/** يحفظ النص ومرفقاته معًا أو لا يحفظ شيئًا. kind: سؤال أو رسالة. side: ‏q للطالب و a للرد */
function saveWithFiles({ user, body, files }, kind, side, parent, save) {
  const { table, key } = FILES[kind];
  const old = parent ? all(`SELECT id,file FROM ${table} WHERE ${key}=? AND side=?`, parent, side) : [];
  const drop = new Set([body.drop ?? []].flat().map(Number)), gone = old.filter((x) => drop.has(x.id));
  if (old.length - gone.length + files.length > MAX_FILES) fail(400, `المرفقات: ${MAX_FILES} ملفات بحد أقصى`);
  const add = files.map(({ name, data }) => {
    if (!data.length) fail(400, 'أحد المرفقات فارغ');
    if (data.length > MAX_SIZE) fail(400, 'حجم المرفق: 5 ميجابايت بحد أقصى');
    const clean = name.replace(/^.*[\\/]/, '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(-100).toWellFormed();
    return { data, name: clean || 'مرفق', mime: sniff(data), file: randomBytes(16).toString('hex') };
  });
  if (add.length) limit('files' + user.id, 40);
  try {
    for (const f of add) writeFileSync(upload(f.file), f.data);
    tx(() => {
      const id = save() ?? parent;
      for (const x of gone) run(`DELETE FROM ${table} WHERE id=?`, x.id);
      for (const f of add) run(`INSERT INTO ${table}(${key},side,name,file,mime,size) VALUES(?,?,?,?,?,?)`, id, side, f.name, f.file, f.mime, f.data.length);
    });
  } catch (e) { unlink(add); throw e; }
  unlink(gone);
  return {};
}
const sendAttachment = (c, row, name) => c.file(upload(row.file), row.mime, { 'Cache-Control': 'private, no-store', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (x) => '%' + x.charCodeAt(0).toString(16))}` });

/* ---------- تفضيلات الإشعارات ---------- */
function zone(v) { try { return typeof v === 'string' && v && v.length < 60 ? new Intl.DateTimeFormat('en', { timeZone: v }).resolvedOptions().timeZone : ''; } catch { return ''; } }
const savePrefs = (uid, p) => run(`INSERT INTO notif_prefs VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
  daily=excluded.daily,exams=excluded.exams,replies=excluded.replies,news=excluded.news,hour=excluded.hour,tz=excluded.tz`, uid, p.daily, p.exams, p.replies, p.news, p.hour, p.tz);

/* ---------- حسابات المدرسين ---------- */
const siteUrl = () => process.env.BASE_URL?.replace(/\/$/, '') || `http://localhost:${process.env.PORT || 4310}`;
function resetLink(c, uid, ms) {
  const t = randomBytes(32).toString('base64url');
  run('INSERT INTO resets VALUES(?,?,?)', c.sha(t), uid, Date.now() + ms);
  return `${siteUrl()}/reset/password?token=${t}`;
}
const teacherOf = (id) => get("SELECT * FROM users WHERE id=? AND role='teacher'", id) || fail(404, 'المدرس غير موجود');
function invite(c, u) {
  run('DELETE FROM resets WHERE user_id=?', u.id); // الرابط الأخير فقط يعمل
  const link = resetLink(c, u.id, 7 * 864e5);
  c.mail(u.email, 'حسابك كمدرس', `اختر كلمة المرور من هذا الرابط خلال 7 أيام: ${link}`);
  return { id: u.id, link };
}
function assign(uid, body) {
  const ids = [...new Set((Array.isArray(body.courses) ? body.courses : []).map(Number))];
  if (!ids.length) fail(400, 'اختر مقررًا واحدًا على الأقل');
  for (const id of ids) if (!get('SELECT 1 x FROM courses WHERE id=?', Number.isInteger(id) ? id : 0)) fail(400, 'أحد المقررات غير موجود');
  run('DELETE FROM teacher_courses WHERE user_id=?', uid);
  for (const id of ids) run('INSERT INTO teacher_courses VALUES(?,?,?)', uid, id, body.edit ? 1 : 0);
}

/* ---------- قائمة الطلاب ---------- */
const PER_PAGE = 50;
const LAST = '(SELECT MAX(done_on) FROM progress p WHERE p.user_id=u.id)';
const ORDER = { new: 'u.id DESC', name: 'norm(u.first||\' \'||u.last),u.id', active: `${LAST} DESC NULLS LAST,u.id DESC`, idle: `${LAST} ASC NULLS FIRST,u.id` };
function students(q) {
  const w = ["u.role='student'"], a = [];
  // كل كلمة لازم تظهر في الاسم أو البريد أو الرقم أو الهاتف، بأي ترتيب
  for (const word of norm(opt(q.q, 100)).split(' ').filter(Boolean)) { w.push("instr(norm(u.first||' '||u.last||' '||u.email||' '||COALESCE(u.student_no,'')||' '||u.phone),?)>0"); a.push(word); }
  if (['men', 'women'].includes(q.division)) { w.push('u.division=?'); a.push(q.division); }
  if (q.active === 'week') { w.push(`${LAST}>=?`); a.push(day(-7)); }
  if (q.active === 'idle') { w.push(`${LAST}<?`); a.push(day(-14)); }
  if (q.active === 'never') w.push(`${LAST} IS NULL`);
  const where = w.join(' AND '), total = get(`SELECT COUNT(*) n FROM users u WHERE ${where}`, ...a).n;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE)), page = Math.min(pages, Math.max(1, Math.trunc(Number(q.page)) || 1));
  const order = Object.hasOwn(ORDER, q.sort ?? '') ? ORDER[q.sort] : ORDER.new;
  // الأرقام تُحسب لصفوف الصفحة وحدها
  const rows = all(`SELECT u.id,u.first,u.last,u.email,u.student_no,u.division,u.country,u.created,
      (SELECT COUNT(*) FROM progress p WHERE p.user_id=u.id) done,${LAST} last_on,
      (SELECT ROUND(AVG(100.0*a.score/a.total)) FROM attempts a JOIN quizzes q ON q.id=a.quiz_id WHERE a.user_id=u.id AND q.kind='exam' AND a.submitted IS NOT NULL) avg
    FROM (SELECT u.id,ROW_NUMBER() OVER (ORDER BY ${order}) rn FROM users u WHERE ${where} ORDER BY rn LIMIT ${PER_PAGE} OFFSET ?) x JOIN users u ON u.id=x.id ORDER BY x.rn`, ...a, (page - 1) * PER_PAGE);
  return { rows, total, page, pages };
}

const P = 'public', S = 'user', T = 'teacher', A = 'admin';

export const routes = [
  /* ================= عام ================= */
  ['GET', '/api/public', P, () => ({
    registration_open: setting('registration_open') === '1',
    plan: all('SELECT title,term,kind,division FROM courses ORDER BY kind DESC,term,id'),
  })],
  ['GET', '/api/me', P, ({ user }) => ({
    user: user ? me(user) : null,
    unread: user ? unreadOf(user) : 0,
  })],
  ['POST', '/api/register', P, (c) => {
    if (setting('registration_open') !== '1') fail(403, 'التسجيل مغلق حاليًا. تابع قنواتنا لمعرفة موعد الدفعة القادمة.');
    limit('reg' + c.ip, 10);
    const b = c.body, e = email(b.email);
    if (b.terms !== 'on') fail(400, 'وافق على الشروط وسياسة الخصوصية للمتابعة');
    if (get('SELECT 1 x FROM users WHERE email=?', e)) fail(409, 'هذا البريد مسجل بالفعل. جرّب تسجيل الدخول.');
    const phone = str(b.phone, 'رقم الهاتف', 5, 16);
    if (!/^\+?\d+$/.test(phone)) fail(400, 'رقم الهاتف: أرقام فقط');
    const id = Number(run('INSERT INTO users(first,last,email,phone,country,nationality,education,division,telegram,student_no,pw) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      str(b.first, 'الاسم الأول', 2, 50), str(b.last, 'الاسم الأخير', 2, 50), e, phone,
      str(b.country, 'بلد الإقامة', 2, 60), str(b.nationality, 'الجنسية', 2, 60), str(b.education, 'المستوى التعليمي', 2, 40),
      oneOf(b.division, ['men', 'women'], 'الشعبة'), opt(b.telegram, 60), nextStudentNo(), hashPw(pass(b.password))).lastInsertRowid);
    session(c, id);
    return { user: me(get('SELECT * FROM users WHERE id=?', id)) };
  }],
  ['POST', '/api/login', P, (c) => {
    const e = email(c.body.email), key = 'login' + c.ip + e;
    limit(key, 10);
    const u = get('SELECT * FROM users WHERE email=?', e);
    if (!u || typeof c.body.password !== 'string' || !checkPw(c.body.password.slice(0, 200), u.pw)) fail(401, 'البريد أو كلمة المرور غير صحيحة');
    hits.delete(key);
    session(c, u.id);
    return { user: me(u) };
  }],
  ['POST', '/api/logout', P, (c) => {
    if (c.token) run('DELETE FROM sessions WHERE hash=?', c.sha(c.token));
    c.cookie('', 0);
    return {};
  }],
  ['POST', '/api/reset/request', P, (c) => {
    const e = email(c.body.email);
    limit('reset' + c.ip, 5);
    const u = get('SELECT id FROM users WHERE email=?', e);
    if (u) {
      c.mail(e, 'استعادة كلمة المرور', `افتح الرابط خلال ساعة: ${resetLink(c, u.id, 36e5)}`);
    }
    return {}; // نفس الرد دائمًا حتى لا نكشف البريد المسجل
  }],
  ['POST', '/api/reset/confirm', P, (c) => {
    const r = get('SELECT * FROM resets WHERE hash=? AND expires>?', c.sha(str(c.body.token, 'الرابط')), Date.now()) || fail(400, 'الرابط غير صالح أو انتهت مدته');
    const pw = hashPw(pass(c.body.password));
    tx(() => {
      run('UPDATE users SET pw=? WHERE id=?', pw, r.user_id);
      run('DELETE FROM resets WHERE user_id=?', r.user_id);
      run('DELETE FROM sessions WHERE user_id=?', r.user_id);
    });
    return {};
  }],
  ['POST', '/api/pledges', P, (c) => {
    limit('pledge' + c.ip, 10);
    const n = Number(c.body.students);
    if (!Number.isInteger(n) || n < 1 || n > 1000) fail(400, 'عدد الطلاب: رقم صحيح من 1 إلى 1000');
    run('INSERT INTO pledges(name,email,students,gift_to) VALUES(?,?,?,?)', str(c.body.name, 'الاسم', 2, 100), email(c.body.email), n, c.body.gift_to ? email(c.body.gift_to) : '');
    return {};
  }],

  /* ================= الطالب ================= */
  ['GET', '/api/dashboard', S, ({ user, query }) => {
    const today = day(), d = query.day ? date(query.day, 'اليوم') : today;
    const open = lessonsOf(user, 'AND l.date<=?', today);
    const missed = open.filter((l) => !l.done && l.date < today);
    return {
      day: d, today, lessons: lessonsOf(user, 'AND l.date=?', d), missed: missed.slice(0, 6), missed_count: missed.length,
      done: open.filter((l) => l.done).length, open: open.length, streak: streak(user), next: open.find((l) => !l.done) || null,
      exams: quizList(user, 'exam').filter((q) => ['open', 'running', 'soon'].includes(q.state)).slice(0, 3),
    };
  }],
  ['GET', '/api/channels', S, () => ({ admin: setting('admin_channel'), group: setting('group_channel') })],
  ['GET', '/api/schedule', S, ({ user, query }) => {
    const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month || '') ? query.month : day().slice(0, 7);
    return { month: m, today: day(), lessons: lessonsOf(user, 'AND substr(l.date,1,7)=?', m), exams: quizList(user, 'exam').filter((q) => q.opens?.startsWith(m)) };
  }],
  ['GET', '/api/courses', S, ({ user }) => all(`SELECT c.*,COUNT(l.id) lessons,COUNT(p.lesson_id) done FROM courses c LEFT JOIN lessons l ON l.course_id=c.id
    LEFT JOIN progress p ON p.lesson_id=l.id AND p.user_id=? WHERE ${VIS} GROUP BY c.id ORDER BY c.term,c.id`, user.id, ...vis(user))],
  ['GET', '/api/courses/:id', S, ({ user, params }) => {
    const course = courseFor(user, params.id);
    return {
      course, today: day(), lessons: lessonsOf(user, 'AND l.course_id=?', course.id), exercises: quizList(user, 'exercise', course.id),
      files: [...all('SELECT title,url FROM files WHERE course_id=? ORDER BY id', course.id),
        ...all("SELECT 'كتاب درس: '||title title,pdf url FROM lessons WHERE course_id=? AND pdf<>'' AND (date<=? OR ?='admin')", course.id, day(), user.role)],
    };
  }],
  ['GET', '/api/lessons/:id', S, ({ user, params }) => {
    const l = lessonFor(user, params.id), today = day();
    const sib = lessonsOf(user, 'AND l.course_id=?', l.course_id);
    const i = sib.findIndex((x) => x.id === l.id), nx = sib[i + 1];
    return {
      lesson: l, today, done: !!sib[i].done, prev: sib[i - 1]?.id || null, next: nx && nx.date <= today ? nx.id : null, siblings: sib,
      notes: all('SELECT id,at_sec,text FROM notes WHERE user_id=? AND lesson_id=? ORDER BY COALESCE(at_sec,999999),id', user.id, l.id),
      recitations: all('SELECT id,feedback,created FROM recitations WHERE user_id=? AND lesson_id=? ORDER BY id DESC', user.id, l.id),
      questions: questions(user, 'AND q.lesson_id=?', l.id),
      exercises: quizList(user, 'exercise', l.course_id).filter((q) => q.lesson_id === l.id),
    };
  }],
  ['POST', '/api/lessons/:id/done', S, ({ user, params, body }) => {
    const l = lessonFor(user, params.id);
    if (body.done) run('INSERT OR IGNORE INTO progress VALUES(?,?,?)', user.id, l.id, day());
    else run('DELETE FROM progress WHERE user_id=? AND lesson_id=?', user.id, l.id);
    return {};
  }],
  ['POST', '/api/lessons/:id/notes', S, ({ user, params, body }) => {
    const l = lessonFor(user, params.id);
    const t = Number.isInteger(body.at_sec) && body.at_sec >= 0 ? body.at_sec : null;
    run('INSERT INTO notes(user_id,lesson_id,at_sec,text) VALUES(?,?,?,?)', user.id, l.id, t, str(body.text, 'الملاحظة', 1, 2000));
    return {};
  }],
  ['DELETE', '/api/notes/:id', S, ({ user, params }) => { run('DELETE FROM notes WHERE id=? AND user_id=?', params.id, user.id); return {}; }],

  ['POST', '/api/lessons/:id/recitations', S, ({ user, params, body, req }) => {
    const l = lessonFor(user, params.id);
    if (!l.recite) fail(400, 'التسميع غير مفعّل لهذا الدرس');
    const mime = oneOf((req.headers['content-type'] || '').split(';')[0], ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'], 'نوع الملف');
    if (!body.length) fail(400, 'التسجيل فارغ');
    if (get('SELECT COUNT(*) n FROM recitations WHERE user_id=? AND lesson_id=?', user.id, l.id).n >= 10) fail(400, 'وصلت للحد الأقصى (10 تسجيلات). احذف تسجيلًا قديمًا.');
    const f = randomBytes(16).toString('hex');
    writeFileSync(join(DATA, 'uploads', f), body);
    run('INSERT INTO recitations(user_id,lesson_id,file,mime) VALUES(?,?,?,?)', user.id, l.id, f, mime);
    notifyStaff(user, l.course_id, 'تسميع جديد ينتظر ملاحظاتك', `${l.course}: ${l.title}`, '/admin/inbox?tab=recitations');
    return {};
  }, { raw: true }],
  ['GET', '/api/recitations/:id/audio', S, ({ user, params, file }) => {
    const r = get('SELECT r.*,l.course_id FROM recitations r JOIN lessons l ON l.id=r.lesson_id WHERE r.id=?', params.id);
    if (!r || (r.user_id !== user.id && !owns(user, r.course_id))) fail(404, 'غير موجود');
    file(join(DATA, 'uploads', r.file), r.mime, { 'Cache-Control': 'private, no-store' });
  }],
  ['DELETE', '/api/recitations/:id', S, ({ user, params }) => {
    const r = get('SELECT * FROM recitations WHERE id=? AND user_id=?', params.id, user.id) || fail(404, 'غير موجود');
    run('DELETE FROM recitations WHERE id=?', r.id);
    try { unlinkSync(join(DATA, 'uploads', r.file)); } catch { /* الملف محذوف من قبل */ }
    return {};
  }],

  ['GET', '/api/questions', S, ({ user, query }) => {
    const w = [], a = [];
    if (query.tab === 'mine') { w.push('AND q.user_id=?'); a.push(user.id); }
    if (query.tab === 'fav') w.push('AND f.user_id IS NOT NULL');
    if (query.course) { w.push('AND c.id=?'); a.push(Number(query.course) || 0); }
    if (query.state === 'answered') w.push('AND q.answer IS NOT NULL');
    if (query.state === 'waiting') w.push('AND q.answer IS NULL');
    if (query.q) { w.push("AND (instr(q.text,?)>0 OR instr(COALESCE(q.answer,''),?)>0)"); a.push(query.q, query.q); }
    return questions(user, w.join(' '), ...a);
  }],
  ['GET', '/api/questions/:id', S, ({ user, params }) => questionFor(user, params.id)],
  ['POST', '/api/lessons/:id/questions', S, (c) => {
    const l = lessonFor(c.user, c.params.id), text = str(c.body.text, 'السؤال', 5, 2000);
    return saveWithFiles(c, 'question', 'q', null, () => {
      const id = Number(run('INSERT INTO questions(user_id,lesson_id,text,anon) VALUES(?,?,?,?)', c.user.id, l.id, text, c.body.anon ? 1 : 0).lastInsertRowid);
      notifyStaff(c.user, l.course_id, `سؤال جديد: ${l.course}`, text, '/admin/inbox');
      return id;
    });
  }, { form: true }],
  ['PUT', '/api/questions/:id', S, (c) => {
    const q = get('SELECT id FROM questions WHERE id=? AND user_id=? AND answer IS NULL', c.params.id, c.user.id) || fail(400, 'لا يمكن تعديل سؤال تمت إجابته');
    const text = str(c.body.text, 'السؤال', 5, 2000);
    return saveWithFiles(c, 'question', 'q', q.id, () => { run('UPDATE questions SET text=?,anon=? WHERE id=?', text, c.body.anon ? 1 : 0, q.id); });
  }, { form: true }],
  ['DELETE', '/api/questions/:id', S, ({ user, params }) => {
    const files = all('SELECT file FROM attachments WHERE question_id=?', params.id);
    if (run("DELETE FROM questions WHERE id=? AND (user_id=? OR ?='admin')", params.id, user.id, user.role).changes) unlink(files);
    return {};
  }],
  // من يرى السؤال يرى مرفقاته، ولا أحد غيره
  ['GET', '/api/attachments/:id', S, (c) => {
    const a = get('SELECT * FROM attachments WHERE id=?', c.params.id) || fail(404, 'غير موجود');
    const q = questionFor(c.user, a.question_id), { name } = [...q.files, ...q.answer_files].find((f) => f.id === a.id);
    sendAttachment(c, a, name);
  }],
  // مرفقات الشكاوى والرسائل: لصاحبها وللإدارة فقط
  ['GET', '/api/ticket-files/:id', S, (c) => {
    const a = get('SELECT f.*,t.user_id FROM ticket_files f JOIN tickets t ON t.id=f.ticket_id WHERE f.id=?', c.params.id);
    if (!a || (a.user_id !== c.user.id && c.user.role !== 'admin')) fail(404, 'غير موجود');
    sendAttachment(c, a, a.name);
  }],
  ['POST', '/api/questions/:id/fav', S, ({ user, params }) => {
    questionFor(user, params.id);
    if (run('DELETE FROM favs WHERE user_id=? AND question_id=?', user.id, params.id).changes) return { fav: false };
    run('INSERT INTO favs VALUES(?,?)', user.id, params.id);
    return { fav: true };
  }],

  ['GET', '/api/exams', S, ({ user }) => ({
    exams: quizList(user, 'exam'), exercises: quizList(user, 'exercise'), degrees: degrees(user),
    achievement: all(`SELECT c.id,c.title,c.term,COUNT(l.id) lessons,COUNT(p.lesson_id) done FROM courses c JOIN lessons l ON l.course_id=c.id
      LEFT JOIN progress p ON p.lesson_id=l.id AND p.user_id=? WHERE ${VIS} GROUP BY c.id ORDER BY c.term,c.id`, user.id, ...vis(user)),
  })],
  ['POST', '/api/quizzes/:id/start', S, ({ user, params }) => {
    const q = quizFor(user, params.id);
    settleAll(user);
    const last = get('SELECT * FROM attempts WHERE quiz_id=? AND user_id=? ORDER BY id DESC LIMIT 1', q.id, user.id);
    if (last && !last.submitted) return { attempt: last.id };
    if (last && q.kind === 'exam') fail(400, 'سبق أن أديت هذا الاختبار');
    if (q.opens && q.opens > day()) fail(400, 'الاختبار لم يُفتح بعد');
    if (q.closes && q.closes < day()) fail(400, 'انتهى موعد الاختبار');
    if (q.lesson_id) lessonFor(user, q.lesson_id);
    return { attempt: Number(run('INSERT INTO attempts(quiz_id,user_id,started) VALUES(?,?,?)', q.id, user.id, Date.now()).lastInsertRowid) };
  }],
  ['GET', '/api/attempts/:id', S, ({ user, params }) => {
    let a = attemptFor(user, params.id);
    const q = quizFor(user, a.quiz_id);
    a = settle(a, q);
    const d = deadline(a, q), done = !!a.submitted, percent = done ? pct(a.score, a.total) : null;
    return {
      id: a.id, quiz: { id: q.id, title: q.title, kind: q.kind, course: q.course, course_id: q.course_id, minutes: q.minutes },
      done, remaining: done || !d ? null : Math.max(0, d - Date.now()), answers: JSON.parse(a.answers),
      score: a.score, total: a.total, percent, grade: done ? gradeName(percent) : null,
      // الإجابات الصحيحة لا تُرسل للمتصفح إلا بعد التسليم
      questions: all('SELECT * FROM quiz_questions WHERE quiz_id=? ORDER BY id', q.id).map((x) => ({
        id: x.id, text: x.text, type: x.type, options: JSON.parse(x.options), ...(done ? { correct: JSON.parse(x.correct), explain: x.explain } : {}),
      })),
    };
  }],
  ['PUT', '/api/attempts/:id', S, ({ user, params, body }) => {
    let a = attemptFor(user, params.id);
    const q = quizFor(user, a.quiz_id);
    a = settle(a, q);
    if (a.submitted) fail(409, 'تم تسليم هذه المحاولة');
    run('UPDATE attempts SET answers=? WHERE id=?', JSON.stringify(cleanAnswers(q.id, body.answers)), a.id);
    if (body.submit) finish(get('SELECT * FROM attempts WHERE id=?', a.id), q);
    return {};
  }],

  ['GET', '/api/tickets', S, ({ user, query }) => all('SELECT t.*,q.title quiz FROM tickets t LEFT JOIN quizzes q ON q.id=t.quiz_id WHERE t.user_id=? AND t.kind=? ORDER BY t.id DESC', user.id, query.kind === 'exam' ? 'exam' : 'general').map((t) => ({ ...t, ...filesOf('ticket', t.id) }))],
  ['POST', '/api/tickets', S, (c) => {
    const { user, body } = c;
    const kind = oneOf(body.kind, ['general', 'exam'], 'النوع');
    const quiz = kind === 'exam' ? quizFor(user, Number(body.quiz_id) || 0).id : null;
    const text = str(body.text, 'الرسالة', 5, 3000);
    return saveWithFiles(c, 'ticket', 'q', null, () => {
      const id = Number(run('INSERT INTO tickets(user_id,kind,quiz_id,text) VALUES(?,?,?,?)', user.id, kind, quiz, text).lastInsertRowid);
      notifyStaff(user, null, kind === 'exam' ? 'شكوى على اختبار' : 'رسالة جديدة للإدارة', text, '/admin/inbox?tab=tickets');
      return id;
    });
  }, { form: true }],
  ['GET', '/api/notifications', S, ({ user }) => all(`SELECT n.id,n.title,n.body,n.link,n.created,(r.notif_id IS NOT NULL) read
    FROM notifs n LEFT JOIN notif_reads r ON r.notif_id=n.id AND r.user_id=?
    WHERE n.user_id=? OR (n.user_id IS NULL AND n.created>=datetime(?,'-1 day')) ORDER BY n.id DESC LIMIT 100`, user.id, user.id, user.created)],
  ['POST', '/api/notifications/read', S, ({ user, body }) => {
    const id = Number(body.id) || null; // بدون رقم: الكل
    run('INSERT OR IGNORE INTO notif_reads SELECT ?,id FROM notifs WHERE (user_id=? OR user_id IS NULL) AND (? IS NULL OR id=?)', user.id, user.id, id, id);
    return {};
  }],
  ['GET', '/api/push', S, ({ user }) => ({ key: pushKey, prefs: prefsOf(user.id), devices: get('SELECT COUNT(*) n FROM push_subs WHERE user_id=?', user.id).n })],
  ['POST', '/api/push/subscribe', S, (c) => {
    limit('push' + c.user.id, 60);
    const s = c.body.subscription;
    if (!validSub(s)) fail(400, 'متصفحك أرسل اشتراكًا غير صالح. حدّث المتصفح وحاول مرة أخرى.');
    const hash = c.sha(c.token), tz = zone(c.body.tz);
    tx(() => {
      run('DELETE FROM push_subs WHERE session=? AND endpoint<>?', hash, s.endpoint); // اشتراك قديم لنفس الجهاز
      run(`INSERT INTO push_subs(user_id,session,endpoint,p256dh,auth) VALUES(?,?,?,?,?)
        ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,session=excluded.session,p256dh=excluded.p256dh,auth=excluded.auth`, c.user.id, hash, s.endpoint, s.keys.p256dh, s.keys.auth);
      run('DELETE FROM push_subs WHERE user_id=? AND id NOT IN (SELECT id FROM push_subs WHERE user_id=? ORDER BY id DESC LIMIT 10)', c.user.id, c.user.id);
      if (tz) savePrefs(c.user.id, { ...prefsOf(c.user.id), tz });
    });
    return {};
  }],
  ['POST', '/api/push/unsubscribe', S, (c) => { run('DELETE FROM push_subs WHERE session=?', c.sha(c.token)); return {}; }],
  ['PUT', '/api/push/prefs', S, ({ user, body }) => {
    const hour = Number(body.hour);
    if (!Number.isInteger(hour) || hour < 5 || hour > 23) fail(400, 'ساعة التذكير: من 5 صباحًا إلى 11 مساءً');
    const on = (k) => (body[k] ? 1 : 0);
    savePrefs(user.id, { daily: on('daily'), exams: on('exams'), replies: on('replies'), news: on('news'), hour, tz: zone(body.tz) || prefsOf(user.id).tz });
    return {};
  }],
  ['POST', '/api/push/test', S, (c) => {
    limit('pushtest' + c.user.id, 10);
    const hash = c.sha(c.token);
    if (!get('SELECT 1 x FROM push_subs WHERE session=?', hash)) fail(400, 'فعّل الإشعارات على هذا الجهاز أولًا');
    enqueue(c.user.id, 'test', { title: 'الإشعارات شغالة', body: 'هكذا ستصلك تذكيرات الدروس وردود المدرسين.', url: '/app/profile?tab=alerts' }, 3e5, hash);
    return {};
  }],
  ['GET', '/api/search', S, ({ user, query }) => {
    const q = opt(query.q, 100);
    if (q.length < 2) return { courses: [], lessons: [], questions: [] };
    return {
      courses: all(`SELECT c.id,c.title,c.term FROM courses c WHERE ${VIS} AND instr(c.title,?)>0`, ...vis(user), q),
      lessons: lessonsOf(user, 'AND l.date<=? AND (instr(l.title,?)>0 OR instr(l.summary,?)>0)', day(), q, q).slice(0, 30),
      questions: questions(user, 'AND instr(q.text,?)>0', q).slice(0, 20),
    };
  }],
  ['GET', '/api/certificates', S, ({ user }) => degrees(user).filter((d) => d.certified).map(({ term, percent, grade }) => ({ term, percent, grade }))],
  ['PUT', '/api/me', S, ({ user, body }) => {
    const phone = opt(body.phone, 17);
    if (phone && !/^\+?\d{5,16}$/.test(phone)) fail(400, 'رقم الهاتف: من 5 إلى 16 رقمًا');
    run('UPDATE users SET first=?,last=?,phone=?,country=?,nationality=?,education=?,telegram=? WHERE id=?', str(body.first, 'الاسم الأول', 2, 50), str(body.last, 'الاسم الأخير', 2, 50),
      phone, opt(body.country, 60), opt(body.nationality, 60), opt(body.education, 40), opt(body.telegram, 60), user.id);
    return { user: me(get('SELECT * FROM users WHERE id=?', user.id)) };
  }],
  ['PUT', '/api/me/password', S, (c) => {
    limit('pw' + c.user.id, 10);
    if (!checkPw(String(c.body.current || '').slice(0, 200), c.user.pw)) fail(400, 'كلمة المرور الحالية غير صحيحة');
    run('UPDATE users SET pw=? WHERE id=?', hashPw(pass(c.body.password)), c.user.id);
    run('DELETE FROM sessions WHERE user_id=? AND hash<>?', c.user.id, c.sha(c.token));
    return {};
  }],
  // طلب للإدارة بدل التحويل الفوري، لأن الشعبة تتحكم في مقررات خاصة
  ['POST', '/api/me/division', S, ({ user, body }) => {
    const to = oneOf(body.division, ['men', 'women'], 'الشعبة') === 'men' ? 'الرجال' : 'النساء';
    run("INSERT INTO tickets(user_id,kind,text) VALUES(?,'general',?)", user.id, `طلب تغيير الشعبة إلى: ${to}. السبب: ${str(body.reason, 'السبب', 3, 500)}`);
    notifyStaff(user, null, 'طلب تغيير شعبة', `إلى شعبة ${to}`, '/admin/inbox?tab=tickets');
    return {};
  }],

  /* ================= الإدارة ================= */
  ['GET', '/api/admin/overview', A, () => ({
    students: get("SELECT COUNT(*) n FROM users WHERE role='student'").n,
    lessons: get('SELECT COUNT(*) n FROM lessons').n,
    waiting_q: get('SELECT COUNT(*) n FROM questions WHERE answer IS NULL').n,
    waiting_t: get('SELECT COUNT(*) n FROM tickets WHERE reply IS NULL').n,
    waiting_r: get("SELECT COUNT(*) n FROM recitations WHERE feedback=''").n,
    devices: get('SELECT COUNT(DISTINCT user_id) n FROM push_subs').n,
    pledges: all('SELECT name,email,students,gift_to,created FROM pledges ORDER BY id DESC LIMIT 50'),
    settings: Object.fromEntries(all('SELECT * FROM settings').map((r) => [r.k, r.v])),
  })],
  ['PUT', '/api/admin/settings', A, ({ body }) => {
    const v = { registration_open: body.registration_open ? '1' : '0', admin_channel: link(body.admin_channel, 'القناة الإدارية'), group_channel: link(body.group_channel, 'المجموعة التفاعلية') };
    for (const [k, x] of Object.entries(v)) run('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, x);
    return {};
  }],
  ['GET', '/api/admin/students', A, ({ query }) => students(query)],
  ['GET', '/api/admin/teachers', A, () => all("SELECT id,first,last,email FROM users WHERE role='teacher' ORDER BY first,last").map((t) => {
    const courses = all('SELECT c.id,c.title,tc.edit FROM teacher_courses tc JOIN courses c ON c.id=tc.course_id WHERE tc.user_id=? ORDER BY c.term,c.id', t.id);
    return { ...t, courses, edit: courses.some((x) => x.edit), pending: !!get('SELECT 1 x FROM resets WHERE user_id=? AND expires>?', t.id, Date.now()) };
  })],
  ['POST', '/api/admin/teachers', A, (c) => {
    const e = email(c.body.email), first = str(c.body.first, 'الاسم الأول', 2, 50), last = str(c.body.last, 'الاسم الأخير', 2, 50);
    if (get('SELECT 1 x FROM users WHERE email=?', e)) fail(409, 'هذا البريد مسجل بحساب آخر. استخدم بريدًا مختلفًا للمدرس.');
    // كلمة مرور عشوائية لا يعرفها أحد، والمدرس يختار كلمته من الرابط
    return tx(() => {
      const id = Number(run("INSERT INTO users(first,last,email,role,pw) VALUES(?,?,?,'teacher',?)", first, last, e, hashPw(randomBytes(24).toString('hex'))).lastInsertRowid);
      assign(id, c.body);
      return invite(c, { id, email: e });
    });
  }],
  ['PUT', '/api/admin/teachers/:id', A, ({ params, body }) => { const t = teacherOf(params.id); tx(() => assign(t.id, body)); return {}; }],
  ['POST', '/api/admin/teachers/:id/link', A, (c) => invite(c, teacherOf(c.params.id))],
  ['DELETE', '/api/admin/teachers/:id', A, ({ params }) => {
    const { id } = teacherOf(params.id);
    const files = all('SELECT file FROM recitations WHERE user_id=? UNION ALL SELECT a.file FROM attachments a JOIN questions q ON q.id=a.question_id WHERE q.user_id=? UNION ALL SELECT f.file FROM ticket_files f JOIN tickets t ON t.id=f.ticket_id WHERE t.user_id=?', id, id, id);
    run('DELETE FROM users WHERE id=?', id);
    unlink(files);
    return {};
  }],
  ['GET', '/api/admin/courses', T, ({ user }) => all('SELECT id,title,term FROM courses ORDER BY term,id').filter((c) => owns(user, c.id, true))],
  ['PUT', '/api/admin/students/:id/division', A, ({ params, body }) => {
    const r = run("UPDATE users SET division=? WHERE id=? AND role='student'", oneOf(body.division, ['men', 'women'], 'الشعبة'), params.id);
    if (!r.changes) fail(404, 'الطالب غير موجود');
    notify(Number(params.id), 'تم تحديث شعبتك', '', '/app/profile');
    return {};
  }],
  ['POST', '/api/admin/courses', A, ({ body }) => ({
    id: Number(run('INSERT INTO courses(title,term,kind,division,description) VALUES(?,?,?,?,?)', str(body.title, 'اسم المقرر'), oneOf(Number(body.term), [1, 2, 3, 4], 'الفصل'),
      oneOf(body.kind, ['main', 'extra'], 'النوع'), oneOf(body.division, ['all', 'men', 'women'], 'الشعبة'), opt(body.description, 2000)).lastInsertRowid),
  })],
  ['GET', '/api/admin/lessons/:id', T, ({ user, params }) => { const l = get('SELECT * FROM lessons WHERE id=?', params.id) || fail(404, 'غير موجود'); mustEdit(user, l.course_id); return l; }],
  ['POST', '/api/admin/lessons', T, ({ user, body: b }) => {
    // عند التعديل: الصلاحية على مقرر الدرس نفسه، لا على المقرر المكتوب في الطلب
    const c = (b.id ? get('SELECT course_id id FROM lessons WHERE id=?', Number(b.id) || 0) || fail(404, 'الدرس غير موجود') : get('SELECT id FROM courses WHERE id=?', Number(b.course_id) || 0)) || fail(400, 'اختر المقرر');
    mustEdit(user, c.id);
    const v = [str(b.title, 'عنوان الدرس'), date(b.date, 'تاريخ الدرس'), opt(b.teacher), link(b.video, 'رابط الفيديو'), opt(b.teacher2), link(b.video2, 'رابط الشرح الثاني'), link(b.pdf, 'رابط الكتاب'), opt(b.summary, 10000), b.recite ? 1 : 0];
    if (b.id) run('UPDATE lessons SET title=?,date=?,teacher=?,video=?,teacher2=?,video2=?,pdf=?,summary=?,recite=? WHERE id=?', ...v, Number(b.id));
    else run(`INSERT INTO lessons(title,date,teacher,video,teacher2,video2,pdf,summary,recite,course_id,pos)
      VALUES(?,?,?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(pos),0)+1 FROM lessons WHERE course_id=?))`, ...v, c.id, c.id);
    return {};
  }],
  ['DELETE', '/api/admin/lessons/:id', A, ({ params }) => {
    const files = all('SELECT file FROM recitations WHERE lesson_id=? UNION ALL SELECT a.file FROM attachments a JOIN questions q ON q.id=a.question_id WHERE q.lesson_id=?', params.id, params.id);
    run('DELETE FROM lessons WHERE id=?', params.id);
    unlink(files);
    return {};
  }],
  ['POST', '/api/admin/files', T, ({ user, body }) => {
    const c = courseFor(user, Number(body.course_id) || 0);
    mustEdit(user, c.id);
    run('INSERT INTO files(course_id,title,url) VALUES(?,?,?)', c.id, str(body.title, 'اسم الملف'), link(str(body.url, 'الرابط', 1, 1000), 'الرابط'));
    return {};
  }],
  ['POST', '/api/admin/quizzes', T, ({ user, body: b }) => {
    const c = courseFor(user, Number(b.course_id) || 0), kind = oneOf(b.kind, ['exam', 'exercise'], 'النوع');
    mustEdit(user, c.id);
    const opens = b.opens ? date(b.opens, 'موعد الفتح') : null, closes = b.closes ? date(b.closes, 'موعد الإغلاق') : null;
    if (opens && closes && closes < opens) fail(400, 'موعد الإغلاق قبل موعد الفتح');
    const lesson = b.lesson_id ? get('SELECT id FROM lessons WHERE id=? AND course_id=?', Number(b.lesson_id), c.id)?.id || fail(400, 'الدرس لا يتبع هذا المقرر') : null;
    const minutes = Math.min(300, Math.max(0, Math.trunc(Number(b.minutes)) || 0));
    return { id: addQuiz({ kind, course_id: c.id, lesson_id: lesson, title: str(b.title, 'العنوان'), minutes, opens, closes }, opt(b.questions, 100000)) };
  }],
  ['GET', '/api/admin/inbox', T, ({ user }) => ({
    // ما ينتظر الرد أولًا، حتى لا يختفي سؤال قديم وراء أسئلة أحدث مُجابة
    questions: ['IS NULL', 'IS NOT NULL'].flatMap((s) => questions(user, `AND q.answer ${s} AND ${OWN}`, user.role, user.id)),
    tickets: user.role !== 'admin' ? [] : all("SELECT t.*,u.first||' '||u.last author,u.student_no,q.title quiz FROM tickets t JOIN users u ON u.id=t.user_id LEFT JOIN quizzes q ON q.id=t.quiz_id ORDER BY t.reply IS NOT NULL,t.id DESC LIMIT 200").map((t) => ({ ...t, ...filesOf('ticket', t.id) })),
    recitations: all("SELECT r.id,r.feedback,r.created,u.first||' '||u.last author,l.title lesson,c.title course FROM recitations r JOIN users u ON u.id=r.user_id JOIN lessons l ON l.id=r.lesson_id JOIN courses c ON c.id=l.course_id WHERE " + OWN + " ORDER BY r.feedback<>'',r.id DESC LIMIT 200", user.role, user.id),
  })],
  ['POST', '/api/admin/reply/:type/:id', T, (c) => {
    const text = str(c.body.text, 'الرد', 2, 5000), { type, id } = c.params;
    const spec = {
      question: ['questions', 'answer=?,answered_at=CURRENT_TIMESTAMP', 'تمت الإجابة عن سؤالك', () => `/app/questions/${id}`],
      ticket: ['tickets', 'reply=?,replied_at=CURRENT_TIMESTAMP', 'رد من الإدارة على رسالتك', (r) => (r.kind === 'exam' ? '/app/exams?tab=complaints' : '/app/contact')],
      recitation: ['recitations', 'feedback=?', 'ملاحظات على تسميعك', (r) => `/app/lessons/${r.lesson_id}`],
    }[type] || fail(404, 'غير موجود');
    const row = get(`SELECT * FROM ${spec[0]} WHERE id=?`, id) || fail(404, 'غير موجود');
    if (type === 'ticket' ? c.user.role !== 'admin' : !owns(c.user, get('SELECT course_id id FROM lessons WHERE id=?', row.lesson_id).id)) fail(403, 'هذا الرد ليس ضمن صلاحياتك');
    const save = () => {
      run(`UPDATE ${spec[0]} SET ${spec[1]} WHERE id=?`, text, id);
      notify(row.user_id, spec[2], text.slice(0, 140), spec[3](row));
    };
    if (FILES[type]) return saveWithFiles(c, type, 'a', row.id, save);
    if (c.files.length) fail(400, 'لا يمكن إرفاق ملفات مع تعليق التسميع');
    save();
    return {};
  }, { form: true }],
  ['POST', '/api/admin/announce', A, ({ body }) => { notify(null, str(body.title, 'العنوان', 2, 150), opt(body.body, 2000), '', 'news'); return {}; }],
];
