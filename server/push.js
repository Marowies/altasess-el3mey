/* الإشعارات: داخل المنصة + طابور إرسال للأجهزة محفوظ في قاعدة البيانات */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, all, get, run } from './db.js';
import { encrypt, newKeys, publicKey, vapid } from './webpush.js';

const KEYS = join(DATA, 'vapid.json');
if (!existsSync(KEYS)) writeFileSync(KEYS, JSON.stringify(newKeys()), { mode: 0o600 });
const jwk = JSON.parse(readFileSync(KEYS, 'utf8'));
export const pushKey = publicKey(jwk);
const SUBJECT = process.env.VAPID_SUBJECT || (process.env.BASE_URL?.startsWith('https://') ? process.env.BASE_URL : 'mailto:admin@example.com');
const DAY = 864e5;

export const PREFS = { daily: 1, exams: 1, replies: 1, news: 1, hour: 18, tz: '' };
export const prefsOf = (uid) => ({ ...PREFS, ...get('SELECT daily,exams,replies,news,hour,tz FROM notif_prefs WHERE user_id=?', uid) });
export const unreadOf = (u) => get(`SELECT COUNT(*) n FROM notifs n WHERE (n.user_id=? OR (n.user_id IS NULL AND n.created>=datetime(?,'-1 day')))
  AND NOT EXISTS(SELECT 1 FROM notif_reads r WHERE r.notif_id=n.id AND r.user_id=?)`, u.id, u.created, u.id).n;

let soon = null;
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).toWellFormed() + '…' : s);
/** يضع الإشعار في الطابور لأجهزة المستخدم (أو الكل لو uid فارغ)، حسب تفضيلاته */
export function enqueue(uid, kind, { title, body = '', url = '', id = null, tag = '' }, ttl = DAY, session = null) {
  const now = Date.now(), payload = JSON.stringify({ title: clip(title, 120), body: clip(body, 300), url: url || '/app/notifications', id, tag: tag || (id ? `n${id}` : kind) });
  const pref = { daily: 'p.daily', exams: 'p.exams', replies: 'p.replies', news: 'p.news' }[kind];
  run(`INSERT INTO push_queue(sub_id,payload,next_at,expires) SELECT s.id,?,?,? FROM push_subs s JOIN sessions x ON x.hash=s.session
    LEFT JOIN notif_prefs p ON p.user_id=s.user_id WHERE x.expires>? AND (? IS NULL OR s.user_id=?) AND (? IS NULL OR s.session=?) ${pref ? `AND COALESCE(${pref},1)=1` : ''}`,
  payload, now, now + ttl, now, uid, uid, session, session);
  if (!soon) soon = setImmediate(() => { soon = null; flush(); });
}
export function notify(uid, title, body, url, kind = 'replies') {
  const id = Number(run('INSERT INTO notifs(user_id,title,body,link) VALUES(?,?,?,?)', uid, title, body, url).lastInsertRowid);
  enqueue(uid, kind, { title, body, url, id });
}

/** تنبيه من عليه الرد: مدرسو المقرر، أو الإدارة لو الأمر إداري أو المقرر بلا مدرس. بلا اسم الطالب، لأن الإشعار يظهر على شاشة القفل */
export function notifyStaff(from, courseId, title, text, url) {
  if (from.role === 'admin') return;
  const teachers = courseId ? all('SELECT user_id id FROM teacher_courses WHERE course_id=?', courseId) : [];
  for (const x of teachers.length ? teachers : all("SELECT id FROM users WHERE role='admin'")) if (x.id !== from.id) notify(x.id, title, clip(text, 140), url);
}

async function send(q) {
  const u = get('SELECT * FROM users WHERE id=?', q.user_id);
  let status = 0, wait = 0;
  try {
    const r = await fetch(q.endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: vapid(jwk, q.endpoint, SUBJECT), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(Math.max(0, Math.round((q.expires - Date.now()) / 1000))), Urgency: 'normal' },
      body: encrypt(q, JSON.stringify({ ...JSON.parse(q.payload), unread: unreadOf(u) })),
    });
    status = r.status; wait = Number(r.headers.get('retry-after')) * 1000 || 0;
    await r.body?.cancel();
  } catch { /* مشكلة شبكة: نعيد المحاولة */ }
  if (status >= 200 && status < 300) return run('DELETE FROM push_queue WHERE id=?', q.id);
  if (status === 404 || status === 410) return run('DELETE FROM push_subs WHERE id=?', q.sub_id); // الجهاز ألغى الاشتراك
  if ((status >= 400 && status < 500 && status !== 429 && status !== 408) || q.tries >= 6) {
    console.error(`إشعار لم يُرسل (${status || 'شبكة'}) إلى ${new URL(q.endpoint).host}`);
    return run('DELETE FROM push_queue WHERE id=?', q.id);
  }
  return run('UPDATE push_queue SET tries=tries+1,next_at=? WHERE id=?', Date.now() + Math.max(wait, 30_000 * 2 ** q.tries), q.id);
}
let busy = false;
export async function flush() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      run('DELETE FROM push_queue WHERE expires<?', Date.now());
      const due = all('SELECT q.*,s.user_id,s.endpoint,s.p256dh,s.auth FROM push_queue q JOIN push_subs s ON s.id=q.sub_id WHERE q.next_at<=? ORDER BY q.id LIMIT 25', Date.now());
      if (!due.length) break;
      await Promise.all(due.map(send));
    }
  } catch (e) { console.error(e); } finally { busy = false; }
}
