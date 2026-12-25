import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'taasees-remind-'));
process.env.DATA_DIR = dir;
const { db, all, get, run, day } = await import('../server/db.js');
const { remind } = await import('../server/remind.js');
after(async () => { await new Promise((r) => setTimeout(r, 500)); db.close(); rmSync(dir, { recursive: true, force: true }); });

const uid = get("SELECT id FROM users WHERE role='student'").id;
run("INSERT INTO sessions VALUES('h',?,?)", uid, Date.now() + 9e9);
run("INSERT INTO push_subs(user_id,session,endpoint,p256dh,auth) VALUES(?,'h','http://127.0.0.1:9/x','BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4','BTBZMqHH6r4Tts7J_aSIgg')", uid);
const prefs = (daily, exams, hour, tz) => run('INSERT OR REPLACE INTO notif_prefs VALUES(?,?,?,1,1,?,?)', uid, daily, exams, hour, tz);
const reset = () => { run('DELETE FROM push_queue'); run('DELETE FROM notif_runs'); run('DELETE FROM notifs'); };
const queue = () => all('SELECT payload FROM push_queue ORDER BY id').map((r) => JSON.parse(r.payload));
const c = get("SELECT id FROM courses WHERE division='all' LIMIT 1").id;
run('DELETE FROM lessons'); run('DELETE FROM quizzes');
const lesson = (title) => Number(run('INSERT INTO lessons(course_id,pos,title,date) VALUES(?,1,?,?)', c, title, day()).lastInsertRowid);
const utc = (h, m = 0) => new Date(Date.UTC(2026, 6, 15, h, m)); // القاهرة صيفًا = UTC+3

test('التذكير في ساعة الطالب بتوقيت بلده، ومرة واحدة في اليوم', () => {
  reset(); prefs(1, 1, 18, 'Africa/Cairo'); const id = lesson('الوحدة الأولى');
  remind(utc(14, 59)); assert.equal(queue().length, 0);
  remind(utc(15, 0)); remind(utc(15, 1));
  assert.deepEqual(queue().map((x) => x.url), [`/app/lessons/${id}`]);
  run('DELETE FROM notif_runs'); run('DELETE FROM push_queue');
  remind(utc(18, 0)); assert.equal(queue().length, 0); // فاتت المهلة
  prefs(1, 1, 18, 'Asia/Riyadh'); remind(utc(15, 0)); assert.equal(queue().length, 1);
  prefs(1, 1, 18, 'America/New_York'); reset(); remind(utc(15, 0)); assert.equal(queue().length, 0);
});
test('لا تذكير لمن أكمل درسه أو أوقف التذكير', () => {
  reset(); prefs(0, 1, 18, 'Africa/Cairo'); remind(utc(15)); assert.equal(queue().length, 0);
  reset(); prefs(1, 1, 18, 'Africa/Cairo');
  for (const l of all('SELECT id FROM lessons')) run('INSERT INTO progress VALUES(?,?,?)', uid, l.id, day());
  remind(utc(15)); assert.equal(queue().length, 0);
});
test('عدد كبير: دفعات متتالية، وكل طالب مرة واحدة', () => {
  reset(); prefs(1, 1, 18, 'Africa/Cairo');
  for (let i = 0; i < 450; i++) run("INSERT INTO users(first,last,email,pw) VALUES('أ','ب',?,'x')", `bulk${i}@x.test`);
  run("INSERT INTO notif_prefs SELECT id,1,1,1,1,18,'Africa/Cairo' FROM users WHERE email LIKE 'bulk%'");
  let calls = 1; while (remind(utc(15))) calls++;
  assert.equal(calls, 3); assert.ok(get('SELECT COUNT(*) n FROM notif_runs').n >= 451);
  assert.equal(remind(utc(15)), false);
  run("DELETE FROM users WHERE email LIKE 'bulk%'");
});
test('الاختبارات: فُتح، ينتهي غدًا، آخر يوم، ولا شيء بعد التسليم', () => {
  reset(); const q = (t, o, x) => Number(run("INSERT INTO quizzes(kind,course_id,title,opens,closes) VALUES('exam',?,?,?,?)", c, t, o, x).lastInsertRowid);
  q('جديد', day(), day(5)); q('غدا', day(-3), day(1)); q('اليوم', day(-3), day()); q('بعيد', day(-3), day(4));
  const done = q('مُسلَّم', day(-3), day()); run('INSERT INTO attempts(quiz_id,user_id,started,submitted) VALUES(?,?,1,2)', done, uid);
  remind(utc(15));
  assert.deepEqual(queue().map((x) => [x.body, x.title]), [['جديد', 'اختبار جديد متاح الآن'], ['غدا', 'الاختبار ينتهي غدًا'], ['اليوم', 'اليوم آخر موعد للاختبار']]);
  assert.equal(all('SELECT id FROM notifs WHERE user_id=?', uid).length, 3);
});
