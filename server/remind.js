/* تذكير واحد يوميًا لكل طالب في الساعة التي اختارها، بتوقيت بلده */
import { all, run, tx, day } from './db.js';
import { PREFS, enqueue, notify } from './push.js';

const zones = new Map();
function local(tz, now) {
  if (!zones.has(tz)) zones.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }));
  const p = Object.fromEntries(zones.get(tz).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
const seen = "(c.division='all' OR c.division=?)";

const BATCH = 200;
/** يعالج دفعة واحدة ويرجع true لو بقي غيرها، حتى لا يتوقف السيرفر على كل الطلاب مرة واحدة */
export function remind(now = new Date()) {
  const due = [], clock = new Map();
  for (const u of all(`SELECT u.id,u.division,p.daily,p.exams,p.hour,p.tz,r.on_date FROM users u LEFT JOIN notif_prefs p ON p.user_id=u.id LEFT JOIN notif_runs r ON r.user_id=u.id WHERE u.role='student'`)) {
    const tz = u.tz ?? '', at = clock.get(tz) || clock.set(tz, local(tz, now)).get(tz), hour = u.hour ?? PREFS.hour;
    // مهلة 3 ساعات لو السيرفر كان واقفًا، وبعدها نتركه لليوم التالي بدل إزعاجه متأخرًا
    if (at.hour < hour || at.hour >= hour + 3 || u.on_date === at.date) continue;
    if (due.length === BATCH) { tx(() => due.forEach(tell)); return true; }
    due.push({ ...u, today: at.date });
  }
  if (due.length) tx(() => due.forEach(tell));
  return false;
}
function tell(u) {
  const today = day(), tomorrow = day(1);
  run('INSERT INTO notif_runs VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET on_date=excluded.on_date', u.id, u.today);
  if (u.exams ?? 1) {
    for (const q of all(`SELECT q.id,q.title,q.opens,q.closes FROM quizzes q JOIN courses c ON c.id=q.course_id WHERE q.kind='exam' AND ${seen}
      AND (q.opens=? OR (q.closes IN (?,?) AND (q.opens IS NULL OR q.opens<=?))) AND NOT EXISTS(SELECT 1 FROM attempts a WHERE a.quiz_id=q.id AND a.user_id=? AND a.submitted IS NOT NULL)`, u.division, today, today, tomorrow, today, u.id)) {
      notify(u.id, q.closes === today ? 'اليوم آخر موعد للاختبار' : q.closes === tomorrow ? 'الاختبار ينتهي غدًا' : 'اختبار جديد متاح الآن', q.title, '/app/exams', 'exams');
    }
  }
  if (!(u.daily ?? 1)) return;
  const left = all(`SELECT l.id,l.title,c.title course FROM lessons l JOIN courses c ON c.id=l.course_id WHERE l.date=? AND ${seen}
    AND NOT EXISTS(SELECT 1 FROM progress p WHERE p.lesson_id=l.id AND p.user_id=?) ORDER BY l.course_id`, today, u.division, u.id);
  if (left.length) {
    enqueue(u.id, 'daily', left.length === 1 ? { title: 'درس اليوم في انتظارك', body: `${left[0].course}: ${left[0].title}`, url: `/app/lessons/${left[0].id}` }
      : { title: left.length === 2 ? 'درسان اليوم في انتظارك' : 'دروس اليوم في انتظارك', body: left.map((l) => l.course).join('، '), url: '/app' }, 6 * 36e5);
  }
}
