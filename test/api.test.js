import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4399, base = `http://127.0.0.1:${PORT}`, root = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'taasees-')), cfg = JSON.parse(readFileSync(join(root, 'seed.config.json'), 'utf8'));
let srv;
const client = () => {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const raw = body instanceof Uint8Array || body instanceof FormData;
    const r = await fetch(base + '/api' + path, { method, body: raw ? body : body && JSON.stringify(body), headers: { cookie, ...headers } });
    const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
    const type = r.headers.get('content-type') || '';
    return { status: r.status, data: type.includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer()) };
  };
};
const login = async (who) => { const c = client(); assert.equal((await c('POST', '/login', { email: cfg[who].email, password: cfg[who].password })).status, 200); return c; };
const reg = (x = {}) => ({ first: 'سارة', last: 'اختبار', email: `u${Math.random()}@x.test`, phone: '+201000000000', country: 'مصر', nationality: 'مصر', education: 'جامعي', division: 'women', password: 'long-enough-1', terms: 'on', ...x });

before(async () => {
  srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dir }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 60; i++) { try { await fetch(base); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('السيرفر لم يبدأ');
});
after(async () => { srv.kill(); await new Promise((r) => srv.once('exit', r)); rmSync(dir, { recursive: true, force: true }); });

test('الصلاحيات: زائر وطالب وإدارة', async () => {
  assert.equal((await client()('GET', '/dashboard')).status, 401);
  const s = await login('student');
  assert.equal((await s('GET', '/admin/students')).status, 403);
  assert.equal((await (await login('admin'))('GET', '/admin/students')).status, 200);
});
test('رفض طلب من موقع آخر', async () => {
  const s = await login('student');
  assert.equal((await s('POST', '/tickets', { kind: 'general', text: 'رسالة' }, { origin: 'https://evil.example' })).status, 403);
});
test('التسجيل: نجاح، تكرار، بيانات ناقصة، وإغلاق من الإدارة', async () => {
  const c = client(), r = reg();
  assert.equal((await c('POST', '/register', r)).status, 200);
  assert.equal((await c('GET', '/me')).data.user.first, 'سارة');
  assert.equal((await client()('POST', '/register', r)).status, 409);
  assert.equal((await client()('POST', '/register', reg({ password: '123' }))).status, 400);
  const a = await login('admin'), st = { admin_channel: '', group_channel: '' };
  await a('PUT', '/admin/settings', { ...st, registration_open: false });
  assert.equal((await client()('POST', '/register', reg())).status, 403);
  await a('PUT', '/admin/settings', { ...st, registration_open: true });
});
test('مقرر النساء لا يظهر لشعبة الرجال', async () => {
  const a = await login('admin'), s = await login('student'), w = client(); await w('POST', '/register', reg());
  const c = (await a('GET', '/courses')).data.find((x) => x.division === 'women');
  assert.equal((await s('GET', '/courses/' + c.id)).status, 404);
  assert.equal((await w('GET', '/courses/' + c.id)).status, 200);
});
test('الدرس المستقبلي مغلق', async () => {
  const s = await login('student'), c = (await s('GET', '/courses')).data.find((x) => x.lessons), d = (await s('GET', '/courses/' + c.id)).data;
  assert.equal((await s('GET', '/lessons/' + d.lessons.find((l) => l.date > d.today).id)).status, 403);
  assert.equal((await s('GET', '/lessons/' + d.lessons.find((l) => l.date <= d.today).id)).status, 200);
});
test('الاختبار: الإجابات مخفية، تصحيح، محاولة واحدة، ثم شهادة', async () => {
  const s = await login('student'), ex = (await s('GET', '/exams')).data.exams, e = ex.find((x) => x.state === 'open'), soon = ex.find((x) => x.state === 'soon');
  assert.equal((await s('POST', `/quizzes/${soon.id}/start`)).status, 400);
  const id = (await s('POST', `/quizzes/${e.id}/start`)).data.attempt, at = (await s('GET', '/attempts/' + id)).data;
  assert.ok(at.remaining > 0 && at.questions.every((q) => !('correct' in q)));
  const want = { 'كم عدد سور القرآن الكريم؟': [1], 'كم عدد أجزاء القرآن الكريم؟': [1] };
  const answers = Object.fromEntries(at.questions.map((q) => [q.id, want[q.text] || [3, 0, 1]]));
  assert.equal((await s('PUT', '/attempts/' + id, { answers, submit: true })).status, 200);
  const done = (await s('GET', '/attempts/' + id)).data;
  assert.deepEqual([done.score, done.total, done.grade], [2, 3, 'جيد']);
  assert.equal((await s('PUT', '/attempts/' + id, { answers })).status, 409);
  assert.equal((await s('POST', `/quizzes/${e.id}/start`)).status, 400);
  assert.equal((await (await login('admin'))('GET', '/attempts/' + id)).status, 404);
  assert.deepEqual((await s('GET', '/certificates')).data, []); // باقي اختبار في الفصل
});
test('السؤال المجهول: مخفي عن الطلاب، ظاهر للإدارة، والرد يولّد إشعارًا', async () => {
  const w = client(); await w('POST', '/register', reg());
  const s = await login('student'), a = await login('admin'), l = (await s('GET', '/dashboard')).data.missed[0].id;
  await w('POST', `/lessons/${l}/questions`, { text: 'سؤال مجهول للاختبار', anon: true });
  const find = async (c) => (await c('GET', '/questions')).data.find((q) => q.text === 'سؤال مجهول للاختبار');
  assert.equal((await find(s)).author, 'طالب (مجهول)'); assert.equal((await find(a)).author, 'سارة اختبار');
  const { id } = await find(a);
  assert.equal((await a('POST', `/admin/reply/question/${id}`, { text: 'هذه الإجابة' })).status, 200);
  assert.ok((await w('GET', '/notifications')).data.some((n) => n.link === `/app/questions/${id}`));
  assert.equal((await w('PUT', '/questions/' + id, { text: 'تعديل بعد الإجابة' })).status, 400);
});
test('التسميع: رفع وتشغيل وخصوصية', async () => {
  const s = await login('student'), w = client(); await w('POST', '/register', reg());
  const c = (await s('GET', '/courses')).data.find((x) => x.title === 'علوم القرآن'), l = (await s('GET', '/courses/' + c.id)).data.lessons[0].id, audio = new Uint8Array([1, 2, 3, 4]);
  assert.equal((await s('POST', `/lessons/${l}/recitations`, audio, { 'content-type': 'text/html' })).status, 400);
  assert.equal((await s('POST', `/lessons/${l}/recitations`, audio, { 'content-type': 'audio/webm' })).status, 200);
  const { id } = (await s('GET', '/lessons/' + l)).data.recitations[0];
  assert.deepEqual((await s('GET', `/recitations/${id}/audio`)).data, audio);
  assert.equal((await w('GET', `/recitations/${id}/audio`)).status, 404);
});
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]), PDF = new TextEncoder().encode('%PDF-1.4 test');
const form = (fields, files = []) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); for (const [n, b] of files) f.append('files', new Blob([b]), n); return f; };
const stored = () => readdirSync(join(dir, 'uploads')).length;
test('مرفقات السؤال: رفع، عرض، إخفاء الاسم، رد بمرفق، وحذف من القرص', async () => {
  const w = client(); await w('POST', '/register', reg());
  const s = await login('student'), a = await login('admin'), l = (await s('GET', '/dashboard')).data.missed[0].id, n0 = stored();
  assert.equal((await w('POST', `/lessons/${l}/questions`, form({ text: 'سؤال\nبمرفقات', anon: 'on' }, [['سارة.png', PNG], ['واجب.pdf', PDF]]))).status, 200);
  const mine = (await w('GET', '/questions?tab=mine')).data[0], seen = (await s('GET', '/questions/' + mine.id)).data;
  assert.equal(mine.text, 'سؤال\nبمرفقات');
  assert.deepEqual(mine.files.map((f) => [f.name, f.mime]), [['سارة.png', 'image/png'], ['واجب.pdf', 'application/pdf']]);
  assert.deepEqual(seen.files.map((f) => f.name), ['مرفق 1', 'مرفق 2']);
  assert.ok(!JSON.stringify(seen).includes('سارة'));
  const url = '/attachments/' + mine.files[0].id;
  assert.deepEqual((await s('GET', url)).data, PNG);
  assert.equal((await client()('GET', url)).status, 401);
  // تعديل: حذف ملف وإضافة آخر
  assert.equal((await s('PUT', '/questions/' + mine.id, form({ text: 'تعديل غريب' }))).status, 400);
  assert.equal((await w('PUT', '/questions/' + mine.id, form({ text: 'سؤال معدّل', drop: mine.files[0].id }, [['ب.pdf', PDF]]))).status, 200);
  assert.deepEqual((await w('GET', '/questions/' + mine.id)).data.files.map((f) => f.name), ['واجب.pdf', 'ب.pdf']);
  assert.equal((await w('GET', url)).status, 404); assert.equal(stored(), n0 + 2);
  assert.equal((await a('POST', '/admin/reply/question/' + mine.id, form({ text: 'الإجابة' }, [['شرح.pdf', PDF]]))).status, 200);
  const done = (await s('GET', '/questions/' + mine.id)).data;
  assert.deepEqual([done.answer, done.answer_files[0].name, done.files.length], ['الإجابة', 'شرح.pdf', 2]);
  await s('DELETE', '/questions/' + mine.id); assert.equal(stored(), n0 + 3); // ليس صاحبه
  await w('DELETE', '/questions/' + mine.id); assert.equal(stored(), n0);
});
test('مرفقات السؤال: رفض النوع والعدد والحجم بدون حفظ أي شيء', async () => {
  const s = await login('student'), l = (await s('GET', '/dashboard')).data.missed[0].id, n0 = stored(), ask = (files) => s('POST', `/lessons/${l}/questions`, form({ text: 'سؤال مرفوض' }, files));
  const big = new Uint8Array(5e6 + 1); big.set(PDF);
  assert.equal((await ask([['x.png', new TextEncoder().encode('<script>alert(1)</script>')]])).status, 400);
  assert.equal((await ask([['a.pdf', PDF], ['x.svg', new TextEncoder().encode('<svg/>')]])).status, 400);
  assert.equal((await ask(Array(4).fill(['a.pdf', PDF]))).status, 400);
  assert.equal((await ask([['big.pdf', big]])).status, 400);
  assert.equal((await ask(Array(4).fill(['big.pdf', big]))).status, 413);
  assert.equal(stored(), n0); assert.ok(!(await s('GET', '/questions')).data.some((q) => q.text === 'سؤال مرفوض'));
});
test('مرفقات سؤال في مقرر النساء لا تظهر للرجال، وتُحذف مع الدرس', async () => {
  const w = client(), a = await login('admin'), s = await login('student'); await w('POST', '/register', reg());
  const { id } = (await a('POST', '/admin/courses', { title: 'خاص', term: '1', kind: 'extra', division: 'women' })).data;
  await a('POST', '/admin/lessons', { course_id: id, title: 'درس', date: '2026-01-01' });
  const l = (await w('GET', '/courses/' + id)).data.lessons[0].id, n0 = stored();
  await w('POST', `/lessons/${l}/questions`, form({ text: 'سؤال خاص' }, [['x.png', PNG]]));
  const f = (await w('GET', '/questions?tab=mine')).data[0].files[0].id;
  assert.equal((await w('GET', '/attachments/' + f)).status, 200);
  assert.equal((await s('GET', '/attachments/' + f)).status, 404);
  await a('DELETE', '/admin/lessons/' + l); assert.equal(stored(), n0);
});
test('مرفقات الشكاوى والرسائل: لصاحبها والإدارة فقط، والرد بمرفق', async () => {
  const s = await login('student'), a = await login('admin'), w = client(), n0 = stored(); await w('POST', '/register', reg());
  const quiz_id = (await s('GET', '/exams')).data.exams[0].id;
  assert.equal((await s('POST', '/tickets', form({ kind: 'exam', quiz_id, text: 'شكوى بمرفق' }, [['لقطة.png', PNG]]))).status, 200);
  assert.equal((await s('POST', '/tickets', form({ kind: 'general', text: 'رسالة بمرفق' }, [['طلب.pdf', PDF]]))).status, 200);
  assert.equal((await s('POST', '/tickets', form({ kind: 'general', text: 'مرفوضة' }, [['x.svg', new TextEncoder().encode('<svg/>')]]))).status, 400);
  assert.equal(stored(), n0 + 2);
  const mine = async (k) => (await s('GET', '/tickets?kind=' + k)).data[0], t = await mine('exam');
  assert.equal((await mine('general')).files[0].name, 'طلب.pdf'); assert.equal(t.files[0].name, 'لقطة.png');
  const url = t.files[0].url.replace('/api', '');
  assert.deepEqual((await s('GET', url)).data, PNG); assert.equal((await a('GET', url)).status, 200);
  assert.equal((await w('GET', url)).status, 404); assert.equal((await client()('GET', url)).status, 401);
  assert.equal((await a('GET', '/admin/inbox')).data.tickets.find((x) => x.id === t.id).files.length, 1);
  assert.equal((await a('POST', '/admin/reply/ticket/' + t.id, form({ text: 'تم الرد' }, [['رد.pdf', PDF]]))).status, 200);
  const r = await mine('exam'); assert.deepEqual([r.reply, r.answer_files[0].name, r.files.length], ['تم الرد', 'رد.pdf', 1]);
  assert.equal((await a('POST', '/admin/reply/ticket/' + t.id, form({ text: 'رد محدّث', drop: r.answer_files[0].id }))).status, 200);
  assert.equal((await mine('exam')).answer_files.length, 0); assert.equal(stored(), n0 + 2);
});
test('استعادة كلمة المرور تعمل مرة واحدة', async () => {
  const r = reg(), c = client(); await c('POST', '/register', r); await c('POST', '/reset/request', { email: r.email });
  const token = /token=([\w-]+)/.exec(readFileSync(join(dir, 'outbox.log'), 'utf8'))[1];
  assert.equal((await c('POST', '/reset/confirm', { token, password: 'brand-new-pass' })).status, 200);
  assert.equal((await c('GET', '/dashboard')).status, 401);
  assert.equal((await c('POST', '/reset/confirm', { token, password: 'brand-new-pass' })).status, 400);
  assert.equal((await c('POST', '/login', { email: r.email, password: 'brand-new-pass' })).status, 200);
});
test('الإدارة: إنشاء درس واختبار، ورفض روابط غير آمنة', async () => {
  const a = await login('admin'), { id } = (await a('POST', '/admin/courses', { title: 'مقرر اختبار', term: '2', kind: 'main', division: 'all' })).data;
  const l = { course_id: id, title: 'درس', date: '2026-01-01' };
  assert.equal((await a('POST', '/admin/lessons', { ...l, video: 'javascript:alert(1)' })).status, 400);
  assert.equal((await a('POST', '/admin/lessons', l)).status, 200);
  const q = { kind: 'exercise', course_id: id, title: 'تمرين' };
  assert.equal((await a('POST', '/admin/quizzes', { ...q, questions: 'سؤال؟\n- أ\n- ب' })).status, 400);
  assert.equal((await a('POST', '/admin/quizzes', { ...q, questions: 'سؤال؟\n* أ\n- ب' })).status, 200);
});
test('لا يمكن قراءة ملفات خارج public', async () => {
  for (const p of ['/..%2fseed.config.json', '/..%5cseed.config.json', '/%2e%2e/seed.config.json']) assert.ok(!(await (await fetch(base + p)).text()).includes('password'));
});
test('محاولات الدخول الكثيرة تتوقف', async () => {
  const c = client(); let last; for (let i = 0; i < 11; i++) last = await c('POST', '/login', { email: 'none@x.test', password: 'wrong-pass' });
  assert.equal(last.status, 429);
});
