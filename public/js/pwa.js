/* التثبيت والإشعارات من جهة المتصفح */
import { isStaff, html, api, post, put, actions, forms, state, go, render, toast, dialog, field, check, error, icon } from './core.js';

const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const later = 'push-later';
let prompt = null;

const ready = 'serviceWorker' in navigator ? navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);
const current = async () => (supported ? (await ready)?.pushManager.getSubscription() : null);

/** on | off | denied | install (آيفون قبل التثبيت) | none */
async function status() {
  if (ios && !installed()) return 'install';
  if (!supported || !(await ready)) return 'none';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function subscribe() {
  const { key } = await api('/push'), pm = (await ready).pushManager;
  let sub = await pm.getSubscription();
  // مفتاح السيرفر تغيّر: الاشتراك القديم لم يعد يعمل
  if (sub && String(new Uint8Array(sub.options.applicationServerKey)) !== String(bytes(key))) { await sub.unsubscribe(); sub = null; }
  // بعض المتصفحات تعلّق بلا رد لو خدمة الإشعارات محجوبة على الشبكة
  sub ||= await Promise.race([pm.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 60_000))]);
  await post('/push/subscribe', { subscription: sub.toJSON(), tz: tz() });
}
/** عند كل فتح: نتأكد أن السيرفر يعرف هذا الجهاز */
export async function sync() {
  if (state.user && (await status()) === 'on') await subscribe().catch(() => {});
}
export async function forget() {
  await (await current())?.unsubscribe().catch(() => {});
  navigator.clearAppBadge?.().catch(() => {});
}

actions.pushOn = async (el) => {
  el.disabled = true; el.textContent = 'جارٍ التفعيل…';
  try {
    const p = await Notification.requestPermission();
    if (p !== 'granted') { toast(p === 'denied' ? 'الإشعارات محظورة لهذا الموقع. افتح إعدادات الإشعارات لتعرف كيف تسمح بها.' : 'لم تُفعَّل الإشعارات', true); return; }
    try { await subscribe(); } catch (x) { throw x.status || x.offline ? x : new Error('تعذّر تفعيل الإشعارات من المتصفح. تأكد من الإنترنت، ولا تستخدم التصفح الخفي.'); }
    localStorage.removeItem(later);
    toast('ستصلك الإشعارات على هذا الجهاز');
  } finally { el.disabled = false; await render({ keep: true }); }
};
actions.pushOff = async () => { await post('/push/unsubscribe'); await (await current())?.unsubscribe(); toast('توقفت الإشعارات على هذا الجهاز'); await render({ keep: true }); };
actions.pushTest = async () => { await post('/push/test'); toast('أُرسل إشعار تجريبي، ويصل خلال ثوانٍ'); };
actions.pushLater = (el) => { localStorage.setItem(later, Date.now()); el.closest('.pushcard').remove(); };
forms.alerts = async (d) => { await put('/push/prefs', { ...d, tz: tz() }); toast('حُفظت إعدادات الإشعارات'); };

/* التثبيت */
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; showInstall(); });
addEventListener('appinstalled', () => { prompt = null; showInstall(); toast('ثُبّت التطبيق على جهازك'); });
export const canInstall = () => !installed() && (!!prompt || ios);
export const showInstall = () => document.querySelectorAll('[data-install]').forEach((b) => { b.hidden = !canInstall(); });
actions.install = async () => { if (!prompt) { if (ios) actions.iosHelp(); return; } const p = prompt; prompt = null; await p.prompt(); showInstall(); };
const iosSteps = html`<ol class="iossteps"><li>اضغط زر المشاركة <svg class="i" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1"/></svg> في Safari. لو فتحت الرابط من تليجرام أو فيسبوك، افتحه في Safari أولًا.</li><li>اختر "إضافة إلى الشاشة الرئيسية".</li><li>افتح التطبيق من الأيقونة الجديدة، ثم فعّل الإشعارات منه.</li></ol>`;
actions.iosHelp = () => dialog(html`<form method="dialog"><h2>ثبّت التطبيق على الآيفون</h2><p>آبل تسمح بالإشعارات للتطبيق المثبّت فقط (iOS 16.4 أو أحدث).</p>${iosSteps}<button class="btn">فهمت</button></form>`);

