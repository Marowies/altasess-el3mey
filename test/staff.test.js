import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4396, base = `http://127.0.0.1:${PORT}`, root = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'taasees-staff-')), cfg = JSON.parse(readFileSync(join(root, 'seed.config.json'), 'utf8'));
let srv, db, admin, student, courses, mine, other;
const client = () => { let cookie = ''; return async (method, path, body, type) => {
  const r = await fetch(base + '/api' + path, { method, body: type ? body : body && JSON.stringify(body), headers: { cookie, ...(type && { 'content-type': type }) } });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  return { status: r.status, data: r.headers.get('content-type')?.includes('json') ? await r.json() : null };
}; };
const enter = async (email, password) => { const c = client(), r = await c('POST', '/login', { email, password }); assert.equal(r.status, 200); c.user = r.data.user; return c; };
let n = 0;
async function teacher(ids, edit = false) {
  const email = `t${++n}@x.test`, r = await admin('POST', '/admin/teachers', { first: 'مدرس', last: 'اختبار', email, courses: ids, edit });
  assert.equal(r.status, 200);
  const token = new URL(r.data.link).searchParams.get('token');
  assert.equal((await client()('POST', '/reset/confirm', { token, password: 'teacher-pass-1' })).status, 200);
  assert.equal((await client()('POST', '/reset/confirm', { token, password: 'teacher-pass-2' })).status, 400); // مرة واحدة
  const c = await enter(email, 'teacher-pass-1'); c.id = r.data.id; c.email = email; return c;
}
const lessonIn = (id) => db.prepare("SELECT id FROM lessons WHERE course_id=? AND date<=date('now','localtime') ORDER BY date LIMIT 1").get(id).id;
const ask = async (course, text, anon) => { assert.equal((await student('POST', `/lessons/${lessonIn(course)}/questions`, { text, anon })).status, 200); return db.prepare('SELECT id FROM questions WHERE text=?').get(text).id; };

before(async () => {
  srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dir }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; ; i++) { try { await fetch(base); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  db = new DatabaseSync(join(dir, 'taasees.db'));
  admin = await enter(cfg.admin.email, cfg.admin.password); student = await enter(cfg.student.email, cfg.student.password);
  courses = (await admin('GET', '/admin/courses')).data;
  mine = courses.find((c) => c.title === 'علوم القرآن').id; other = courses.find((c) => c.title === 'الفقه').id;
});
after(async () => { db?.close(); srv.kill(); await new Promise((r) => srv.once('exit', r)); rmSync(dir, { recursive: true, force: true }); });

