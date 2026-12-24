/* لوحة الإدارة */
import { html, page, forms, actions, api, post, put, del, render, toast, ask, fmt, TERMS, field, check, error, tabs, empty, attachments, picker, sendForm } from './core.js';
import { pushCard } from './pwa.js';

const A = 'admin';
const NAV = [['/admin', 'نظرة عامة'], ['/admin/content', 'المقررات والدروس'], ['/admin/quizzes', 'اختبار جديد'], ['/admin/inbox', 'الرسائل والأسئلة'], ['/admin/students', 'الطلاب']];
const shell = (path, title, body) => ({ title, body: html`<h1>لوحة الإدارة</h1><nav class="tabs">${NAV.map(([h, t]) => html`<a href="${h}" ${h === path ? html`aria-current="page"` : ''}>${t}</a>`)}</nav>${body}` });
const courseOpts = (cs) => cs.map((c) => [c.id, `${c.title} (${TERMS[c.term]})`]);

page('/admin', async () => {
  const d = await api('/admin/overview'), card = await pushCard();
  return shell('/admin', 'الإدارة', html`${card}<dl class="stats">${[['الطلاب', d.students, '/admin/students'], ['الدروس', d.lessons, '/admin/content'], ['أسئلة تنتظر إجابة', d.waiting_q, '/admin/inbox'], ['رسائل تنتظر ردًا', d.waiting_t, '/admin/inbox?tab=tickets'], ['تسميعات جديدة', d.waiting_r, '/admin/inbox?tab=recitations']].map(([t, n, h]) => html`<a class="card" href="${h}"><dt>${t}</dt><dd class="num">${n}</dd></a>`)}</dl>
    <div class="two"><form class="card" data-form="settings"><h2>الإعدادات</h2>${check('التسجيل مفتوح للطلاب الجدد', 'registration_open', d.settings.registration_open === '1')}${field('رابط القناة الإدارية', 'admin_channel', { value: d.settings.admin_channel, optional: true, ltr: true })}${field('رابط المجموعة التفاعلية', 'group_channel', { value: d.settings.group_channel, optional: true, ltr: true })}${error}<button class="btn">حفظ الإعدادات</button></form>
    <form class="card" data-form="announce"><h2>إعلان لكل الطلاب</h2><p><small>يظهر داخل المنصة للكل، ويصل كإشعار لمن فعّل الإشعارات (${d.devices} حتى الآن).</small></p>${field('العنوان', 'title')}${field('النص', 'body', { area: true, optional: true, rows: 3 })}${error}<button class="btn">انشر الإعلان</button></form></div>
    ${d.pledges.length ? html`<section class="card scroll"><h2>طلبات الدعم</h2><table><thead><tr><th>الاسم</th><th>البريد</th><th>عدد الطلاب</th><th>هدية إلى</th></tr></thead><tbody>${d.pledges.map((p) => html`<tr><td>${p.name}</td><td><bdi>${p.email}</bdi></td><td>${p.students}</td><td><bdi>${p.gift_to}</bdi></td></tr>`)}</tbody></table></section>` : ''}`);
}, A);
forms.settings = async (d) => { await put('/admin/settings', { ...d, registration_open: !!d.registration_open }); toast('حُفظت الإعدادات'); await render({ keep: true }); };
forms.announce = async (d, f) => { if (!(await ask('سيصل الإعلان لكل الطلاب.', 'انشر'))) return; await post('/admin/announce', d); f.reset(); toast('نُشر الإعلان'); };

