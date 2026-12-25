import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.DATA_DIR || join(ROOT, 'data');
mkdirSync(join(DATA, 'uploads'), { recursive: true });

const local = ['127.0.0.1', '::1', 'localhost'];
export const HOST = process.env.HOST || '127.0.0.1';
export const HTTPS = !!process.env.SECURE_COOKIE || !!process.env.BASE_URL?.startsWith('https://');
const exposed = HTTPS || !local.includes(HOST);

export const db = new DatabaseSync(join(DATA, 'taasees.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, first TEXT NOT NULL, last TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  phone TEXT DEFAULT '', country TEXT DEFAULT '', nationality TEXT DEFAULT '', education TEXT DEFAULT '',
  division TEXT NOT NULL DEFAULT 'men', telegram TEXT DEFAULT '', role TEXT NOT NULL DEFAULT 'student',
  student_no TEXT UNIQUE, pw TEXT NOT NULL, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS resets(hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS courses(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, term INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'main',
  division TEXT NOT NULL DEFAULT 'all', description TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS lessons(
  id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL, teacher TEXT DEFAULT '', video TEXT DEFAULT '',
  teacher2 TEXT DEFAULT '', video2 TEXT DEFAULT '', pdf TEXT DEFAULT '', summary TEXT DEFAULT '', recite INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, title TEXT NOT NULL, url TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quizzes(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  lesson_id INTEGER REFERENCES lessons(id) ON DELETE SET NULL, title TEXT NOT NULL, minutes INTEGER DEFAULT 0, opens TEXT, closes TEXT);
CREATE TABLE IF NOT EXISTS quiz_questions(
  id INTEGER PRIMARY KEY, quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  text TEXT NOT NULL, type TEXT NOT NULL, options TEXT NOT NULL, correct TEXT NOT NULL, explain TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS attempts(
  id INTEGER PRIMARY KEY, quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, started INTEGER NOT NULL, submitted INTEGER,
  answers TEXT NOT NULL DEFAULT '{}', score INTEGER, total INTEGER);
CREATE TABLE IF NOT EXISTS progress(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, lesson_id INTEGER REFERENCES lessons(id) ON DELETE CASCADE, done_on TEXT NOT NULL, PRIMARY KEY(user_id, lesson_id));
CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, at_sec INTEGER, text TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS recitations(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, file TEXT NOT NULL, mime TEXT NOT NULL, feedback TEXT DEFAULT '', created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS questions(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  text TEXT NOT NULL, anon INTEGER DEFAULT 0, answer TEXT, answered_at TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS attachments(
  id INTEGER PRIMARY KEY, question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE, side TEXT NOT NULL,
  name TEXT NOT NULL, file TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attachments_q ON attachments(question_id);
CREATE TABLE IF NOT EXISTS favs(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, question_id INTEGER REFERENCES questions(id) ON DELETE CASCADE, PRIMARY KEY(user_id, question_id));
CREATE TABLE IF NOT EXISTS tickets(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, quiz_id INTEGER REFERENCES quizzes(id) ON DELETE SET NULL,
  text TEXT NOT NULL, reply TEXT, replied_at TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS ticket_files(
  id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE, side TEXT NOT NULL,
  name TEXT NOT NULL, file TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ticket_files_t ON ticket_files(ticket_id);
CREATE TABLE IF NOT EXISTS notifs(id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT DEFAULT '', link TEXT DEFAULT '', created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS notif_reads(user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, notif_id INTEGER REFERENCES notifs(id) ON DELETE CASCADE, PRIMARY KEY(user_id, notif_id));
CREATE TABLE IF NOT EXISTS push_subs(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, session TEXT NOT NULL REFERENCES sessions(hash) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS push_subs_u ON push_subs(user_id);
CREATE INDEX IF NOT EXISTS push_subs_s ON push_subs(session);
CREATE TABLE IF NOT EXISTS push_queue(
  id INTEGER PRIMARY KEY, sub_id INTEGER NOT NULL REFERENCES push_subs(id) ON DELETE CASCADE, payload TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS push_queue_s ON push_queue(sub_id);
CREATE TABLE IF NOT EXISTS notif_prefs(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, daily INTEGER NOT NULL, exams INTEGER NOT NULL, replies INTEGER NOT NULL, news INTEGER NOT NULL, hour INTEGER NOT NULL, tz TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notif_runs(user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, on_date TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS teacher_courses(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, edit INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, course_id));
CREATE INDEX IF NOT EXISTS teacher_courses_c ON teacher_courses(course_id);
CREATE INDEX IF NOT EXISTS users_role ON users(role);
CREATE INDEX IF NOT EXISTS progress_d ON progress(user_id, done_on);
CREATE INDEX IF NOT EXISTS lessons_c ON lessons(course_id);
CREATE INDEX IF NOT EXISTS lessons_d ON lessons(date);
CREATE INDEX IF NOT EXISTS attempts_u ON attempts(user_id, quiz_id);
CREATE INDEX IF NOT EXISTS questions_u ON questions(user_id);
CREATE INDEX IF NOT EXISTS questions_l ON questions(lesson_id);
CREATE INDEX IF NOT EXISTS recitations_l ON recitations(lesson_id, user_id);
CREATE INDEX IF NOT EXISTS tickets_u ON tickets(user_id);
CREATE INDEX IF NOT EXISTS notes_u ON notes(user_id, lesson_id);
CREATE INDEX IF NOT EXISTS notifs_u ON notifs(user_id);
CREATE INDEX IF NOT EXISTS sessions_u ON sessions(user_id);
CREATE TABLE IF NOT EXISTS pledges(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, students INTEGER NOT NULL, gift_to TEXT DEFAULT '', created TEXT DEFAULT CURRENT_TIMESTAMP);
`);

/** توحيد الكتابة للبحث: أحمد = احمد، فاطمة = فاطمه، وبلا تشكيل */
export const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, ' ').trim();
db.function('norm', { deterministic: true }, norm);

const cache = new Map();
const st = (sql) => cache.get(sql) || cache.set(sql, db.prepare(sql)).get(sql);
export const all = (sql, ...a) => st(sql).all(...a);
export const get = (sql, ...a) => st(sql).get(...a);
export const run = (sql, ...a) => st(sql).run(...a);
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function hashPw(pw) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + scryptSync(pw, salt, 64).toString('hex');
}
export function checkPw(pw, stored) {
  const [s, h] = stored.split(':');
  return timingSafeEqual(scryptSync(pw, Buffer.from(s, 'hex'), 64), Buffer.from(h, 'hex'));
}
export const nextStudentNo = () => 'T' + String(1001 + get('SELECT COUNT(*) n FROM users').n + Math.floor(Math.random() * 9) * 10000);

/* صيغة بسيطة لكتابة الأسئلة: سطر السؤال، ثم "* إجابة صحيحة" و"- إجابة خاطئة" و"= شرح". سطر فارغ بين الأسئلة. */
export function parseQuestions(src) {
  return String(src).replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((block, i) => {
    const q = { text: '', options: [], correct: [], explain: '' };
    for (const raw of block.split('\n')) {
      const line = raw.trim();
      if (/^\*/.test(line)) { q.correct.push(q.options.length); q.options.push(line.slice(1).trim()); }
      else if (/^-/.test(line)) q.options.push(line.slice(1).trim());
      else if (/^=/.test(line)) q.explain = line.slice(1).trim();
      else q.text += (q.text ? ' ' : '') + line;
    }
    if (!q.text || q.options.length < 2 || !q.correct.length) {
      throw Object.assign(new Error(`السؤال رقم ${i + 1} ناقص: لازم نص، واختياران على الأقل، وإجابة صحيحة تبدأ بـ *`), { status: 400 });
    }
    return { ...q, type: q.correct.length > 1 ? 'multi' : 'single' };
  });
}
export function addQuiz(q, src) {
  const qs = parseQuestions(src);
  if (!qs.length) throw Object.assign(new Error('أضف سؤالًا واحدًا على الأقل'), { status: 400 });
  return tx(() => {
    const id = Number(run('INSERT INTO quizzes(kind,course_id,lesson_id,title,minutes,opens,closes) VALUES(?,?,?,?,?,?,?)',
      q.kind, q.course_id, q.lesson_id || null, q.title, q.minutes || 0, q.opens || null, q.closes || null).lastInsertRowid);
    for (const x of qs) run('INSERT INTO quiz_questions(quiz_id,text,type,options,correct,explain) VALUES(?,?,?,?,?,?)',
      id, x.text, x.type, JSON.stringify(x.options), JSON.stringify(x.correct), x.explain);
    return id;
  });
}
export const day = (offset = 0) => {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const cfg = JSON.parse(readFileSync(join(ROOT, 'seed.config.json'), 'utf8'));
function seed() {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (exposed && (!email || !password || password.length < 12)) throw new Error('قبل التشغيل على الإنترنت حدّد ADMIN_EMAIL و ADMIN_PASSWORD (12 حرفًا على الأقل)');
  const admin = { ...cfg.admin, ...(email && { email: email.trim().toLowerCase() }), ...(password && { password }) };
  const user = (u, role, no) => Number(run('INSERT INTO users(first,last,email,role,student_no,pw,country,nationality,education) VALUES(?,?,?,?,?,?,?,?,?)',
    u.first, u.last, u.email, role, no, hashPw(u.password), 'مصر', 'مصر', 'جامعي').lastInsertRowid);
  user(admin, 'admin', null);
  const stu = user(exposed ? { ...cfg.student, password: randomBytes(18).toString('hex') } : cfg.student, 'student', 'T1001');
  const peer = user({ first: 'زميل', last: 'تجريبي', email: 'peer@taasees.test', password: randomBytes(18).toString('hex') }, 'student', 'T1002');

  for (const [k, v] of Object.entries({ registration_open: '1', admin_channel: 'https://t.me/alt2sees', group_channel: 'https://t.me/alt2sees' }))
    run('INSERT INTO settings(k,v) VALUES(?,?)', k, v);

  // أسماء المواد منشورة على الموقع. توزيعها على الفصول هنا افتراضي.
  const plan = {
    1: ['العقيدة', 'الفقه', 'السيرة النبوية', 'علوم القرآن'],
    2: ['التفسير', 'الحديث الشريف', 'الأخلاق والتزكية والسلوك', 'علم اللغة'],
    3: ['أصول الفقه', 'مصطلح الحديث', 'تعزيز اليقين', 'القضايا الفكرية'],
    4: ['القواعد الفقهية', 'التاريخ الإسلامي'],
  };
  const ids = {};
  const course = (title, term, kind, div, d) => (ids[title] = Number(run('INSERT INTO courses(title,term,kind,division,description) VALUES(?,?,?,?,?)', title, term, kind, div, d).lastInsertRowid));
  for (const [t, list] of Object.entries(plan)) for (const c of list) course(c, Number(t), 'main', 'all', `مقرر ${c} ضمن الفصل ${t}. الوصف التفصيلي يضاف من لوحة الإدارة.`);
  course('القراءة الموجهة', 1, 'extra', 'all', 'كتب ومواد صوتية مختارة يقرؤها الطالب ويسمعها بجانب المقررات الأساسية.');
  course('التربية النفسية والفكرية للمرأة المسلمة', 1, 'extra', 'women', 'مقرر خاص بشعبة النساء.');

  const names = ['مدخل إلى المادة', 'أهم المصطلحات', 'خريطة المقرر', 'الوحدة الأولى', 'الوحدة الثانية', 'الوحدة الثالثة', 'الوحدة الرابعة', 'مراجعة عامة'];
  const first = {};
  plan[1].forEach((c, ci) => names.forEach((n, i) => {
    const id = Number(run('INSERT INTO lessons(course_id,pos,title,date,teacher,teacher2,video,video2,summary,recite) VALUES(?,?,?,?,?,?,?,?,?,?)',
      ids[c], i + 1, n, day((i - 4) * 4 + ci), 'مدرس المادة', i === 0 ? 'مدرس ثانٍ' : '', '/media/demo.mp4', i === 0 ? '/media/demo.mp4' : '',
      'هذا نص تجريبي مكان ملخص الدرس. يكتبه المدرس من لوحة الإدارة، ويظهر للطالب تحت الفيديو مباشرة.', c === 'علوم القرآن' ? 1 : 0).lastInsertRowid);
    (first[c] ||= []).push(id);
  }));

  const ex = `كم عدد سور القرآن الكريم؟
- 110
* 114
- 120
= عدد السور 114 سورة.

كم عدد أجزاء القرآن الكريم؟
* 30
- 20
- 60`;
  addQuiz({ kind: 'exercise', course_id: ids['علوم القرآن'], lesson_id: first['علوم القرآن'][0], title: 'تمرين: مدخل إلى المادة' }, ex);
  addQuiz({ kind: 'exercise', course_id: ids['السيرة النبوية'], lesson_id: first['السيرة النبوية'][0], title: 'تمرين: مدخل إلى المادة' }, `إلى أي مدينة هاجر النبي ﷺ من مكة؟
- الطائف
* المدينة المنورة
- دمشق`);
  addQuiz({ kind: 'exam', course_id: ids['علوم القرآن'], title: 'الاختبار الشهري الأول: علوم القرآن', minutes: 10, opens: day(-2), closes: day(12) }, ex + `

أي مما يلي من سور القرآن الكريم؟ (اختر كل الصحيح)
* البقرة
* الكهف
- الموطأ
* يس
= الموطأ كتاب حديث للإمام مالك.`);
  addQuiz({ kind: 'exam', course_id: ids['السيرة النبوية'], title: 'الاختبار الشهري الأول: السيرة', minutes: 15, opens: day(5), closes: day(12) }, `في أي مدينة وُلد النبي ﷺ؟
* مكة
- المدينة المنورة
- الطائف`);

  const past = all('SELECT id,date FROM lessons WHERE date < ? ORDER BY date', day(0));
  past.slice(0, -3).forEach((l) => run('INSERT INTO progress VALUES(?,?,?)', stu, l.id, l.date));
  const q = (u, l, t, anon, a) => run('INSERT INTO questions(user_id,lesson_id,text,anon,answer,answered_at) VALUES(?,?,?,?,?,?)', u, l, t, anon, a, a ? day(-1) : null);
  q(peer, first['علوم القرآن'][0], 'هل كتاب المادة متاح للتحميل بصيغة PDF؟', 0, 'نعم، كل الكتب تُضاف في تبويب "الملفات" داخل صفحة المقرر. (رد تجريبي)');
  q(peer, first['العقيدة'][1], 'هل يمكن مشاهدة الدروس بعد فوات يومها؟', 1, null);
  q(stu, first['الفقه'][0], 'كيف أرتب مذاكرتي بين المواد الأربع؟', 0, 'ابدأ بمقررات اليوم من الصفحة الرئيسية، ثم استدرك ما فاتك من قسم "ما فاتك". (رد تجريبي)');
  run('INSERT INTO notifs(user_id,title,body,link) VALUES(NULL,?,?,?)', 'أهلًا بك في النسخة التجريبية', 'المحتوى هنا تجريبي لاختبار خصائص المنصة.', '/app');
  run('INSERT INTO notifs(user_id,title,body,link) VALUES(NULL,?,?,?)', 'فُتح الاختبار الشهري الأول', 'اختبار علوم القرآن متاح الآن.', '/app/exams');
}
if (!get("SELECT 1 x FROM users LIMIT 1")) seed();
// كلمات المرور التجريبية منشورة مع الكود، فلا نفتح بها موقعًا على الإنترنت
if (exposed) for (const u of [cfg.admin, cfg.student]) {
  const row = get('SELECT pw FROM users WHERE email=?', u.email);
  if (row && checkPw(u.password, row.pw)) throw new Error(`الحساب ${u.email} ما زال بكلمة المرور التجريبية. غيّرها قبل التشغيل على الإنترنت.`);
}
