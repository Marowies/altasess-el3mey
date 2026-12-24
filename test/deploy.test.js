import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), cfg = JSON.parse(readFileSync(join(root, 'seed.config.json'), 'utf8'));
const running = new Set();
const temp = (t) => { const d = mkdtempSync(join(tmpdir(), 'تأسيس-dep-')); t.after(async () => { await Promise.all([...running].filter((p) => p.dir === d).map((p) => { p.kill(); return p.done; })); rmSync(d, { recursive: true, force: true }); }); return d; };
const node = (file, env) => { const p = spawn(process.execPath, [file], { cwd: root, env: { ...process.env, ...env } }); p.out = ''; p.dir = env.DATA_DIR; running.add(p); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { p.out += d; }); p.done = new Promise((r) => p.once('exit', () => { running.delete(p); r(p.exitCode); })); return p; };
async function up(t, port, env) {
  const p = node('server/index.js', { PORT: port, ...env });
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/api/health`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('السيرفر لم يبدأ: ' + p.out);
}
const ADMIN = { ADMIN_EMAIL: 'boss@x.test', ADMIN_PASSWORD: 'a-long-test-password' }, live = { BASE_URL: 'https://x.test', ...ADMIN };

test('لا يعمل على الإنترنت بحسابات تجريبية', async (t) => {
  const a = node('server/index.js', { PORT: 4391, DATA_DIR: temp(t), BASE_URL: 'https://x.test', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' });
  assert.notEqual(await a.done, 0); assert.match(a.out, /ADMIN_PASSWORD/);
  // قاعدة بيانات أُنشئت محليًا ثم نُقلت كما هي
  const dir = temp(t), b = node('server/index.js', { PORT: 4392, DATA_DIR: dir });
  while (!b.out.includes('http')) await new Promise((r) => setTimeout(r, 50));
  b.kill(); await b.done;
  const c = node('server/index.js', { PORT: 4392, DATA_DIR: dir, ...live });
  assert.notEqual(await c.done, 0); assert.match(c.out, /التجريبية/);
});
test('القفل: الصفحات والصور والبيانات محجوبة حتى تُكتب كلمة المرور', async (t) => {
  await up(t, 4393, { DATA_DIR: temp(t), SITE_PASSWORD: 'open-sesame', ...live });
  const at = (p, o) => fetch('http://127.0.0.1:4393' + p, { redirect: 'manual', ...o }), code = async (p, o) => (await at(p, o)).status;
  for (const p of ['/', '/app', '/img/staff/1.jpg', '/js/main.js', '/api/public', '/icons/../img/logo.png', '/icons/%2e%2e/img/logo.png']) assert.equal(await code(p), 401, p);
  for (const p of ['/manifest.webmanifest', '/sw.js', '/icons/icon-192.png', '/api/health']) assert.equal(await code(p), 200, p);
  // المسار بترميز لا يفكه المتصفح: يجب ألا يخرج من مجلد الأيقونات
  assert.equal(await code('/icons/..%2fimg/logo.png'), 401);
  const enter = (password, h) => at('/gate', { method: 'POST', body: new URLSearchParams({ password }), headers: h });
  assert.equal((await enter('wrong')).status, 401);
  assert.equal((await enter('open-sesame', { origin: 'https://evil.example' })).status, 401);
  const ok = await enter('open-sesame'), set = ok.headers.get('set-cookie');
  assert.equal(ok.status, 303); assert.match(set, /HttpOnly.*Secure/);
  const h = { headers: { cookie: set.split(';')[0] } };
  assert.equal(await code('/', h), 200); assert.equal(await code('/img/staff/1.jpg', h), 200);
  // الدخول بحساب الإدارة الجديد فقط
  const login = (email, password) => code('/api/login', { method: 'POST', body: JSON.stringify({ email, password }), ...h });
  assert.equal(await login(ADMIN.ADMIN_EMAIL, ADMIN.ADMIN_PASSWORD), 200);
  assert.notEqual(await login(cfg.admin.email, cfg.admin.password), 200); assert.notEqual(await login(cfg.student.email, cfg.student.password), 200);
  assert.ok((await at('/')).headers.get('strict-transport-security'));
});
test('رقم النسخة واحد في الصفحة وعامل الخدمة والـAPI', async (t) => {
  await up(t, 4394, { DATA_DIR: temp(t) });
  const get = (p) => fetch('http://127.0.0.1:4394' + p), v = (await (await get('/api/health')).json()).version;
  assert.match(v, /^[0-9a-f]{12}$/);
  assert.ok((await (await get('/')).text()).includes(`content="${v}"`)); assert.ok((await (await get('/sw.js')).text()).includes(`shell-${v}`));
  assert.equal((await get('/api/public')).headers.get('x-version'), v);
});
test('النسخة الاحتياطية والسيرفر شغال', async (t) => {
  const dir = temp(t), out = temp(t);
  await up(t, 4395, { DATA_DIR: dir });
  writeFileSync(join(dir, 'uploads', 'abc'), 'x');
  const b = node('scripts/backup.js', { DATA_DIR: dir, BACKUP_DIR: out });
  assert.equal(await b.done, 0, b.out);
  const [d] = readdirSync(out);
  for (const f of ['taasees.db', 'vapid.json', 'uploads/abc']) assert.ok(existsSync(join(out, d, f)), f);
});
