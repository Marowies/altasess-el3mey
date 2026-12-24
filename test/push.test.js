import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encrypt, validSub } from '../server/webpush.js';

const PORT = 4398, PUSH = 4397, root = join(import.meta.dirname, '..'), origin = `http://127.0.0.1:${PUSH}`;
const dir = mkdtempSync(join(tmpdir(), 'taasees-push-')), cfg = JSON.parse(readFileSync(join(root, 'seed.config.json'), 'utf8'));
let srv, mock, db;
const got = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f) => { for (let i = 0; i < 100; i++) { const x = f(); if (x) return x; await sleep(50); } throw new Error('انتهت المهلة'); };

// جهاز وهمي يفك التشفير كما يفعل المتصفح
function device(path) {
  const e = createECDH('prime256v1'); e.generateKeys();
  const auth = randomBytes(16);
  const sub = { endpoint: `${origin}/${path}`, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } };
  const read = (b) => {
    const salt = b.subarray(0, 16), pub = b.subarray(21, 86), h = (s, k, i, n) => Buffer.from(hkdfSync('sha256', k, s, i, n));
    const ikm = h(auth, e.computeSecret(pub), Buffer.concat([Buffer.from('WebPush: info\0'), e.getPublicKey(), pub]), 32);
    const d = createDecipheriv('aes-128-gcm', h(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), h(salt, ikm, 'Content-Encoding: nonce\0', 12));
    d.setAuthTag(b.subarray(-16));
    const p = Buffer.concat([d.update(b.subarray(86, -16)), d.final()]);
    assert.equal(p.at(-1), 2);
    return JSON.parse(p.subarray(0, -1));
  };
  return { sub, inbox: () => got.filter((g) => g.path === '/' + path).map((g) => read(g.body)) };
}
const client = () => { let cookie = ''; return async (method, path, body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/api${path}`, { method, headers: { cookie }, body: body && JSON.stringify(body) });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  return { status: r.status, data: await r.json() };
}; };
const login = async (who) => { const c = client(); assert.equal((await c('POST', '/login', cfg[who])).status, 200); return c; };

before(async () => {
  mock = http.createServer((q, r) => { const p = []; q.on('data', (c) => p.push(c)); q.on('end', () => { got.push({ path: q.url, headers: q.headers, body: Buffer.concat(p) }); r.writeHead(q.url.startsWith('/gone') ? 410 : q.url.startsWith('/busy') ? 503 : 201).end(); }); }).listen(PUSH, '127.0.0.1');
  srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT, DATA_DIR: dir, PUSH_TEST_ORIGIN: origin }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${PORT}`); break; } catch (e) { if (i > 100) throw e; await sleep(100); } }
  db = new DatabaseSync(join(dir, 'taasees.db'));
});
after(async () => { db.close(); mock.close(); mock.closeAllConnections(); srv.kill(); await new Promise((r) => srv.once('exit', r)); rmSync(dir, { recursive: true, force: true }); });