page('/admin/content', async (_, q) => {
  const cs = await api('/courses'), cid = q.get('course') || cs[0]?.id, edit = q.get('lesson');
  const [c, l] = await Promise.all([cid ? api('/courses/' + cid) : null, edit ? api('/admin/lessons/' + edit) : {}]);
  return shell('/admin/content', 'المقررات والدروس', html`<label class="field narrow"><span>المقرر</span><select data-param="course">${courseOpts(cs).map(([v, t]) => html`<option value="${v}" ${String(v) === String(cid) ? 'selected' : ''}>${t}</option>`)}</select></label>
    <div class="two"><form class="card" data-form="lesson"><h2>${edit ? 'تعديل الدرس' : 'درس جديد'}</h2><input type="hidden" name="course_id" value="${cid}"><input type="hidden" name="id" value="${edit || ''}">
      ${field('عنوان الدرس', 'title', { value: l.title })}${field('تاريخ الفتح', 'date', { type: 'date', value: l.date || c?.today })}${field('المدرس', 'teacher', { value: l.teacher, optional: true })}${field('رابط الفيديو', 'video', { value: l.video, optional: true, ltr: true, hint: 'رابط يوتيوب أو ملف MP4 يبدأ بـ https' })}
      ${field('مدرس الشرح الثاني', 'teacher2', { value: l.teacher2, optional: true })}${field('رابط الشرح الثاني', 'video2', { value: l.video2, optional: true, ltr: true })}${field('رابط كتاب الدرس PDF', 'pdf', { value: l.pdf, optional: true, ltr: true })}${field('الملخص', 'summary', { value: l.summary, optional: true, area: true })}${check('فعّل التسميع الصوتي', 'recite', !!l.recite)}${error}
      <div class="row"><button class="btn">${edit ? 'حفظ التعديل' : 'أضف الدرس'}</button>${edit ? html`<a class="btn ghost" href="?course=${cid}">إلغاء</a>` : ''}</div></form>
    <div><section class="card"><h2>دروس المقرر</h2>${c?.lessons.length ? html`<ul class="list">${c.lessons.map((x) => html`<li class="lrow"><span class="grow"><strong>${x.title}</strong><small>${fmt.long(x.date)}</small></span><a class="btn small ghost" href="?course=${cid}&lesson=${x.id}">تعديل</a><button class="link bad" data-act="delLesson" data-id="${x.id}">حذف</button></li>`)}</ul>` : empty('لا دروس', 'أضف أول درس من النموذج.')}</section>
      <form class="card" data-form="file"><h2>ملف للمقرر</h2><input type="hidden" name="course_id" value="${cid}">${field('اسم الملف', 'title')}${field('الرابط', 'url', { ltr: true })}${error}<button class="btn">أضف الملف</button></form>
      <form class="card" data-form="course"><h2>مقرر جديد</h2>${field('اسم المقرر', 'title')}${field('الفصل', 'term', { options: [1, 2, 3, 4].map((t) => [t, TERMS[t]]) })}${field('النوع', 'kind', { options: [['main', 'أساسي'], ['extra', 'إضافي']] })}${field('يظهر لـ', 'division', { options: [['all', 'الجميع'], ['men', 'شعبة الرجال'], ['women', 'شعبة النساء']] })}${field('الوصف', 'description', { area: true, optional: true, rows: 2 })}${error}<button class="btn">أضف المقرر</button></form></div></div>`);
}, A);
forms.lesson = async (d) => { await post('/admin/lessons', d); toast(d.id ? 'حُفظ التعديل' : 'أُضيف الدرس'); history.replaceState(null, '', '?course=' + d.course_id); await render({ keep: true }); };
forms.file = async (d, f) => { await post('/admin/files', d); f.reset(); toast('أُضيف الملف'); };
forms.course = async (d) => { const { id } = await post('/admin/courses', d); toast('أُضيف المقرر'); history.replaceState(null, '', '?course=' + id); await render(); };
actions.delLesson = async (el) => { if (await ask('سيُحذف الدرس مع ملاحظات الطلاب وأسئلتهم وتسميعاتهم عليه. لا يمكن التراجع.', 'احذف الدرس')) { await del('/admin/lessons/' + el.dataset.id); toast('حُذف الدرس'); render({ keep: true }); } };

const SAMPLE = 'نص السؤال هنا؟\n- إجابة خاطئة\n* الإجابة الصحيحة\n= شرح يظهر بعد التسليم\n\nسؤال له أكثر من إجابة؟\n* صحيحة\n* صحيحة أيضًا\n- خاطئة';
page('/admin/quizzes', async () => {
  const cs = await api('/courses');
  return shell('/admin/quizzes', 'اختبار جديد', html`<form class="card two" data-form="quiz"><div>${field('النوع', 'kind', { options: [['exam', 'اختبار بمحاولة واحدة'], ['exercise', 'تمرين يُعاد']] })}${field('المقرر', 'course_id', { options: courseOpts(cs) })}${field('العنوان', 'title')}${field('المدة بالدقائق', 'minutes', { type: 'number', value: 20, hint: 'اكتب 0 لو بدون وقت' })}${field('يُفتح يوم', 'opens', { type: 'date', optional: true })}${field('يُغلق يوم', 'closes', { type: 'date', optional: true })}</div>
    <div>${field('الأسئلة', 'questions', { area: true, rows: 16, ph: SAMPLE })}<p>ابدأ الإجابة الصحيحة بعلامة <kbd>*</kbd> والخاطئة بعلامة <kbd>-</kbd> والشرح بعلامة <kbd>=</kbd>، واترك سطرًا فارغًا بين الأسئلة.</p>${error}<button class="btn">أنشئ الاختبار</button></div></form>`);
}, A);
forms.quiz = async (d, f) => { await post('/admin/quizzes', d); f.reset(); toast('أُنشئ الاختبار وظهر للطلاب'); };

