/* نسخة احتياطية آمنة والسيرفر شغال: قاعدة البيانات والمرفقات ومفتاح الإشعارات */
import { DatabaseSync, backup } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), data = process.env.DATA_DIR || join(root, 'data');
if (!existsSync(join(data, 'taasees.db'))) { console.error(`لا توجد قاعدة بيانات في ${data}`); process.exit(1); }
const to = join(process.env.BACKUP_DIR || join(root, 'backups'), new Date().toISOString().slice(0, 19).replace(/:/g, '-'));
mkdirSync(to, { recursive: true });
// القاعدة قبل المرفقات: أي ملف تذكره القاعدة يكون موجودًا وقت نسخ المجلد
const db = new DatabaseSync(join(data, 'taasees.db'));
await backup(db, join(to, 'taasees.db'));
db.close();
// ملفًا ملفًا: cpSync يوقف Node على ويندوز لو المسار فيه حروف عربية
mkdirSync(join(to, 'uploads'));
const files = ['vapid.json', ...readdirSync(join(data, 'uploads')).map((f) => join('uploads', f))];
for (const f of files) {
  try { copyFileSync(join(data, f), join(to, f)); } catch (e) { if (e.code !== 'ENOENT') throw e; } // حُذف أثناء النسخ
}
const copy = new DatabaseSync(join(to, 'taasees.db'));
copy.exec('PRAGMA journal_mode = DELETE'); // ملف واحد مكتمل بلا wal
const ok = copy.prepare('PRAGMA integrity_check').get().integrity_check;
copy.close();
if (ok !== 'ok') { console.error('النسخة غير سليمة:', ok); process.exit(1); }
console.log(`تمت النسخة الاحتياطية: ${to}`);
