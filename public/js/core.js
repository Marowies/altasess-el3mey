/* أدوات مشتركة: قوالب آمنة، طلبات، تنقّل، رسائل */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const part = (v) => (v == null || v === false || v === true ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : String(v).replace(/[&<>"']/g, (c) => ESC[c]));
/** كل قيمة تدخل القالب تُعقَّم تلقائيًا ضد XSS */
export const html = (s, ...v) => new Raw(s.reduce((a, x, i) => a + part(v[i - 1]) + x));

export const isStaff = () => ['admin', 'teacher'].includes(state.user?.role);
export const state = { user: null, unread: 0, registration_open: false, plan: [] };

const VERSION = document.querySelector('meta[name=version]')?.content;
export async function api(path, { method = 'GET', body, raw, type } = {}) {
  let r;
  try {
    r = await fetch('/api' + path, { method, body: raw || (body ? JSON.stringify(body) : undefined), headers: raw ? (type ? { 'Content-Type': type } : {}) : body ? { 'Content-Type': 'application/json' } : {} });
  } catch { throw Object.assign(new Error('تعذّر الاتصال. تأكد من الإنترنت وحاول مرة أخرى.'), { offline: true }); }
  const v = r.headers.get('x-version');
  if (v && v !== VERSION) dispatchEvent(new Event('newversion'));
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && state.user) { state.user = null; go('/login'); }
    throw Object.assign(new Error(d.error || 'حدث خطأ غير متوقع'), { status: r.status });
  }
  return d;
}
export const post = (p, body = {}) => api(p, { method: 'POST', body });
export const put = (p, body = {}) => api(p, { method: 'PUT', body });
export const del = (p) => api(p, { method: 'DELETE' });

/* التواريخ */
const D = (s) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T12:00:00' : s.replace(' ', 'T') + 'Z');
const F = (loc, o) => { const f = new Intl.DateTimeFormat(loc, o); return (s) => f.format(D(s)); };
export const fmt = {
  long: F('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }),
  short: F('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' }),
  hijri: F('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }),
  month: F('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' }),
  clock: (sec) => { const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600); return [...(h ? [h] : []), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':'); },
};
export const shift = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function plural(n, one, two, few, many) {
  if (n === 1) return one; if (n === 2) return two;
  const m = n % 100; return `${n} ${m >= 3 && m <= 10 ? few : many}`;
}
export const lessonsCount = (n) => (n ? plural(n, 'درس واحد', 'درسان', 'دروس', 'درسًا') : 'لا دروس بعد');
export const TERMS = ['', 'الفصل الأول', 'الفصل الثاني', 'الفصل الثالث', 'الفصل الرابع'];

/* رسائل وتأكيد */
export function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3500);
}
export function dialog(content) {
  const d = document.createElement('dialog');
  d.innerHTML = String(content);
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
export const ask = (text, yes = 'تأكيد') => new Promise((ok) => {
  const d = dialog(html`<form method="dialog"><p>${text}</p><div class="row end"><button class="btn ghost" value="no">إلغاء</button><button class="btn" value="yes">${yes}</button></div></form>`);
  d.addEventListener('close', () => ok(d.returnValue === 'yes'));
});

/* التنقل */
const routes = [];
export const page = (path, view, role) => routes.push({ re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), view, role });
let layout, cleanup = null, seq = 0;
export const setLayout = (f) => { layout = f; };
export const onLeave = (f) => { cleanup = f; };

// عند تحديث نفس الصفحة: الفيديو الشغال [data-live] لا يُلمس، و[data-keep] (التسجيل الجاري) يُنقل كما هو
function swap(app, markup, keep) {
  const t = document.createElement('template');
  t.innerHTML = markup;
  let o = app.querySelector('[data-live]'), n = t.content.querySelector('[data-live]');
  if (!keep || !o || o.dataset.live !== n?.dataset.live) { app.replaceChildren(t.content); return false; }
  const kept = [...app.querySelectorAll('[data-keep]')];
  for (; o !== app; o = o.parentNode, n = n.parentNode) {
    const all = [...n.parentNode.childNodes], i = all.indexOf(n);
    for (const x of [...o.parentNode.childNodes]) if (x !== o) x.remove();
    o.before(...all.slice(0, i)); o.after(...all.slice(i + 1));
  }
  for (const k of kept) document.getElementById(k.getAttribute('id'))?.replaceWith(k);
  return true;
}

