/* منطقة الطالب */
import { html, page, forms, actions, api, post, put, del, go, render, state, toast, ask, dialog, fmt, shift, plural, lessonsCount, TERMS, icon, logo, field, check, error, bar, tabs, empty, onLeave, attachments, picker, sendForm, clearForm } from './core.js';
import { COUNTRIES, EDU, DIV, refresh } from './public.js';
import { pushCard, alertsTab, showInstall } from './pwa.js';

const S = 'user';
const lessonRow = (l, today, opts = {}) => {
  const locked = l.date > today && state.user.role !== 'admin';
  const inner = html`<span class="mark ${l.done ? 'on' : ''}">${locked ? icon('lock') : l.done ? icon('check') : icon('play', true)}</span><span class="grow"><strong>${opts.course === false ? '' : html`${l.course}: `}${l.title}</strong><small>${l.teacher ? `${l.teacher}، ` : ''}${locked ? `يُفتح ${fmt.long(l.date)}` : fmt.long(l.date)}</small></span>${l.done ? html`<span class="tag ok">مكتمل</span>` : ''}`;
  return locked ? html`<li class="lrow locked">${inner}</li>` : html`<li><a class="lrow" href="/app/lessons/${l.id}" ${opts.current === l.id ? html`aria-current="true"` : ''}>${inner}</a></li>`;
};

/* ---------- الرئيسية ---------- */
page('/app', async (_, q) => {
  const d = await api('/dashboard' + (q.get('day') ? `?day=${encodeURIComponent(q.get('day'))}` : ''));
  const isToday = d.day === d.today, card = await pushCard();
  return { title: 'مقررات اليوم', body: html`
    <div class="pagehead"><div><h1>السلام عليكم، ${state.user.first}</h1><p>${d.missed_count ? `عندك ${lessonsCount(d.missed_count)} لم تُكمل بعد.` : 'أنت على الجدول، بارك الله فيك.'}</p></div>
      ${d.next ? html`<a class="btn" href="/app/lessons/${d.next.id}">تابع: ${d.next.course}</a>` : ''}</div>
    ${card}<div class="cols"><div>
      <section class="card"><header class="daynav"><a class="icon-btn" href="?day=${shift(d.day, -1)}" aria-label="اليوم السابق">${icon('prev')}</a>
        <div><h2>${isToday ? 'مقررات اليوم' : fmt.long(d.day)}</h2><small>${isToday ? `${fmt.long(d.day)}، ` : ''}${fmt.hijri(d.day)}</small></div>
        <a class="icon-btn" href="?day=${shift(d.day, 1)}" aria-label="اليوم التالي">${icon('next')}</a></header>
        ${d.lessons.length ? html`<ul class="list">${d.lessons.map((l) => lessonRow(l, d.today))}</ul>` : empty('لا دروس في هذا اليوم', d.missed_count ? 'فرصة طيبة لتلحق ما فاتك.' : 'استرح أو راجع ملاحظاتك.')}
        ${isToday ? '' : html`<p class="center"><a href="/app">العودة لليوم</a></p>`}</section>
      ${d.missed.length ? html`<section class="card"><h2>ما فاتك</h2><ul class="list">${d.missed.map((l) => lessonRow(l, d.today))}</ul>${d.missed_count > d.missed.length ? html`<p>و${lessonsCount(d.missed_count - d.missed.length)} أخرى في <a href="/app/courses">المقررات</a>.</p>` : ''}</section>` : ''}
    </div><aside>
      <section class="card"><h2>تقدمك</h2><p class="num">${d.done}<small> من ${d.open} درسًا مفتوحًا</small></p>${bar(d.done, d.open)}<p>${d.streak ? `مواظبة: ${plural(d.streak, 'يوم واحد', 'يومان', 'أيام', 'يومًا')} متتالية` : 'أكمل درسًا اليوم لتبدأ عدّاد المواظبة.'}</p></section>
      ${d.exams.length ? html`<section class="card"><h2>اختبارات قريبة</h2><ul class="list">${d.exams.map((e) => html`<li><a class="lrow" href="/app/exams"><span class="grow"><strong>${e.title}</strong><small>${e.state === 'soon' ? `يُفتح ${fmt.long(e.opens)}` : e.closes ? `متاح حتى ${fmt.long(e.closes)}` : 'متاح الآن'}</small></span></a></li>`)}</ul></section>` : ''}
    </aside></div>` };
}, S);

/* ---------- المقررات ---------- */
page('/app/courses', async (_, q) => {
  const tab = q.get('tab') || 'main', cs = (await api('/courses')).filter((c) => c.kind === tab);
  return { title: 'المقررات', body: html`<h1>المقررات</h1>${tabs([['main', 'المقررات الأساسية'], ['extra', 'المقررات الإضافية']], tab)}
    ${[1, 2, 3, 4].map((t) => { const list = cs.filter((c) => c.term === t); return list.length ? html`<h2>${TERMS[t]}</h2><div class="courses">${list.map((c) => html`<a class="card course" href="/app/courses/${c.id}"><h3>${c.title}</h3><p>${c.lessons ? `${c.done} من ${lessonsCount(c.lessons)}` : 'لم تُضف دروس بعد'}</p>${bar(c.done, c.lessons)}</a>`)}</div>` : ''; })}` };
}, S);

