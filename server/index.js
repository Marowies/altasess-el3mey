import http from 'node:http';
import { createReadStream, statSync, appendFileSync } from 'node:fs';
import { join, normalize, extname, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { ROOT, DATA, get, run } from './db.js';
import { routes } from './api.js';
import { flush } from './push.js';
import { remind } from './remind.js';

const PORT = Number(process.env.PORT || 4310);
const HOST = process.env.HOST || '127.0.0.1';
const PUB = join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.pdf': 'application/pdf', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; media-src 'self' blob: https:; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
};
const sha = (s) => createHash('sha256').update(s).digest('hex');

const compiled = routes.map(([method, path, role, fn, opt = {}]) => ({
  method, role, fn, opt, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'),
}));

function readBody(req, max) {
  return new Promise((ok, no) => {
    const parts = [];
    let n = 0, over = false;
    req.on('data', (c) => {
      n += c.length;
      if (over) return;
      if (n > max) { over = true; no(Object.assign(new Error('الملف أكبر من الحد المسموح'), { status: 413 })); } else parts.push(c);
    });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', no);
  });
}

// نموذج فيه ملفات: الحقول في body والملفات منفصلة في files
async function readForm(raw, type) {
  let form;
  try { form = await new Response(raw, { headers: { 'content-type': type } }).formData(); } catch { throw Object.assign(new Error('بيانات غير صالحة'), { status: 400 }); }
  const body = { drop: form.getAll('drop') }, files = [];
  for (const [k, v] of form) {
    if (typeof v !== 'string') files.push({ name: v.name, data: Buffer.from(await v.arrayBuffer()) });
    else if (k !== 'drop') body[k] = v.replace(/\r\n/g, '\n');
  }
  return { body, files };
}

function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function sendFile(req, res, file, type, extra = {}) {
  const { size } = statSync(file);
  const h = { 'Content-Type': type, 'Accept-Ranges': 'bytes', ...extra };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...h, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...h, 'Content-Length': size });
  return createReadStream(file).pipe(res);
}

// حماية من CSRF: أي طلب يغيّر بيانات لازم يكون من نفس الموقع
function sameOrigin(req) {
  const o = req.headers.origin;
  if (o) { try { return new URL(o).host === req.headers.host; } catch { return false; } }
  const site = req.headers['sec-fetch-site'];
  return !site || site === 'same-origin' || site === 'none';
}

async function api(req, res, url) {
  const hits = compiled.map((r) => ({ r, m: r.re.exec(url.pathname) })).filter((x) => x.m);
  const hit = hits.find((x) => x.r.method === req.method);
  if (!hit) return send(res, hits.length ? 405 : 404, { error: 'المسار غير موجود' });
  if (req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'طلب من مصدر غير مسموح' });

  const token = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const user = token ? get('SELECT u.*,s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?', sha(token), Date.now()) : null;
  const { role, fn, opt } = hit.r;
  if (role !== 'public' && !user) return send(res, 401, { error: 'سجّل الدخول أولًا' });
  if (role === 'admin' && user.role !== 'admin') return send(res, 403, { error: 'هذه الصفحة للإدارة فقط' });

  let body = {}, files = [];
  if (req.method !== 'GET') {
    const type = req.headers['content-type'] || '', multi = opt.form && type.startsWith('multipart/form-data');
    const raw = await readBody(req, multi ? 16e6 : opt.raw ? 10e6 : 200e3);
    if (opt.raw) body = raw;
    else if (multi) ({ body, files } = await readForm(raw, type));
    else if (raw.length) {
      try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'بيانات غير صالحة' }); }
      if (!body || typeof body !== 'object') body = {};
    }
  }
  const ctx = {
    req, user, body, files, token, sha,
    params: hit.m.groups || {}, query: Object.fromEntries(url.searchParams), ip: req.socket.remoteAddress,
    cookie(value, maxAge) { res.setHeader('Set-Cookie', `sid=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${process.env.SECURE_COOKIE ? '; Secure' : ''}`); },
    file(path, type, extra) { sendFile(req, res, path, type, extra); },
    // لا يوجد SMTP محليًا: الرسائل تُكتب في data/outbox.log
    mail(to, subject, text) { appendFileSync(join(DATA, 'outbox.log'), `--- ${new Date().toISOString()}\nTo: ${to}\nSubject: ${subject}\n\n${text}\n\n`); },
  };
  // الجلسة تتجدد مع الاستخدام حتى لا تتوقف الإشعارات عن طالب نشط
  if (user && user.expires < Date.now() + 25 * 864e5) {
    run('UPDATE sessions SET expires=? WHERE hash=?', Date.now() + 30 * 864e5, sha(token));
    ctx.cookie(token, 30 * 86400);
  }
  const out = await fn(ctx);
  if (out !== undefined) send(res, 200, out);
}

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, { error: 'غير مسموح' });
    let p = normalize(join(PUB, decodeURIComponent(url.pathname)));
    if (p !== PUB && !p.startsWith(PUB + sep)) p = PUB;
    let ok = false;
    try { ok = statSync(p).isFile(); } catch { /* غير موجود */ }
    if (!ok) {
      if (extname(url.pathname)) return send(res, 404, { error: 'غير موجود' });
      p = join(PUB, 'index.html');
    }
    sendFile(req, res, p, TYPES[extname(p)] || 'application/octet-stream', { 'Cache-Control': ok && /^\/(img|icons)\//.test(url.pathname) ? 'public, max-age=86400' : 'no-cache' });
  } catch (e) {
    const status = e.status || (e instanceof URIError ? 400 : 500);
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: e.status ? e.message : 'حدث خطأ غير متوقع' });
    else res.end();
  }
});

run('DELETE FROM sessions WHERE expires<?', Date.now());
const every = (ms, fn) => setInterval(() => { try { fn(); } catch (e) { console.error(e); } }, ms);
every(15_000, flush);
every(60_000, remind);
server.listen(PORT, HOST, () => console.log(`برنامج التأسيس العلمي (نسخة محلية): http://localhost:${server.address().port}`));