test('التشفير يطابق المثال المنشور في RFC 8291', () => {
  const out = encrypt({ p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, 'When I grow up, I want to be a watermelon',
    { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' });
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});
test('لا نقبل عناوين غير خدمات الإشعارات المعروفة', () => {
  const { keys } = device('x').sub;
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/a', 'https://wns2-par02p.notify.windows.com/a']) assert.ok(validSub({ endpoint, keys }), endpoint);
  for (const endpoint of ['http://fcm.googleapis.com/a', 'https://127.0.0.1/a', 'https://evil.com/fcm.googleapis.com', 'https://xfcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://fcm.googleapis.com@evil.com/a', '']) assert.ok(!validSub({ endpoint, keys }), endpoint);
  assert.ok(!validSub({ endpoint: 'https://fcm.googleapis.com/a', keys: { ...keys, p256dh: 'AAAA' } }));
  assert.ok(!validSub(null));
});
test('إعلان الإدارة يصل مشفّرًا وموقّعًا، وعدّاد غير المقروء صحيح', async () => {
  const s = await login('student'), a = await login('admin'), d = device('ok1');
  assert.equal((await client()('POST', '/push/subscribe', { subscription: d.sub })).status, 401);
  assert.equal((await s('POST', '/push/subscribe', { subscription: { ...d.sub, endpoint: 'https://127.0.0.1/x' } })).status, 400);
  assert.equal((await s('POST', '/push/subscribe', { subscription: d.sub, tz: 'Africa/Cairo' })).status, 200);
  const info = (await s('GET', '/push')).data; assert.deepEqual([info.devices, info.prefs.tz], [1, 'Africa/Cairo']);
  await a('POST', '/admin/announce', { title: 'موعد جديد', body: 'تفاصيل الموعد' });
  const [m] = await until(() => d.inbox().length && d.inbox());
  assert.deepEqual([m.title, m.body, m.url], ['موعد جديد', 'تفاصيل الموعد', '/app/notifications']);
  assert.equal(m.unread, (await s('GET', '/me')).data.unread);
  const [, t, k] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(got[0].headers.authorization), [h, c, sig] = t.split('.'), raw = Buffer.from(k, 'base64url');
  assert.equal(k, info.key);
  assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, origin);
  const n = (await s('GET', '/me')).data.unread;
  await s('POST', '/notifications/read', { id: m.id }); assert.equal((await s('GET', '/me')).data.unread, n - 1);
});
test('الرد يصل لصاحبه فقط، والتفضيلات محترمة', async () => {
  const s = await login('student'), a = await login('admin'), d = device('ok2'), other = device('ok3');
  await s('POST', '/push/subscribe', { subscription: d.sub }); await a('POST', '/push/subscribe', { subscription: other.sub });
  const ask = async (text) => { await s('POST', '/tickets', { kind: 'general', text }); return (await s('GET', '/tickets?kind=general')).data[0].id; };
  await a('POST', `/admin/reply/ticket/${await ask('رسالة أولى')}`, { text: 'رد أول' });
  assert.equal((await until(() => d.inbox()[0])).body, 'رد أول');
  assert.equal((await s('PUT', '/push/prefs', { news: true, hour: 3 })).status, 400);
  assert.equal((await s('PUT', '/push/prefs', { news: true, hour: 7 })).status, 200);
  await a('POST', `/admin/reply/ticket/${await ask('رسالة ثانية')}`, { text: 'رد ثان' });
  await a('POST', '/admin/announce', { title: 'علامة النهاية' });
  await until(() => d.inbox().some((x) => x.title === 'علامة النهاية'));
  assert.ok(!d.inbox().some((x) => x.body === 'رد ثان')); assert.ok(!other.inbox().some((x) => x.body === 'رد أول'));
});
test('الخروج يوقف الإشعارات، والاشتراك الملغي يُحذف، والعطل المؤقت يُعاد', async () => {
  const s = await login('student'), a = await login('admin'), out = device('out'), gone = device('gone'), busy = device('busy'), s2 = await login('student'), s3 = await login('student');
  await s('POST', '/push/subscribe', { subscription: out.sub }); await s2('POST', '/push/subscribe', { subscription: gone.sub }); await s3('POST', '/push/subscribe', { subscription: busy.sub });
  await s('POST', '/logout');
  await a('POST', '/admin/announce', { title: 'بعد الخروج' });
  await until(() => got.some((g) => g.path === '/gone') && got.some((g) => g.path === '/busy'));
  const row = (p) => db.prepare('SELECT s.id,q.tries,q.next_at FROM push_subs s LEFT JOIN push_queue q ON q.sub_id=s.id WHERE s.endpoint=?').get(`${origin}/${p}`);
  await until(() => !row('gone') && row('busy').tries === 1);
  assert.ok(row('busy').next_at > Date.now() + 20_000);
  assert.equal(row('out'), undefined); assert.equal(out.inbox().length, 0);
});
test('جلسة الطالب النشط تتجدد', async () => {
  const s = await login('student'); db.exec(`UPDATE sessions SET expires=${Date.now() + 5 * 864e5}`);
  await s('GET', '/me');
  assert.ok(db.prepare('SELECT MAX(expires) m FROM sessions').get().m > Date.now() + 29 * 864e5);
});
test('الإدارة تُنبَّه بما ينتظر ردها، بلا اسم الطالب', async () => {
  const s = await login('student'), a = await login('admin'), d = device('boss');
  await a('POST', '/push/subscribe', { subscription: d.sub });
  const id = (await s('GET', '/dashboard')).data.missed[0].id, name = cfg.student.first;
  assert.equal((await s('POST', `/lessons/${id}/questions`, { text: 'سؤال مجهول للاختبار', anon: true })).status, 200);
  await s('POST', '/tickets', { kind: 'general', text: 'رسالة للاختبار' });
  await s('POST', '/me/division', { division: 'women', reason: 'سبب للاختبار' });
  await until(() => d.inbox().length === 3);
  assert.deepEqual(d.inbox().map((x) => x.url).sort(), ['/admin/inbox', '/admin/inbox?tab=tickets', '/admin/inbox?tab=tickets']);
  assert.ok(!JSON.stringify(d.inbox()).includes(name));
  // رسالة المدير نفسه لا تنبّه أحدًا
  await a('POST', '/tickets', { kind: 'general', text: 'رسالة من المدير' });
  await a('POST', '/admin/announce', { title: 'علامة' });
  await until(() => d.inbox().some((x) => x.title === 'علامة'));
  assert.equal(d.inbox().length, 4);
});