export async function render({ keep } = {}) {
  const my = ++seq, path = location.pathname.replace(/(.)\/$/, '$1'), y = scrollY;
  const r = routes.find((x) => x.re.test(path));
  if (r?.role && !state.user && state.offline) {
    document.getElementById('app').innerHTML = String(layout(html`<section class="empty"><h1>أنت غير متصل بالإنترنت</h1><p>تعود دروسك وإشعاراتك فور رجوع الاتصال.</p><button class="btn" data-act="reconnect">حاول مرة أخرى</button></section>`, path, {}));
    return;
  }
  if (r?.role && !state.user) { sessionStorage.setItem('back', location.pathname + location.search); return go('/login', true); }
  if ((r?.role === 'admin' && state.user.role !== 'admin') || (r?.role === 'teacher' && !isStaff())) return go('/app', true);
  document.documentElement.classList.add('loading');
  let v;
  try {
    v = r ? await r.view({ ...(r.re.exec(path).groups || {}) }, new URLSearchParams(location.search))
      : { title: 'الصفحة غير موجودة', body: html`<section class="empty"><h1>الصفحة غير موجودة</h1><p>ربما تغيّر الرابط أو حُذفت الصفحة.</p><a class="btn" href="/">الرئيسية</a></section>` };
  } catch (e) {
    v = { title: 'تعذّر فتح الصفحة', body: html`<section class="empty"><h1>تعذّر فتح الصفحة</h1><p>${e.message}</p><button class="btn" data-act="reload">حاول مرة أخرى</button></section>` };
  }
  if (my !== seq) return;
  document.documentElement.classList.remove('loading');
  if (!v) return;
  document.title = `${v.title} - برنامج التأسيس العلمي`;
  const app = document.getElementById('app'), live = swap(app, String(layout(v.body, path, v)), keep);
  app.querySelectorAll('.tabs [aria-current]').forEach((t) => t.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }));
  if (!live) { cleanup?.(); cleanup = null; }
  if (keep) scrollTo(0, y);
  else if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  else { scrollTo(0, 0); document.getElementById('main')?.focus({ preventScroll: true }); }
  v.mount?.(app, live);
}
export async function go(url, replace) {
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
  return render();
}
addEventListener('popstate', () => render());

/* أحداث مفوّضة: data-act للأزرار، data-form للنماذج */
export const actions = { reload: () => render(), reconnect: () => location.reload() };
addEventListener('online', () => { if (state.offline) location.reload(); });
export const forms = {};
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (el) {
    if (el.tagName === 'A') e.preventDefault();
    try { await actions[el.dataset.act]?.(el, e); } catch (x) { toast(x.message, true); }
    return;
  }
  const a = e.target.closest('a[href]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button || a.target || a.origin !== location.origin || a.pathname.startsWith('/api/') || /\.\w+$/.test(a.pathname)) return;
  e.preventDefault();
  if (a.pathname === location.pathname && a.hash) { history.replaceState(null, '', a.href); document.getElementById(a.hash.slice(1))?.scrollIntoView({ behavior: 'smooth' }); } else go(a.pathname + a.search + a.hash);
});
document.addEventListener('submit', async (e) => {
  const f = e.target, h = forms[f.dataset.form];
  if (!h) return;
  e.preventDefault();
  const btn = f.querySelector('button:not([type=button])'), err = f.querySelector('.form-error');
  if (err) err.textContent = '';
  if (btn) btn.disabled = true;
  try { await h(Object.fromEntries(new FormData(f)), f); } catch (x) { if (err) err.textContent = x.message; else toast(x.message, true); } finally { if (btn) btn.disabled = false; }
});
document.addEventListener('change', (e) => {
  const s = e.target.closest('[data-param]');
  if (!s) return;
  const q = new URLSearchParams(location.search);
  if (s.value) q.set(s.dataset.param, s.value); else q.delete(s.dataset.param);
  q.delete('page'); // تصفية جديدة تبدأ من أول صفحة
  history.replaceState(null, '', '?' + q); render({ keep: true });
});

/* عناصر واجهة مشتركة */
const PATHS = {
  play: 'M7 4v16l13-8z', check: 'M4 12.5l5 5L20 6.5', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3', bell: 'M6 16V11a6 6 0 1112 0v5l1.5 2h-15zM10 21h4',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5', star: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2 6.4 20.3l1.2-6.3L3 9.6l6.3-.8z', menu: 'M4 7h16M4 12h16M4 17h16',
  book: 'M12 6c-2.5-1.6-5.500-2-9-2v14c3.500 0 6.500.4 9 2 2.500-1.600 5.500-2 9-2V4c-3.500 0-6.500.4-9 2zM12 6v14', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', ask: 'M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5', exam: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
  moon: 'M20 14A8.5 8.5 0 0110 4a8.5 8.5 0 1010 10z', mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5.5 11.5a6.5 6.5 0 0013 0M12 18v3', next: 'M15 5l-7 7 7 7', prev: 'M9 5l7 7-7 7',
};
export const icon = (n, fill) => html`<svg class="i" viewBox="0 0 24 24" aria-hidden="true" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[n]}"/></svg>`;
export const logo = html`<img class="logo" src="/img/logo.png" width="360" height="309" alt="">`;
export const field = (label, name, o = {}) => html`<label class="field"><span>${label}${o.optional ? html` <small>(اختياري)</small>` : ''}</span>${
  o.options ? html`<select name="${name}" ${o.optional ? '' : 'required'}>${o.blank ? html`<option value="">${o.blank}</option>` : ''}${o.options.map(([v, t]) => html`<option value="${v}" ${String(v) === String(o.value ?? '') ? 'selected' : ''}>${t}</option>`)}</select>`
  : o.area ? html`<textarea name="${name}" rows="${o.rows || 4}" ${o.optional ? '' : 'required'} placeholder="${o.ph || ''}">${o.value || ''}</textarea>`
  : html`<input name="${name}" type="${o.type || 'text'}" value="${o.value ?? ''}" ${o.optional ? '' : 'required'} autocomplete="${o.ac || 'off'}" placeholder="${o.ph || ''}" ${o.ltr ? html`dir="ltr"` : ''} ${o.min != null ? html`minlength="${o.min}"` : ''}>`}${o.hint ? html`<small>${o.hint}</small>` : ''}</label>`;