export async function pushCard() {
  const s = await status();
  if (!['off', 'install'].includes(s) || Date.now() - Number(localStorage.getItem(later)) < 14 * 864e5) return '';
  return html`<section class="card pushcard">${icon('bell')}<div class="grow">${isStaff() ? html`<h2>اعرف فور وصول سؤال</h2><p>${state.user.role === 'admin' ? 'تنبيه برسائل الطلاب، وبالأسئلة والتسميعات في المقررات التي ليس لها مدرس.' : 'تنبيه بأسئلة الطلاب وتسميعاتهم في مقرراتك.'}</p>` : html`<h2>لا يفوتك درس</h2><p>تذكير بدرس اليوم ومواعيد الاختبارات، وتنبيه حين يرد عليك المدرس.</p>`}</div><div class="row">${s === 'off' ? html`<button class="btn" data-act="pushOn">فعّل الإشعارات</button>` : html`<button class="btn" data-act="iosHelp">ثبّت التطبيق</button>`}<button class="link" data-act="pushLater">ليس الآن</button></div></section>`;
}
const hourName = (h) => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', hour12: true }).format(new Date(2026, 0, 1, h));
export async function alertsTab() {
  const [s, d] = await Promise.all([status(), api('/push')]), p = d.prefs, others = d.devices - (s === 'on' ? 1 : 0), admin = isStaff();
  const device = {
    on: html`<p><span class="tag ok">مفعّلة على هذا الجهاز</span></p><div class="row"><button class="btn ghost" data-act="pushTest">جرّب إشعارًا</button><button class="link bad" data-act="pushOff">أوقفها على هذا الجهاز</button></div>`,
    off: html`<p>الإشعارات متوقفة على هذا الجهاز.</p><button class="btn" data-act="pushOn">فعّل الإشعارات</button>`,
    denied: html`<p>المتصفح يحظر إشعارات الموقع. اضغط على الأيقونة بجانب العنوان، ثم الأذونات أو إعدادات الموقع، واسمح بالإشعارات، وأعد فتح الصفحة. لو التطبيق مثبّت فالإذن من إعدادات الجهاز.</p>`,
    install: html`<p>على الآيفون والآيباد ثبّت التطبيق أولًا (iOS 16.4 أو أحدث):</p>${iosSteps}`,
    none: html`<p>هذا المتصفح لا يدعم الإشعارات. لو فتحت الرابط من داخل تليجرام أو فيسبوك، افتحه في متصفح الجهاز. أو جرّب أحدث إصدار من Chrome أو Edge أو Firefox أو Safari.</p>`,
  }[s];
  return html`<div class="two"><section class="card"><h2>هذا الجهاز</h2>${device}${others > 0 ? html`<p><small>مفعّلة أيضًا على أجهزة أخرى: ${others}</small></p>` : ''}<p class="installrow"><button class="btn ghost" data-act="install" data-install hidden>ثبّت التطبيق على الجهاز</button></p></section>
    <form class="card" data-form="alerts"><h2>ما الذي يصلك؟</h2>${admin ? html`${['daily', 'exams'].map((k) => (p[k] ? html`<input type="hidden" name="${k}" value="on">` : ''))}<input type="hidden" name="hour" value="${p.hour}">` : html`${check('تذكير بدرس اليوم إن لم أكمله', 'daily', p.daily)}${check('مواعيد الاختبارات', 'exams', p.exams)}`}${check(admin ? 'ما ينتظر ردي من الطلاب' : 'ردود المدرسين والإدارة', 'replies', p.replies)}${check('إعلانات البرنامج', 'news', p.news)}
      ${admin ? '' : field('ساعة التذكير اليومي', 'hour', { options: Array.from({ length: 19 }, (_, i) => [i + 5, hourName(i + 5)]), value: p.hour, hint: 'بتوقيت جهازك. الردود والإعلانات تصل فور صدورها.' })}${error}<button class="btn">احفظ</button></form></div>`;
}

/* شريط ثابت: انقطاع الإنترنت، ونسخة أحدث من التطبيق */
function notice(id, content) {
  document.getElementById(id)?.remove();
  if (!content) return;
  const t = document.createElement('div');
  t.id = id; t.className = 'toast notice'; t.innerHTML = String(content);
  document.getElementById('toasts').prepend(t);
}
addEventListener('offline', () => notice('net', html`لا يوجد اتصال بالإنترنت`));
addEventListener('online', () => { notice('net'); dispatchEvent(new Event('unread')); });
// لا نقاطع اختبارًا جاريًا، ولا نعيد التحميل من أنفسنا حتى لا يضيع ما يكتبه الطالب
addEventListener('newversion', () => { if (!document.getElementById('fresh') && !location.pathname.startsWith('/app/attempts/')) notice('fresh', html`نسخة أحدث من التطبيق جاهزة <button class="link" data-act="freshen">حدّث الآن</button>`); });
actions.freshen = () => location.reload();

/* رسائل عامل الخدمة */
navigator.serviceWorker?.addEventListener('message', async ({ data }) => {
  if (data.type === 'open') await go(data.url);
  dispatchEvent(new Event('unread'));
});