const STATE = { open: 'متاح', running: 'بدأته', soon: 'قريبًا', closed: 'انتهى', done: 'تم' };
const quizRow = (x) => html`<li class="lrow"><span class="grow"><strong>${x.title}</strong><small>${x.course}، ${plural(x.count, 'سؤال واحد', 'سؤالان', 'أسئلة', 'سؤالًا')}${x.minutes ? `، ${plural(x.minutes, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة')}` : ''}${x.state === 'soon' ? `، يُفتح ${fmt.long(x.opens)}` : x.closes && x.state !== 'done' ? `، حتى ${fmt.long(x.closes)}` : ''}</small></span>
  ${x.attempt?.total != null ? html`<span class="tag ok">${x.attempt.score} من ${x.attempt.total}</span>` : html`<span class="tag">${STATE[x.state]}</span>`}
  ${x.state === 'done' ? html`<a class="btn small ghost" href="/app/attempts/${x.attempt.id}">راجع إجاباتك</a>` : ''}
  ${['open', 'running'].includes(x.state) || (x.kind === 'exercise' && x.state === 'done') ? html`<button class="btn small" data-act="startQuiz" data-id="${x.id}" data-kind="${x.kind}" data-min="${x.minutes}" data-state="${x.state}">${x.state === 'running' ? 'أكمل' : x.state === 'done' ? 'أعد التمرين' : 'ابدأ'}</button>` : ''}</li>`;
actions.startQuiz = async (el) => {
  const { id, kind, min, state: st } = el.dataset;
  if (kind === 'exam' && st === 'open' && !(await ask(`لهذا الاختبار محاولة واحدة${+min ? `، ومدته ${plural(+min, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة')} تبدأ الآن` : ''}.`, 'ابدأ الاختبار'))) return;
  go('/app/attempts/' + (await post(`/quizzes/${id}/start`)).attempt);
};

page('/app/courses/:id', async ({ id }, q) => {
  const d = await api('/courses/' + id), tab = q.get('tab') || 'lessons';
  const done = d.lessons.filter((l) => l.done).length;
  return { title: d.course.title, body: html`<nav class="crumb"><a href="/app/courses">المقررات</a></nav><h1>${d.course.title}</h1><p class="lead">${d.course.description}</p>
    ${d.lessons.length ? html`<div class="narrow">${bar(done, d.lessons.length)}<small>أكملت ${done} من ${lessonsCount(d.lessons.length)}</small></div>` : ''}
    ${tabs([['lessons', 'الدروس'], ['files', 'الملفات'], ['exercises', 'التمارين']], tab)}
    <section class="card">${tab === 'files' ? (d.files.length ? html`<ul class="list">${d.files.map((f) => html`<li><a class="lrow" href="${f.url}" target="_blank" rel="noopener"><span class="grow"><strong>${f.title}</strong></span><span class="tag">فتح</span></a></li>`)}</ul>` : empty('لا ملفات بعد', 'ستظهر كتب المادة وملخصاتها هنا فور إضافتها.'))
      : tab === 'exercises' ? (d.exercises.length ? html`<ul class="list">${d.exercises.map(quizRow)}</ul>` : empty('لا تمارين بعد', 'ستظهر تمارين المادة هنا.'))
      : d.lessons.length ? html`<ul class="list">${d.lessons.map((l) => lessonRow(l, d.today, { course: false }))}</ul>` : empty('لم تُضف دروس بعد', 'يُضاف جدول هذا المقرر قبل بداية فصله.')}</section>` };
}, S);

/* ---------- الدرس ---------- */
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const ytId = (u) => /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|live\/|shorts\/))([\w-]{11})/.exec(u || '')?.[1];
let player = null, recorder = null;

function makePlayer(root, lessonId) {
  const key = `pos:${state.user.id}:${lessonId}`, saved = Number(localStorage.getItem(key)) || 0;
  const v = root.querySelector('video'), f = root.querySelector('iframe');
  const rate = () => Number(localStorage.getItem('rate')) || 1;
  if (v) {
    v.addEventListener('loadedmetadata', () => { if (saved > 5 && saved < v.duration - 10) v.currentTime = saved; v.playbackRate = rate(); });
    v.addEventListener('timeupdate', () => localStorage.setItem(key, Math.floor(v.currentTime)));
    v.addEventListener('ended', () => localStorage.removeItem(key));
    return { time: () => Math.floor(v.currentTime), seek: (t) => { v.currentTime = t; v.play().catch(() => {}); }, rate: (r) => { v.playbackRate = r; }, stop() {} };
  }
  if (f) {
    const O = 'https://www.youtube-nocookie.com';
    let t = 0;
    const cmd = (func, ...args) => f.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), O);
    const on = (e) => {
      if (e.origin !== O || e.source !== f.contentWindow) return;
      try { const m = JSON.parse(e.data); if (m.event === 'onReady') cmd('setPlaybackRate', rate()); if (m.info?.currentTime != null) { t = Math.floor(m.info.currentTime); if (t) localStorage.setItem(key, t); } } catch { /* رسالة لا تخصنا */ }
    };
    addEventListener('message', on);
    f.addEventListener('load', () => f.contentWindow.postMessage(JSON.stringify({ event: 'listening' }), O));
    return { time: () => t, seek: (s) => { cmd('seekTo', s, true); cmd('playVideo'); }, rate: (r) => cmd('setPlaybackRate', r), stop: () => removeEventListener('message', on) };
  }
  return null;
}
const videoBox = (url, id) => {
  const y = ytId(url), start = Number(localStorage.getItem(`pos:${state.user.id}:${id}`)) || 0;
  if (y) return html`<iframe src="https://www.youtube-nocookie.com/embed/${y}?enablejsapi=1&rel=0&start=${start}&origin=${encodeURIComponent(location.origin)}" title="فيديو الدرس" allow="fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  if (url) return html`<video src="${url}" controls preload="metadata" playsinline></video>`;
  return empty('لم يُضف فيديو لهذا الدرس بعد', 'يمكنك قراءة الملخص وكتابة ملاحظاتك.');
};

export const questionCard = (x, full) => html`<article class="q"><header><strong>${x.author}</strong><small>${fmt.short(x.created)}${full ? '' : html`، <a href="/app/lessons/${x.lesson_id}">${x.course}: ${x.lesson}</a>`}</small><button class="icon-btn ${x.fav ? 'gold' : ''}" data-act="fav" data-id="${x.id}" aria-pressed="${!!x.fav}" aria-label="حفظ في المفضلة">${icon('star', x.fav)}</button></header>
  <p class="pre">${x.text}</p>${attachments(x.files)}${x.answer ? html`<div class="answer"><strong>الإجابة</strong><p class="pre">${x.answer}</p>${attachments(x.answer_files)}</div>` : html`<p class="wait">في انتظار إجابة المدرس</p>`}
  <footer><button class="link" data-act="copyQ" data-id="${x.id}">انسخ الرابط</button>${x.mine && !x.answer ? html`<button class="link" data-act="editQ" data-id="${x.id}">تعديل</button>` : ''}${x.mine ? html`<button class="link bad" data-act="delQ" data-id="${x.id}">حذف</button>` : ''}</footer></article>`;
actions.fav = async (el) => { const { fav } = await post(`/questions/${el.dataset.id}/fav`); el.classList.toggle('gold', fav); el.setAttribute('aria-pressed', fav); el.innerHTML = String(icon('star', fav)); toast(fav ? 'حُفظ السؤال في المفضلة' : 'أُزيل من المفضلة'); };
actions.copyQ = async (el) => { const u = `${location.origin}/app/questions/${el.dataset.id}`; try { await navigator.clipboard.writeText(u); toast('نُسخ الرابط'); } catch { dialog(html`<form method="dialog"><label class="field"><span>انسخ الرابط</span><input readonly dir="ltr" value="${u}"></label><button class="btn">إغلاق</button></form>`); } };
actions.delQ = async (el) => { if (await ask('سيُحذف السؤال نهائيًا.', 'احذف السؤال')) { await del('/questions/' + el.dataset.id); toast('حُذف السؤال'); if (location.pathname.startsWith('/app/questions/')) go('/app/questions?tab=mine'); else render({ keep: true }); } };
actions.editQ = async (el) => { const x = await api('/questions/' + el.dataset.id); dialog(html`<form data-form="editQ"><input type="hidden" name="id" value="${x.id}">${field('السؤال', 'text', { area: true, value: x.text })}${picker(x.files)}${check('لا تُظهر اسمي لزملائي', 'anon', x.anon)}${error}<div class="row end"><button type="button" class="btn ghost" data-act="closeDialog">إلغاء</button><button class="btn">حفظ</button></div></form>`); };
actions.closeDialog = (el) => el.closest('dialog').close();
forms.editQ = async (d, f) => { await sendForm('/questions/' + d.id, f, 'PUT'); f.closest('dialog').close(); toast('حُفظ التعديل'); render({ keep: true }); };

page('/app/lessons/:id', async ({ id }, q) => {
  const d = await api('/lessons/' + id), l = d.lesson, alt = q.get('t') === '2' && l.teacher2;
  const rate = Number(localStorage.getItem('rate')) || 1;
  return { title: l.title, body: html`<nav class="crumb"><a href="/app/courses/${l.course_id}">${l.course}</a></nav><h1>${l.title}</h1>
  <div class="cols"><div>
    ${l.teacher2 ? tabs([['1', `شرح: ${l.teacher}`], ['2', `شرح: ${l.teacher2}`]], alt ? '2' : '1', 't') : ''}
    <div class="video" data-live="${l.id}:${alt ? 2 : 1}">${videoBox(alt ? l.video2 : l.video, l.id)}</div>
    <div class="row bar-under"><label class="speed">السرعة <select data-speed>${SPEEDS.map((s) => html`<option value="${s}" ${s === rate ? 'selected' : ''}>${s}×</option>`)}</select></label>
      ${l.pdf ? html`<a class="btn small ghost" href="${l.pdf}" target="_blank" rel="noopener">كتاب الدرس PDF</a>` : ''}<span class="grow"></span>
      ${d.prev ? html`<a class="btn small ghost" href="/app/lessons/${d.prev}">السابق</a>` : ''}${d.next ? html`<a class="btn small ghost" href="/app/lessons/${d.next}">التالي</a>` : ''}
      <button class="btn small ${d.done ? 'done' : ''}" data-act="done" data-id="${l.id}" data-done="${d.done ? 1 : ''}" aria-pressed="${d.done}">${d.done ? html`${icon('check')} أكملت الدرس` : 'إتمام الدرس'}</button></div>
    ${l.summary ? html`<section class="card"><h2>ملخص الدرس</h2><p class="pre">${l.summary}</p></section>` : ''}
    ${d.exercises.length ? html`<section class="card"><h2>تمارين الدرس</h2><ul class="list">${d.exercises.map(quizRow)}</ul></section>` : ''}
    ${l.recite ? html`<section class="card"><h2>تسميع المحفوظ</h2><p>سجّل محفوظك وأرسله ليستمع إليه المدرس. تسجيلاتك لك وللإدارة فقط.</p>
      <div id="recbox" data-keep><div class="row"><button class="btn" data-act="record" data-id="${l.id}">${icon('mic')} ابدأ التسجيل</button><span id="rectime" role="timer"></span></div><div id="recout"></div></div>
      ${d.recitations.map((r) => html`<div class="rec"><audio controls preload="none" src="/api/recitations/${r.id}/audio"></audio><small>${fmt.short(r.created)}</small><button class="link bad" data-act="delRec" data-id="${r.id}">حذف</button>${r.feedback ? html`<div class="answer"><strong>تعليق المدرس</strong><p>${r.feedback}</p></div>` : html`<p class="wait">في انتظار تعليق المدرس</p>`}</div>`)}</section>` : ''}
    <section class="card"><h2>أسئلة الدرس</h2><form data-form="askQ" id="askbox" data-keep><input type="hidden" name="id" value="${l.id}">${field('اسأل مدرس المادة', 'text', { area: true, rows: 3 })}${picker()}${check('لا تُظهر اسمي لزملائي', 'anon')}${error}<button class="btn">أرسل السؤال</button></form>
      ${d.questions.length ? d.questions.map((x) => questionCard(x, true)) : html`<p class="wait">لا أسئلة على هذا الدرس بعد. كن أول من يسأل.</p>`}</section>
  </div><aside>
    <section class="card"><h2>ملاحظاتي</h2><form data-form="note"><input type="hidden" name="id" value="${l.id}">${field('ملاحظة جديدة', 'text', { area: true, rows: 3 })}${check('اربطها بوقت الفيديو الحالي', 'stamp', true)}${error}<button class="btn small">احفظ الملاحظة</button></form>
      ${d.notes.length ? html`<ul class="notes">${d.notes.map((n) => html`<li>${n.at_sec != null ? html`<button class="time" data-act="seek" data-t="${n.at_sec}">${fmt.clock(n.at_sec)}</button>` : ''}<p class="pre">${n.text}</p><button class="link bad" data-act="delNote" data-id="${n.id}">حذف</button></li>`)}</ul>` : ''}</section>
    <section class="card"><h2>دروس المقرر</h2><ul class="list tight">${d.siblings.map((x) => lessonRow(x, d.today, { course: false, current: l.id }))}</ul></section>
  </aside></div>`,
  mount(root, live) {
    root.querySelector('[data-speed]').onchange = (e) => { localStorage.setItem('rate', e.target.value); player?.rate(Number(e.target.value)); };
    if (live) return; // نفس الفيديو ما زال يعمل
    player = makePlayer(root, l.id);
    onLeave(() => { player?.stop(); player = null; if (recorder) { recorder.discard = true; recorder.stop(); } });
  } };
}, S);
actions.done = async (el) => { const on = !el.dataset.done; await post(`/lessons/${el.dataset.id}/done`, { done: on }); if (on) toast('أحسنت، سُجّل إتمام الدرس'); await render({ keep: true }); };
actions.seek = (el) => player?.seek(Number(el.dataset.t));
actions.delNote = async (el) => { await del('/notes/' + el.dataset.id); el.closest('li').remove(); toast('حُذفت الملاحظة'); };
forms.note = async (d) => { await post(`/lessons/${d.id}/notes`, { text: d.text, at_sec: d.stamp && player ? player.time() : null }); toast('حُفظت الملاحظة'); await render({ keep: true }); };
forms.askQ = async (d, f) => { await sendForm(`/lessons/${d.id}/questions`, f); clearForm(f); toast('وصل سؤالك، وسيصلك إشعار عند الإجابة'); await render({ keep: true }); };

actions.record = async (el) => {
  if (recorder) return recorder.stop();
  if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('متصفحك لا يدعم التسجيل الصوتي');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { throw new Error('اسمح للمتصفح باستخدام الميكروفون ثم حاول مرة أخرى'); }
  if (!el.isConnected) return stream.getTracks().forEach((t) => t.stop());
  const chunks = [], r = (recorder = new MediaRecorder(stream)), t0 = Date.now(), time = document.getElementById('rectime'), out = document.getElementById('recout');
  out.replaceChildren();
  const tick = setInterval(() => { const s = (Date.now() - t0) / 1000; time.textContent = fmt.clock(s); if (s >= 600) r.stop(); }, 500);
  r.ondataavailable = (e) => chunks.push(e.data);
  r.onstop = () => {
    clearInterval(tick); stream.getTracks().forEach((t) => t.stop()); recorder = null;
    if (r.discard) return;
    el.innerHTML = String(html`${icon('mic')} سجّل من جديد`); el.classList.remove('rec-on');
    const blob = new Blob(chunks, { type: r.mimeType.split(';')[0] });
    out.innerHTML = String(html`<div class="rec"><audio controls src="${URL.createObjectURL(blob)}"></audio><button class="btn small">أرسل للمدرس</button></div>`);
    out.querySelector('button').onclick = async (e) => { e.target.disabled = true; try { await api(`/lessons/${el.dataset.id}/recitations`, { method: 'POST', raw: blob, type: blob.type }); toast('وصل تسميعك للمدرس'); out.replaceChildren(); time.textContent = ''; render({ keep: true }); } catch (x) { toast(x.message, true); e.target.disabled = false; } };
  };
  r.start(); el.textContent = 'إيقاف التسجيل'; el.classList.add('rec-on');
};
actions.delRec = async (el) => { if (await ask('سيُحذف التسجيل نهائيًا.', 'احذف التسجيل')) { await del('/recitations/' + el.dataset.id); render({ keep: true }); } };

/* ---------- الأسئلة ---------- */
page('/app/questions', async (_, q) => {
  const tab = q.get('tab') || 'all', p = new URLSearchParams({ tab });
  for (const k of ['course', 'state', 'q']) if (q.get(k)) p.set(k, q.get(k));
  const [list, cs] = await Promise.all([api('/questions?' + p), api('/courses')]);
  return { title: 'الأسئلة', body: html`<h1>الأسئلة</h1>${tabs([['all', 'أرشيف الأسئلة'], ['fav', 'الأسئلة المفضلة'], ['mine', 'أسئلتي']], tab)}
    <form class="filters" data-form="filterQ"><label class="field"><span>ابحث</span><input name="q" type="search" value="${q.get('q') || ''}"></label>
      <label class="field"><span>المقرر</span><select data-param="course"><option value="">كل المقررات</option>${cs.map((c) => html`<option value="${c.id}" ${String(c.id) === q.get('course') ? 'selected' : ''}>${c.title}</option>`)}</select></label>
      <label class="field"><span>الحالة</span><select data-param="state">${[['', 'كل الأسئلة'], ['answered', 'مجابة'], ['waiting', 'غير مجابة']].map(([v, t]) => html`<option value="${v}" ${v === (q.get('state') || '') ? 'selected' : ''}>${t}</option>`)}</select></label><button class="btn">بحث</button></form>
    ${list.length ? list.map((x) => questionCard(x)) : empty('لا توجد أسئلة هنا', tab === 'mine' ? 'اكتب سؤالك من صفحة الدرس نفسه.' : 'جرّب تغيير البحث أو المقرر.')}` };
}, S);
forms.filterQ = async (d) => { const p = new URLSearchParams(location.search); if (d.q) p.set('q', d.q); else p.delete('q'); history.replaceState(null, '', '?' + p); await render({ keep: true }); };
page('/app/questions/:id', async ({ id }) => ({ title: 'سؤال', body: html`<nav class="crumb"><a href="/app/questions">الأسئلة</a></nav><h1>سؤال رقم ${id}</h1>${questionCard(await api('/questions/' + id))}` }), S);

/* ---------- الاختبارات ---------- */
page('/app/exams', async (_, q) => {
  const tab = q.get('tab') || 'exams', d = await api('/exams');
  const tickets = tab === 'complaints' ? await api('/tickets?kind=exam') : [];
  const body = {
    exams: () => (d.exams.length ? html`<section class="card"><ul class="list">${d.exams.map(quizRow)}</ul></section>` : empty('لا اختبارات بعد', 'ستظهر هنا مواعيد الاختبارات.')),
    exercises: () => (d.exercises.length ? html`<section class="card"><ul class="list">${d.exercises.map(quizRow)}</ul></section>` : empty('لا تمارين بعد', 'تجد تمارين كل درس في صفحته.')),
    achievement: () => html`<div class="scroll card"><table><thead><tr><th>المقرر</th><th>الفصل</th><th>عدد الدروس</th><th>المكتمل</th><th>النسبة</th></tr></thead><tbody>${d.achievement.map((a) => html`<tr><td>${a.title}</td><td>${a.term}</td><td>${a.lessons}</td><td>${a.done}</td><td>${Math.round((a.done / a.lessons) * 100)}%</td></tr>`)}</tbody></table></div>`,
    degrees: () => d.degrees.filter((t) => t.exams.length).map((t) => html`<section class="card scroll"><h2>${TERMS[t.term]}</h2><table><thead><tr><th>الاختبار</th><th>الدرجة</th><th>النسبة</th><th>التقدير</th></tr></thead><tbody>${t.exams.map((e) => html`<tr><td>${e.title}</td><td>${e.percent == null ? 'لم يُؤدَّ' : `${e.score} من ${e.total}`}</td><td>${e.percent == null ? '' : e.percent + '%'}</td><td>${e.grade || ''}</td></tr>`)}</tbody>${t.grade ? html`<tfoot><tr><th>المجموع</th><td>${t.score} من ${t.total}</td><td>${t.percent}%</td><td>${t.grade}</td></tr></tfoot>` : ''}</table></section>`),
    complaints: () => html`<form class="card" data-form="ticket"><input type="hidden" name="kind" value="exam"><h2>أضف شكوى على اختبار</h2>${field('الاختبار', 'quiz_id', { options: d.exams.map((e) => [e.id, e.title]), blank: 'اختر الاختبار' })}${field('تفاصيل الشكوى', 'text', { area: true })}${picker()}${error}<button class="btn">أرسل الشكوى</button></form>${ticketList(tickets)}`,
  }[tab];
  return { title: 'الاختبارات', body: html`<h1>الاختبارات والدرجات</h1>${tabs([['exams', 'الاختبارات'], ['exercises', 'سجل التمارين'], ['achievement', 'سجل الإنجاز'], ['degrees', 'سجل الدرجات'], ['complaints', 'شكاوى الاختبارات']], tab)}${body ? body() : ''}` };
}, S);
const ticketList = (ts) => ts.map((t) => html`<article class="q"><header><strong>${t.quiz || 'رسالتك'}</strong><small>${fmt.short(t.created)}</small></header><p class="pre">${t.text}</p>${attachments(t.files)}${t.reply ? html`<div class="answer"><strong>رد الإدارة</strong><p class="pre">${t.reply}</p>${attachments(t.answer_files)}</div>` : html`<p class="wait">في انتظار الرد</p>`}</article>`);
forms.ticket = async (_, f) => { await sendForm('/tickets', f); toast('وصلت رسالتك للإدارة'); await render({ keep: true }); };

page('/app/attempts/:id', async ({ id }) => {
  const d = await api('/attempts/' + id), exam = d.quiz.kind === 'exam';
  const head = html`<nav class="crumb"><a href="${exam ? '/app/exams' : `/app/courses/${d.quiz.course_id}?tab=exercises`}">${exam ? 'الاختبارات' : d.quiz.course}</a></nav><h1>${d.quiz.title}</h1>`;
  const opts = (q) => html`<div class="opts">${q.options.map((o, i) => { const on = d.answers[q.id]?.includes(i); const c = d.done ? (q.correct.includes(i) ? 'right' : on ? 'wrong' : '') : '';
    return html`<label class="opt ${c}"><input type="${q.type === 'multi' ? 'checkbox' : 'radio'}" name="q${q.id}" value="${i}" ${on ? 'checked' : ''} ${d.done ? 'disabled' : ''}><span>${o}</span>${c ? html`<small>${c === 'right' ? (on ? 'إجابتك، صحيحة' : 'الإجابة الصحيحة') : 'إجابتك'}</small>` : ''}</label>`; })}</div>`;
  if (d.done) return { title: 'النتيجة', body: html`${head}<section class="card result"><p class="num">${d.score}<small> من ${d.total}</small></p><p>${d.percent}%، التقدير: ${d.grade}</p><div class="row">${exam ? html`<a class="btn ghost" href="/app/exams?tab=complaints">عندك ملاحظة على التصحيح؟</a>` : html`<button class="btn" data-act="startQuiz" data-id="${d.quiz.id}" data-kind="exercise">أعد التمرين</button>`}</div></section>
    ${d.questions.map((q, n) => html`<fieldset class="card quiz"><legend>${n + 1}. ${q.text}</legend>${d.answers[q.id] ? '' : html`<p class="wait">لم تُجب عن هذا السؤال</p>`}${opts(q)}${q.explain ? html`<div class="answer"><p>${q.explain}</p></div>` : ''}</fieldset>`)}` };

  return { title: d.quiz.title, body: html`${head}<div class="exambar"><span data-count></span>${d.remaining != null ? html`<strong class="timer" role="timer" data-timer></strong>` : ''}<small data-saved aria-live="polite"></small></div>
    ${d.questions.map((q, n) => html`<fieldset class="card quiz" id="q${q.id}"><legend>${n + 1}. ${q.text}</legend>${q.type === 'multi' ? html`<small>اختر كل الإجابات الصحيحة</small>` : ''}${opts(q)}</fieldset>`)}<button class="btn big" data-submit>تسليم الإجابات</button>`,
  mount(root) {
    const answers = { ...d.answers }, $ = (s) => root.querySelector(s), end = d.remaining != null ? Date.now() + d.remaining : null;
    let dirty = false, busy = false, over = false, saveT;
    const count = () => { $('[data-count]').textContent = `أجبت عن ${Object.keys(answers).length} من ${d.questions.length}`; };
    const say = (t, bad) => { const s = $('[data-saved]'); s.textContent = t; s.classList.toggle('bad', !!bad); };
    async function save() {
      if (!dirty || busy || over) return;
      busy = true; dirty = false; say('جارٍ الحفظ');
      try { await put('/attempts/' + id, { answers }); say('حُفظت إجاباتك'); } catch (e) {
        if (e.status === 409) { over = true; toast('انتهى وقت الاختبار وسُلّمت إجاباتك المحفوظة'); render(); } else { dirty = true; say('لم تُحفظ بعد، سنعيد المحاولة', true); }
      } finally { busy = false; }
    }
    async function submit() {
      over = true;
      try { await put('/attempts/' + id, { answers, submit: true }); } catch (e) { if (e.status !== 409) { over = false; dirty = true; throw e; } }
      render();
    }
    root.querySelector('main').addEventListener('change', (e) => {
      const m = /^q(\d+)$/.exec(e.target.name); if (!m) return;
      const v = [...root.querySelectorAll(`[name=q${m[1]}]:checked`)].map((x) => Number(x.value));
      if (v.length) answers[m[1]] = v; else delete answers[m[1]];
      dirty = true; count(); clearTimeout(saveT); saveT = setTimeout(save, 400);
    });
    $('[data-submit]').onclick = async () => {
      const left = d.questions.filter((q) => !answers[q.id]);
      if (!(await ask(left.length ? `لم تُجب عن ${plural(left.length, 'سؤال واحد', 'سؤالين', 'أسئلة', 'سؤالًا')}. هل تريد التسليم؟` : 'لا يمكن تعديل الإجابات بعد التسليم.', 'سلّم الآن'))) { if (left.length) document.getElementById('q' + left[0].id)?.scrollIntoView({ behavior: 'smooth' }); return; }
      submit().catch((e) => toast(e.message, true));
    };
    let lastTry = 0;
    const tick = setInterval(() => {
      if (end) { const s = (end - Date.now()) / 1000, t = $('[data-timer]'); t.textContent = `الوقت المتبقي ${fmt.clock(s)}`; t.classList.toggle('bad', s < 60); if (s <= 0 && !over) submit().catch(() => {}); }
      if (dirty && Date.now() - lastTry > 5000) { lastTry = Date.now(); save(); }
    }, 1000);
    count();
    onLeave(() => { clearInterval(tick); clearTimeout(saveT); if (dirty && !over) put('/attempts/' + id, { answers }).catch(() => {}); });
  } };
}, S);

/* ---------- الجدول ---------- */
page('/app/schedule', async (_, q) => {
  const d = await api('/schedule' + (q.get('month') ? `?month=${encodeURIComponent(q.get('month'))}` : ''));
  const first = d.month + '-01', pad = (new Date(first + 'T12:00').getDay() + 1) % 7, [y, m] = d.month.split('-').map(Number), n = new Date(y, m, 0).getDate();
  const days = Array.from({ length: n }, (_, i) => `${d.month}-${String(i + 1).padStart(2, '0')}`);
  return { title: 'الجدول', body: html`<h1>الجدول الدراسي</h1><header class="daynav"><a class="icon-btn" href="?month=${shift(first, -1).slice(0, 7)}" aria-label="الشهر السابق">${icon('prev')}</a><h2>${fmt.month(first)}</h2><a class="icon-btn" href="?month=${shift(days[n - 1], 1).slice(0, 7)}" aria-label="الشهر التالي">${icon('next')}</a></header>
    <div class="cal" role="list"><div class="dow">${['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'].map((x) => html`<span>${x}</span>`)}</div>
    ${Array.from({ length: pad }, () => html`<div class="day off"></div>`)}${days.map((x, i) => { const ls = d.lessons.filter((l) => l.date === x), es = d.exams.filter((e) => e.opens === x);
      return html`<div role="listitem" class="day ${x === d.today ? 'today' : ''} ${ls.length || es.length ? 'has' : ''}"><span class="dn">${i + 1}<small>${fmt.long(x)}</small></span>${ls.map((l) => (x > d.today ? html`<span class="ev later">${l.course}</span>` : html`<a class="ev ${l.done ? 'ok' : ''}" href="/app/lessons/${l.id}">${l.course}</a>`))}${es.map((e) => html`<a class="ev exam" href="/app/exams">${e.title}</a>`)}</div>`; })}</div>` };
}, S);

/* ---------- الحساب ---------- */
page('/app/profile', async (_, q) => {
  const tab = q.get('tab') || 'info', u = state.user;
  const certs = tab === 'certs' ? await api('/certificates') : [], ch = tab === 'channels' ? await api('/channels') : {}, alerts = tab === 'alerts' ? await alertsTab() : '';
  const body = {
    info: () => html`<form class="card grid2" data-form="profile">${field('الاسم الأول', 'first', { value: u.first })}${field('الاسم الأخير', 'last', { value: u.last })}<div class="field"><span>البريد الإلكتروني</span><output dir="ltr">${u.email}</output></div>${field('رقم الهاتف', 'phone', { value: u.phone, optional: true, ltr: true, type: 'tel' })}${field('بلد الإقامة', 'country', { options: COUNTRIES, value: u.country, optional: true, blank: 'اختر' })}${field('الجنسية', 'nationality', { options: COUNTRIES, value: u.nationality, optional: true, blank: 'اختر' })}${field('المستوى التعليمي', 'education', { options: EDU, value: u.education, optional: true, blank: 'اختر' })}${field('معرف التليجرام', 'telegram', { value: u.telegram, optional: true, ltr: true })}<div class="full">${error}<button class="btn">حفظ البيانات</button></div></form>`,
    alerts: () => alerts,
    certs: () => (certs.length ? certs.map((c) => html`<section class="cert">${logo}<p>برنامج التأسيس العلمي</p><h2>شهادة تقدير</h2><p>نشهد أن الطالب</p><p class="name">${u.first} ${u.last}</p><p>اجتاز اختبارات ${TERMS[c.term]} بنسبة ${c.percent}% وتقدير ${c.grade}</p><small>الرقم الأكاديمي ${u.student_no}. نسخة تجريبية غير معتمدة.</small></section><button class="btn noprint" data-act="print">اطبع أو احفظ PDF</button>`) : empty('لا شهادات بعد', 'تظهر شهادة الفصل بعد اجتياز كل اختباراته بنسبة 50% فأكثر.')),
    channels: () => html`<section class="card"><ul class="list">${[['القناة الإدارية', 'الإعلانات والمواعيد', ch.admin], ['المجموعة التفاعلية', 'نقاش الطلاب ومتابعتهم', ch.group]].filter((x) => x[2]).map(([t, s, l]) => html`<li><a class="lrow" href="${l}" target="_blank" rel="noopener"><span class="grow"><strong>${t}</strong><small>${s}</small></span><span class="tag">انضم</span></a></li>`)}</ul></section>`,
    division: () => html`<form class="card narrow" data-form="division"><p>شعبتك الحالية: <strong>${DIV.find((x) => x[0] === u.division)?.[1]}</strong>. يصل طلب التغيير للإدارة لمراجعته.</p>${field('الشعبة المطلوبة', 'division', { options: DIV.filter((x) => x[0] !== u.division) })}${field('السبب', 'reason')}${error}<button class="btn">أرسل الطلب</button></form>`,
    password: () => html`<form class="card narrow" data-form="password">${field('كلمة المرور الحالية', 'current', { type: 'password', ac: 'current-password', ltr: true })}${field('كلمة المرور الجديدة', 'password', { type: 'password', ac: 'new-password', ltr: true, min: 8, hint: '8 أحرف على الأقل. سيُسجَّل خروجك من الأجهزة الأخرى.' })}${error}<button class="btn">غيّر كلمة المرور</button></form>`,
  }[tab];
  return { title: 'حسابي', body: html`<h1>${u.first} ${u.last}</h1>${u.student_no ? html`<p>الرقم الأكاديمي: <bdi>${u.student_no}</bdi></p>` : ''}${tabs([['info', 'بياناتي'], ['alerts', 'الإشعارات'], ['certs', 'الشهادات'], ['channels', 'القنوات'], ['division', 'تغيير الشعبة'], ['password', 'كلمة المرور']], tab)}${body ? body() : ''}`, mount: showInstall };
}, S);
actions.print = () => print();
forms.profile = async (d) => { state.user = (await put('/me', d)).user; toast('حُفظت بياناتك'); await render({ keep: true }); };
forms.password = async (d, f) => { await put('/me/password', d); f.reset(); toast('تغيّرت كلمة المرور'); };
forms.division = async (d, f) => { await post('/me/division', d); f.innerHTML = '<p>وصل طلبك للإدارة. تابع الرد من صفحة "تواصل معنا".</p>'; };

page('/app/contact', async () => ({ title: 'تواصل معنا', body: html`<h1>تواصل معنا</h1><p class="lead">هذه الرسائل للأمور الإدارية. الأسئلة العلمية مكانها أسفل كل درس.</p><form class="card" data-form="ticket"><input type="hidden" name="kind" value="general">${field('رسالتك', 'text', { area: true })}${picker()}${error}<button class="btn">أرسل الرسالة</button></form>${ticketList(await api('/tickets?kind=general'))}` }), S);

page('/app/notifications', async () => {
  const list = await api('/notifications');
  if (list.some((n) => !n.read)) { await post('/notifications/read'); await refresh(); }
  return { title: 'الإشعارات', body: html`<div class="pagehead"><h1>الإشعارات</h1><a href="/app/profile?tab=alerts">إعدادات الإشعارات</a></div>${list.length ? html`<section class="card"><ul class="list">${list.map((n) => html`<li><a class="lrow ${n.read ? '' : 'new'}" href="${n.link || '/app/notifications'}"><span class="grow"><strong>${n.title}</strong><small>${n.body}</small></span><small>${fmt.short(n.created)}</small></a></li>`)}</ul></section>` : empty('لا إشعارات', 'ستصلك هنا ردود المدرسين والإعلانات.')}` };
}, S);

page('/app/search', async (_, q) => {
  const t = (q.get('q') || '').trim(), d = t.length >= 2 ? await api('/search?q=' + encodeURIComponent(t)) : null, none = d && !d.courses.length && !d.lessons.length && !d.questions.length;
  return { title: 'البحث', body: html`<h1>البحث</h1><form class="filters" data-form="search"><label class="field"><span>ابحث في المقررات والدروس والأسئلة</span><input type="search" name="q" value="${t}" minlength="2" required></label><button class="btn">بحث</button></form>
    ${none ? empty(`لا نتائج عن "${t}"`, 'جرّب كلمة أقصر أو مرادفًا.') : ''}
    ${d?.courses.length ? html`<h2>المقررات</h2><section class="card"><ul class="list">${d.courses.map((c) => html`<li><a class="lrow" href="/app/courses/${c.id}"><strong class="grow">${c.title}</strong><small>${TERMS[c.term]}</small></a></li>`)}</ul></section>` : ''}
    ${d?.lessons.length ? html`<h2>الدروس</h2><section class="card"><ul class="list">${d.lessons.map((l) => lessonRow(l, '9999'))}</ul></section>` : ''}
    ${d?.questions.length ? html`<h2>الأسئلة</h2>${d.questions.map((x) => questionCard(x))}` : ''}` };
}, S);
forms.search = async (d) => go('/app/search?q=' + encodeURIComponent(d.q));