const reply = (type, id, old, label = 'الرد', files = null) => html`<form data-form="reply"><input type="hidden" name="type" value="${type}"><input type="hidden" name="id" value="${id}">${field(label, 'text', { area: true, rows: 2, value: old })}${files ? picker(files) : ''}${error}<button class="btn small">${old ? 'حدّث الرد' : 'أرسل الرد'}</button></form>`;
page('/admin/inbox', async (_, q) => {
  const d = await api('/admin/inbox'), tab = q.get('tab') || 'questions', list = d[tab] || [];
  const order = tab === 'questions' ? [...list].sort((a, b) => !!a.answer - !!b.answer) : list;
  return shell('/admin/inbox', 'الرسائل والأسئلة', html`${tabs([['questions', 'أسئلة الدروس'], ['tickets', 'الرسائل والشكاوى'], ['recitations', 'التسميع']], tab)}${order.length ? order.map((x) => html`<article class="q"><header><strong>${x.author}${x.anon ? ' (طلب إخفاء اسمه)' : ''}</strong><small>${x.quiz ? `شكوى على: ${x.quiz}` : x.lesson ? `${x.course}: ${x.lesson}` : x.student_no}، ${fmt.short(x.created)}</small></header>
    ${tab === 'recitations' ? html`<audio controls preload="none" src="/api/recitations/${x.id}/audio"></audio>${reply('recitation', x.id, x.feedback, 'تعليقك على التسميع')}` : html`<p class="pre">${x.text}</p>${attachments(x.files)}${tab === 'questions' ? reply('question', x.id, x.answer, 'الإجابة', x.answer_files) : reply('ticket', x.id, x.reply, 'الرد', x.answer_files)}`}</article>`) : empty('لا شيء هنا', 'كل الرسائل الجديدة ستظهر في هذه الصفحة.')}`);
}, A);
forms.reply = async (d, f) => { const to = `/admin/reply/${d.type}/${d.id}`; await (f.querySelector('[data-picker]') ? sendForm(to, f) : post(to, { text: d.text })); toast('وصل الرد للطالب'); await render({ keep: true }); };

page('/admin/students', async () => {
  const list = await api('/admin/students');
  return shell('/admin/students', 'الطلاب', html`<div class="card scroll"><table><thead><tr><th>الطالب</th><th>الرقم</th><th>البريد</th><th>البلد</th><th>دروس مكتملة</th><th>آخر نشاط</th><th>متوسط الاختبارات</th><th>الشعبة</th></tr></thead><tbody>${list.map((s) => html`<tr><td>${s.first} ${s.last}</td><td><bdi>${s.student_no}</bdi></td><td><bdi>${s.email}</bdi></td><td>${s.country}</td><td>${s.done}</td><td>${s.last_on ? fmt.short(s.last_on) : 'لم يبدأ'}</td><td>${s.avg == null ? '' : s.avg + '%'}</td><td><select data-div="${s.id}" aria-label="شعبة ${s.first}"><option value="men" ${s.division === 'men' ? 'selected' : ''}>الرجال</option><option value="women" ${s.division === 'women' ? 'selected' : ''}>النساء</option></select></td></tr>`)}</tbody></table></div>`);
}, A);
document.addEventListener('change', async (e) => {
  const id = e.target.dataset?.div; if (!id) return;
  try { await put(`/admin/students/${id}/division`, { division: e.target.value }); toast('تغيّرت الشعبة ووصل إشعار للطالب'); } catch (x) { toast(x.message, true); render({ keep: true }); }
});
