import { html, state, api, setLayout, render, actions, icon, logo } from './core.js';
import { refresh } from './public.js';
import { sync, canInstall } from './pwa.js';
import './student.js';
import './admin.js';

const PUBLIC = [['/', 'الرئيسية'], ['/study', 'خطة الدراسة'], ['/register', 'التسجيل'], ['/#features', 'المميزات']];
const STUDENT = [['/app', 'اليوم'], ['/app/courses', 'المقررات'], ['/app/schedule', 'الجدول'], ['/app/questions', 'الأسئلة'], ['/app/exams', 'الاختبارات']];
const TABS = [['/app', 'اليوم', 'play'], ['/app/courses', 'المقررات', 'book'], ['/app/schedule', 'الجدول', 'cal'], ['/app/questions', 'الأسئلة', 'ask'], ['/app/exams', 'الاختبارات', 'exam']];
const bell = () => html`${icon('bell')}${state.unread ? html`<b>${state.unread}</b>` : ''}`;
const bellName = () => `الإشعارات${state.unread ? `، ${state.unread} جديدة` : ''}`;
const SOCIAL = [['تليجرام', 'https://t.me/alt2sees'], ['يوتيوب', 'https://www.youtube.com/c/alt2sees'], ['فيسبوك', 'https://www.facebook.com/alt2sees/'], ['إنستجرام', 'https://www.instagram.com/alt2sees/']];

setLayout((body, path, v) => {
  const u = state.user, inApp = u && /^\/(app|admin)/.test(path);
  const nav = inApp ? [...STUDENT, ...(u.role === 'admin' ? [['/admin', 'الإدارة']] : u.role === 'teacher' ? [['/admin', 'التدريس']] : [])] : PUBLIC;
  const on = (h) => (h === '/app' || h === '/' ? path === h : !h.includes('#') && path.startsWith(h));
  return html`<a class="skip" href="#main">تجاوز إلى المحتوى</a>
  <header class="top"><div class="wrap">
    <a class="brand" href="${inApp ? '/app' : '/'}">${logo}<span>برنامج التأسيس العلمي</span></a>
    <nav id="nav" aria-label="القائمة الرئيسية">${nav.map(([h, t]) => html`<a href="${h}" ${on(h) ? html`aria-current="page"` : ''}>${t}</a>`)}${inApp ? html`<a class="only-m" href="/app/profile">حسابي</a><a class="only-m" href="/app/contact">تواصل معنا</a><button class="only-m" data-act="logout">تسجيل الخروج</button>` : u ? html`<a class="only-m" href="/app">صفحتي</a>` : html`<a class="only-m" href="/login">تسجيل الدخول</a>`}<button class="only-m" data-act="install" data-install ${canInstall() ? '' : 'hidden'}>ثبّت التطبيق</button><button class="only-m" data-act="theme">الوضع الليلي</button></nav>
    <div class="tools"><button class="icon-btn" data-act="theme" aria-label="تبديل الوضع الليلي">${icon('moon')}</button>
      ${inApp ? html`<a class="icon-btn" href="/app/search" aria-label="بحث">${icon('search')}</a><a class="icon-btn" href="/app/notifications" data-bell aria-label="${bellName()}">${bell()}</a>
        <details class="menu"><summary>${u.first}</summary><div><a href="/app/profile">حسابي</a><a href="/app/profile?tab=certs">الشهادات</a><a href="/app/contact">تواصل معنا</a><button data-act="logout">تسجيل الخروج</button></div></details>`
      : u ? html`<a class="btn small" href="/app">صفحتي</a>` : html`<a class="signin" href="/login">تسجيل الدخول</a><a class="btn small" href="/register">انضم إلينا</a>`}
      <button class="icon-btn burger" data-act="nav" aria-controls="nav" aria-expanded="false" aria-label="القائمة">${icon('menu')}</button></div>
  </div></header>
  ${inApp && !path.startsWith('/app/attempts/') ? html`<nav class="tabbar" aria-label="التنقل السريع">${TABS.map(([h, t, i]) => html`<a href="${h}" ${on(h) ? html`aria-current="page"` : ''}>${icon(i)}<span>${t}</span></a>`)}</nav>` : ''}
  <main id="main" tabindex="-1" class="${v.wide ? '' : 'wrap page'}">${body}</main>
  <footer class="foot"><div class="wrap"><div class="brand">${logo}<span>برنامج التأسيس العلمي</span></div>
    <nav aria-label="روابط مهمة"><a href="/study">خطة الدراسة</a><a href="/regulations">لائحة الدراسة</a><a href="/donation">ادعم طالب علم</a><a href="/privacy">سياسة الخصوصية</a><a href="/terms">شروط الخدمة</a><button class="link" data-act="install" data-install ${canInstall() ? '' : 'hidden'}>ثبّت التطبيق</button></nav>
    <nav aria-label="تواصل معنا">${SOCIAL.map(([t, h]) => html`<a href="${h}" target="_blank" rel="noopener">${t}</a>`)}</nav></div>
    <p class="wrap demo">نسخة تجريبية محلية للدراسة والتطوير، وليست الموقع الرسمي. الموقع الرسمي: <a href="https://alt2sees.com/" target="_blank" rel="noopener"><bdi>alt2sees.com</bdi></a></p></footer>`;
});
actions.theme = () => { const r = document.documentElement, t = r.dataset.theme === 'dark' ? 'light' : 'dark'; r.dataset.theme = t; localStorage.setItem('theme', t); };
actions.nav = (el) => { const o = document.getElementById('nav').classList.toggle('open'); el.setAttribute('aria-expanded', o); };
document.addEventListener('click', (e) => document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }));

try { const [p] = await Promise.all([api('/public'), refresh()]); Object.assign(state, p); } catch (e) { state.offline = !!e.offline; }
render();
sync();
// تحديث العدّاد فقط، بدون إعادة رسم الصفحة حتى لا يضيع ما يكتبه الطالب
const recount = async () => {
  if (!state.user) return;
  try { await refresh(); } catch { return; }
  document.querySelectorAll('[data-bell]').forEach((b) => { b.innerHTML = String(bell()); b.setAttribute('aria-label', bellName()); });
};
addEventListener('unread', recount);
document.addEventListener('visibilitychange', () => { if (!document.hidden) recount(); });