export const check = (label, name, on) => html`<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span>${label}</span></label>`;

/* المرفقات: اختيار وعرض */
const MAX_FILES = 3, MAX_SIZE = 5e6;
const size = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} ك.ب` : `${(n / 1e6).toFixed(1)} م.ب`);
export const attachments = (files) => (files?.length ? html`<ul class="files">${files.map((f) => html`<li><a href="${f.url}" target="_blank" rel="noopener" ${f.mime === 'application/pdf' ? '' : html`class="thumb"`}>${
  f.mime === 'application/pdf' ? html`<span class="tag">PDF</span> <bdi>${f.name}</bdi> <small>${size(f.size)}</small>` : html`<img src="${f.url}" alt="${f.name}" loading="lazy">`}</a></li>`)}</ul>` : '');
export const picker = (old = []) => html`<div class="picker" data-picker>${old.length ? html`<p>المرفقات الحالية</p>${old.map((f) => html`<label class="check"><input type="checkbox" name="drop" value="${f.id}"><span>احذف <bdi>${f.name}</bdi></span></label>`)}` : ''}
  <label class="btn small ghost">أرفق صورة أو PDF<input type="file" class="sr" accept="image/*,application/pdf" multiple></label> <small>حتى ${MAX_FILES} ملفات، 5 ميجابايت للملف</small>
  <ul class="picked" aria-live="polite"></ul></div>`;
function showPicked(box) {
  box.querySelector('.picked').innerHTML = String(html`${(box.picked || []).map((f, i) => html`<li><bdi>${f.name}</bdi> <small>${size(f.blob.size)}</small> <button type="button" class="link bad" data-act="unpick" data-i="${i}" aria-label="إزالة ${f.name}">إزالة</button></li>`)}`);
}
// الصور تُصغَّر في المتصفح: رفع أسرع، وتُحذف بيانات الموقع والجهاز من الصورة
async function prepare(file) {
  if (file.type.startsWith('image/')) {
    const img = await createImageBitmap(file).catch(() => { throw new Error(`تعذّر فتح الصورة: ${file.name}`); });
    const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); img.close();
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) throw new Error(`تعذّر فتح الصورة: ${file.name}`);
    return { name: file.name.replace(/\.\w+$/, '') + '.jpg', blob };
  }
  if (file.type !== 'application/pdf') throw new Error(`نوع غير مدعوم: ${file.name}. أرفق صورة أو PDF.`);
  if (file.size > MAX_SIZE) throw new Error(`${file.name} أكبر من 5 ميجابايت`);
  return { name: file.name, blob: file };
}
async function pick(box, files) {
  box.picked ||= [];
  for (const f of files) {
    const kept = box.querySelectorAll('[name=drop]:not(:checked)').length;
    if (box.picked.length + kept >= MAX_FILES) { toast(`المرفقات: ${MAX_FILES} ملفات بحد أقصى`, true); break; }
    try { box.picked.push(await prepare(f)); } catch (x) { toast(x.message, true); }
  }
  showPicked(box);
}
document.addEventListener('change', (e) => {
  const box = e.target.type === 'file' && e.target.closest('[data-picker]');
  if (!box) return;
  const files = [...e.target.files];
  e.target.value = ''; // حتى يمكن اختيار نفس الملف مرة أخرى
  box.busy = (box.busy || Promise.resolve()).then(() => pick(box, files));
});
actions.unpick = (el) => { const box = el.closest('[data-picker]'); box.picked.splice(Number(el.dataset.i), 1); showPicked(box); box.querySelector('[type=file]').focus(); };
/** يرسل النموذج بحقوله ومرفقاته */
export async function sendForm(path, f, method = 'POST') {
  const box = f.querySelector('[data-picker]'), raw = new FormData(f);
  await box.busy;
  for (const x of box.picked || []) raw.append('files', x.blob, x.name);
  return api(path, { method, raw });
}
export function clearForm(f) { f.reset(); const box = f.querySelector('[data-picker]'); box.picked = []; showPicked(box); }

export const error = html`<p class="form-error" role="alert"></p>`;
export const bar = (n, t) => html`<div class="bar" role="img" aria-label="${n} من ${t}"><i style="width:${t ? Math.round((n / t) * 100) : 0}%"></i></div>`;
export const tabs = (items, cur, param = 'tab') => html`<nav class="tabs" aria-label="أقسام الصفحة">${items.map(([k, t]) => html`<a href="?${param}=${k}" ${k === cur ? html`aria-current="page"` : ''}>${t}</a>`)}</nav>`;
export const empty = (t, p, a) => html`<div class="empty"><h3>${t}</h3><p>${p}</p>${a || ''}</div>`;