test('المدرس لا يصل لصفحات الإدارة، والطالب لا يصل لصفحات المدرس', async () => {
  const t = await teacher([mine], true);
  for (const [m, p] of [['GET', '/admin/overview'], ['GET', '/admin/students'], ['GET', '/admin/teachers'], ['POST', '/admin/teachers'], ['PUT', `/admin/teachers/${t.id}`], ['POST', `/admin/teachers/${t.id}/link`], ['DELETE', `/admin/teachers/${t.id}`], ['PUT', '/admin/settings'], ['POST', '/admin/announce'], ['POST', '/admin/courses'], ['DELETE', `/admin/lessons/${lessonIn(mine)}`], ['PUT', '/admin/students/2/division']]) assert.equal((await t(m, p, m === 'GET' ? undefined : {})).status, 403, `${m} ${p}`);
  for (const p of ['/admin/inbox', '/admin/courses', `/admin/lessons/${lessonIn(mine)}`]) assert.equal((await student('GET', p)).status, 403, p);
  for (const p of ['/admin/reply/question/1', '/admin/lessons', '/admin/files', '/admin/quizzes']) assert.equal((await student('POST', p, { text: 'رد' })).status, 403, p);
});
test('المدرس يرى أسئلة مقرراته فقط، بلا اسم المجهول ولا رسائل الإدارة', async () => {
  const t = await teacher([mine]), a = await ask(mine, 'سؤال مجهول في مقرري', true), b = await ask(other, 'سؤال في مقرر آخر');
  await student('POST', '/tickets', { kind: 'general', text: 'رسالة إدارية خاصة' });
  const ticket = db.prepare("SELECT id FROM tickets WHERE text='رسالة إدارية خاصة'").get().id, box = (await t('GET', '/admin/inbox')).data;
  assert.ok(box.questions.length && box.questions.every((q) => q.course_id === mine)); assert.deepEqual(box.tickets, []);
  assert.equal(box.questions.find((q) => q.id === a).author, 'طالب (مجهول)');
  assert.ok(!JSON.stringify(box).includes(cfg.student.email));
  const send = (type, id) => t('POST', `/admin/reply/${type}/${id}`, { text: 'رد المدرس' });
  assert.equal((await send('question', b)).status, 403); assert.equal((await send('ticket', ticket)).status, 403); assert.equal((await send('question', a)).status, 200);
  assert.equal((await student('GET', '/questions/' + a)).data.answer, 'رد المدرس'); assert.equal((await student('GET', '/questions/' + b)).data.answer, null);
});
test('التسميع: يسمعه مدرس المقرر وحده', async () => {
  const t = await teacher([mine]), x = await teacher([other]);
  assert.equal((await student('POST', `/lessons/${lessonIn(mine)}/recitations`, new Uint8Array([1, 2, 3]), 'audio/webm')).status, 200);
  const id = (await t('GET', '/admin/inbox')).data.recitations[0].id;
  assert.equal((await t('GET', `/recitations/${id}/audio`)).status, 200); assert.equal((await x('GET', `/recitations/${id}/audio`)).status, 404);
  assert.equal((await x('GET', '/admin/inbox')).data.recitations.length, 0);
  assert.equal((await x('POST', `/admin/reply/recitation/${id}`, { text: 'ملاحظة' })).status, 403); assert.equal((await t('POST', `/admin/reply/recitation/${id}`, { text: 'ملاحظة' })).status, 200);
});
test('تعديل المحتوى: لمن فُعّل له، وفي مقرراته فقط', async () => {
  const no = await teacher([mine]), yes = await teacher([mine], true), l = { title: 'درس من المدرس', date: '2030-01-01' };
  assert.equal(no.user.can_edit, false); assert.equal(yes.user.can_edit, true);
  assert.equal((await no('POST', '/admin/lessons', { ...l, course_id: mine })).status, 403); assert.deepEqual((await no('GET', '/admin/courses')).data, []);
  assert.equal((await yes('POST', '/admin/lessons', { ...l, course_id: mine })).status, 200); assert.equal((await yes('POST', '/admin/lessons', { ...l, course_id: other })).status, 403);
  // رقم درس من مقرر آخر مع مقرره هو
  const theirs = lessonIn(other), was = db.prepare('SELECT title FROM lessons WHERE id=?').get(theirs).title;
  assert.equal((await yes('POST', '/admin/lessons', { ...l, course_id: mine, id: theirs })).status, 403); assert.equal((await yes('GET', '/admin/lessons/' + theirs)).status, 403);
  assert.equal(db.prepare('SELECT title FROM lessons WHERE id=?').get(theirs).title, was);
  const quiz = { kind: 'exercise', title: 'تمرين', questions: 'سؤال؟\n* نعم\n- لا' };
  assert.equal((await yes('POST', '/admin/quizzes', { ...quiz, course_id: other })).status, 403); assert.equal((await yes('POST', '/admin/quizzes', { ...quiz, course_id: mine })).status, 200);
  assert.equal((await yes('POST', '/admin/files', { course_id: other, title: 'ملف', url: 'https://x.test/a' })).status, 403);
  // سحب الصلاحية يسري فورًا على الجلسة المفتوحة
  assert.equal((await admin('PUT', `/admin/teachers/${yes.id}`, { courses: [other], edit: false })).status, 200);
  assert.equal((await yes('POST', '/admin/lessons', { ...l, course_id: mine })).status, 403);
});
test('مقرر النساء يظهر لمدرسه، والتنبيه يصل لمدرس المقرر وإلا فللإدارة', async () => {
  const w = db.prepare("SELECT id FROM courses WHERE division='women'").get().id, t = await teacher([w]);
  assert.equal((await t('GET', '/courses/' + w)).status, 200); assert.equal((await student('GET', '/courses/' + w)).status, 404);
  const free = courses.find((c) => c.title === 'العقيدة').id, count = (id) => db.prepare("SELECT COUNT(*) n FROM notifs WHERE user_id=? AND title LIKE 'سؤال جديد%'").get(id).n, boss = admin.user.id;
  const own = await teacher([mine]); let b0 = count(boss);
  await ask(mine, 'لمدرس المقرر'); assert.deepEqual([count(own.id), count(boss)], [1, b0]);
  await ask(free, 'لمقرر بلا مدرس'); assert.deepEqual([count(own.id), count(boss)], [1, b0 + 1]);
});
test('حسابات المدرسين: بيانات خاطئة، رابط جديد يلغي القديم، والحذف ينهي الجلسة', async () => {
  const bad = (x) => admin('POST', '/admin/teachers', { first: 'اسم', last: 'اسم', email: 'new@x.test', courses: [mine], ...x });
  assert.equal((await bad({ courses: [] })).status, 400); assert.equal((await bad({ courses: [99999] })).status, 400); assert.equal((await bad({ email: cfg.student.email })).status, 409);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM users WHERE email='new@x.test'").get().n, 0); // لا حساب ناقص
  const t = await teacher([mine]), link = async () => new URL((await admin('POST', `/admin/teachers/${t.id}/link`, {})).data.link).searchParams.get('token');
  const one = await link(), two = await link();
  assert.equal((await client()('POST', '/reset/confirm', { token: one, password: 'teacher-pass-3' })).status, 400); assert.equal((await client()('POST', '/reset/confirm', { token: two, password: 'teacher-pass-3' })).status, 200);
  assert.equal((await admin('DELETE', `/admin/teachers/${student.user.id}`, {})).status, 404); // لا يُحذف طالب من هنا
  const again = await enter(t.email, 'teacher-pass-3');
  assert.equal((await admin('DELETE', `/admin/teachers/${t.id}`, {})).status, 200); assert.equal((await again('GET', '/admin/inbox')).status, 401);
});
test('قائمة الطلاب: بحث عربي وصفحات وتصفية', async () => {
  const add = db.prepare("INSERT INTO users(first,last,email,student_no,division,phone,pw) VALUES(?,?,?,?,?,?,'x')");
  for (let i = 0; i < 120; i++) add.run('طالب' + i, 'كثير', `many${i}@x.test`, 'M' + i, i % 2 ? 'men' : 'women', '+2010' + i);
  add.run('أحمد', 'فاطمة', 'ahmad@x.test', 'Z77', 'men', '+966555');
  const list = async (q) => (await admin('GET', '/admin/students?' + new URLSearchParams(q))).data, emails = async (q) => (await list({ q })).rows.map((r) => r.email);
  for (const q of ['احمد', 'فاطمه', 'فاطمة أحمد', 'AHMAD@', 'z77', '٩٦٦٥٥٥']) assert.deepEqual(await emails(q), ['ahmad@x.test'], q);
  assert.equal((await list({ q: "' OR 1=1 --" })).total, 0); assert.equal((await list({ q: '%' })).total, 0);
  const all = await list({}), seen = new Set(); assert.ok(all.total >= 123); assert.equal(all.rows.length, 50);
  for (const sort of ['new', 'name', 'active', 'idle']) { seen.clear(); for (let p = 1; p <= all.pages; p++) for (const r of (await list({ sort, page: p })).rows) seen.add(r.id); assert.equal(seen.size, all.total, sort); }
  assert.equal((await list({ page: 9999 })).page, all.pages); assert.equal((await list({ page: 'x', sort: 'constructor' })).page, 1);
  assert.equal((await list({ q: 'كثير', division: 'men' })).total, 60); assert.ok((await list({ active: 'never' })).total >= 121);
  assert.equal((await list({ sort: 'active' })).rows[0].email, cfg.student.email);
});
