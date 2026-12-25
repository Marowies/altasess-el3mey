/* الصفحات العامة: الرئيسية، الخطة، التسجيل، الدخول، الاستعادة، الدعم، الشروط */
import { html, page, forms, post, go, state, field, error, toast, TERMS, logo, actions, api } from './core.js';
import { sync, forget } from './pwa.js';

// أسماء هيئة التدريس وصورهم كما هي معلنة على الموقع الرسمي. صورة كل اسم في public/img/staff بنفس ترتيبه (1.jpg للأول).
const STAFF = ['م. محمد رياض', 'د. محمد شاكر', 'د. باسم عبد رب الرسول', 'م. محمد جمال بدوي', 'د. أحمد بدير الأزهري', 'د. محمد صلاح الإتربي', 'د. هشام رميح', 'أ. أحمد يحيى شريف'];
const joinBtn = (cls = 'btn') => html`<a class="${cls}" href="${state.user ? '/app' : '/register'}">${state.user ? 'تابع دراستك' : 'انضم إلينا'}</a>`;

const planGrid = (compact) => html`<div class="terms">${[1, 2, 3, 4].map((t) => html`<section class="term"><h3>${TERMS[t]}</h3><ul>${state.plan.filter((c) => c.term === t && c.kind === 'main').map((c) => html`<li>${c.title}</li>`)}</ul></section>`)}</div>
  ${compact ? '' : html`<h2>مقررات إضافية</h2><ul class="plain">${state.plan.filter((c) => c.kind === 'extra').map((c) => html`<li><strong>${c.title}</strong>${c.division === 'women' ? ' (لشعبة النساء)' : ''}</li>`)}</ul>`}`;

page('/', async () => ({
  title: 'الرئيسية', wide: true,
  body: html`
  <section class="hero"><div class="wrap">
    <h1>برنامج التأسيس العلمي</h1>
    <p>ابنِ وعيك الشرعي على أصول صحيحة: دراسة منهجية مجانية للعلوم الشرعية، بدروس يومية قصيرة تناسب وقتك أيًّا كانت ظروفك.</p>
    <div class="row">${joinBtn('btn big')}<a class="btn big line" href="/study">شاهد خطة الدراسة</a></div>
    <dl class="facts"><div><dt>مدة البرنامج</dt><dd>سنة و8 أشهر</dd></div><div><dt>فصول الدراسة</dt><dd>4 فصول</dd></div><div><dt>التكلفة</dt><dd>مجاني بالكامل</dd></div></dl>
  </div></section>

  <section class="wrap split">
    <div><h2>رسالتنا</h2>
      <p>يبدأ البرنامج مع المسلم من أول الطريق، فيدرس علوم الوحيين وعلوم المقاصد كالعقيدة والفقه والسيرة، ثم علوم الآلة التي تعينه على الفهم كأصول الفقه ومصطلح الحديث واللغة.</p>
      <p>ومع الدرس العلمي عناية بالقضايا الفكرية المعاصرة، وبالتزكية ومحاسن الأخلاق.</p></div>
    <ol class="steps">
      <li><h3>درس اليوم</h3><p>تفتح المنصة فتجد مقررات يومك جاهزة، وتكمل من حيث توقفت.</p></li>
      <li><h3>مراجعة واستدراك</h3><p>بعد كل أربعة أسابيع أسبوع للراحة، تراجع فيه وتلحق ما فاتك.</p></li>
      <li><h3>اختبار وشهادة</h3><p>اختبار شهري، وآخر شامل في نهاية الفصل، وشهادة تقدير للناجحين.</p></li>
    </ol>
  </section>

  <section class="sand" id="features"><div class="wrap">
    <h2>ما نقدمه لك</h2>
    <div class="offers">
      <article class="wide"><h3>منهج متكامل من المصادر الأصلية</h3><p>خمسة عشر مجالًا من التفسير والحديث إلى التاريخ والقضايا الفكرية، بترتيب يناسب المبتدئ.</p></article>
      <article><h3>كتب PDF لكل مادة</h3><p>كل كتب البرنامج ومناهجه متاحة للطالب دون مقابل.</p></article>
      <article><h3>اسأل مدرس المادة</h3><p>اكتب سؤالك أسفل الدرس، باسمك أو دون إظهاره لزملائك.</p></article>
      <article><h3>مجموعات خاصة بالنساء</h3><p>مجموعات تفاعلية تشرف عليها طالبات علم، ومقرر خاص بالمرأة المسلمة.</p></article>
      <article><h3>تسميع ومتابعة</h3><p>سجّل محفوظك بصوتك من داخل الدرس، ويصلك تعليق المدرس.</p></article>
    </div>
  </div></section>

  <section class="wrap"><h2>ماذا ستدرس؟</h2>${planGrid(true)}<p class="more"><a href="/study">الخطة كاملة والمقررات الإضافية</a></p></section>

  <section class="wrap" id="staff"><h2>أعضاء هيئة التدريس</h2><ul class="staff">${STAFF.map((n, i) => html`<li><img src="/img/staff/${i + 1}.jpg" width="280" height="280" alt="">${n}</li>`)}</ul></section>

  <section class="wrap faq"><h2>أسئلة شائعة</h2>
    <details><summary>هل الدراسة مجانية فعلًا؟</summary><p>نعم، الدراسة والكتب مجانية بالكامل.</p></details>
    <details><summary>فاتني درس، ماذا أفعل؟</summary><p>الدروس السابقة تبقى مفتوحة. ستجدها مرتبة في قسم "ما فاتك" بصفحتك الرئيسية.</p></details>
    <details><summary>هل أحتاج خلفية شرعية سابقة؟</summary><p>لا. البرنامج موجه للمبتدئ ولعامة الدارسين.</p></details>
  </section>

  <section class="cta"><div class="wrap"><h2>${state.registration_open ? 'التسجيل مفتوح الآن' : 'التسجيل مغلق حاليًا'}</h2><p>${state.registration_open ? 'إنشاء الحساب يأخذ نحو دقيقتين.' : 'تابع قناة البرنامج لتعرف موعد الدفعة القادمة.'}</p>${state.registration_open || state.user ? joinBtn('btn big') : html`<a class="btn big" href="https://t.me/alt2sees" target="_blank" rel="noopener">قناة التليجرام</a>`}</div></section>`,
}));

page('/study', async () => ({ title: 'خطة الدراسة', body: html`<h1>خطة الدراسة</h1><p class="lead">أربعة فصول في سنة و8 أشهر. توزيع المواد على الفصول هنا افتراضي، ويُعدَّل من لوحة الإدارة.</p>${planGrid()}` }));

page('/regulations', async () => ({ title: 'لائحة الدراسة', body: html`<article class="prose"><h1>لائحة الدراسة</h1><p class="note">مسودة مقترحة تحتاج مراجعة إدارة البرنامج.</p>
  <h2>الحضور</h2><p>تُفتح الدروس حسب الجدول، وتبقى متاحة بعد يومها للاستدراك.</p>
  <h2>الاختبارات</h2><p>لكل اختبار محاولة واحدة ووقت محدد. تُحفظ إجاباتك تلقائيًا، وتُسلَّم عند انتهاء الوقت.</p>
  <h2>النجاح والشهادات</h2><p>تصدر شهادة الفصل لمن أدى كل اختباراته وحصل على 50% فأكثر في كل منها.</p>
  <h2>آداب التواصل</h2><p>الأسئلة العلمية تُكتب أسفل الدرس، والأمور الإدارية عبر صفحة "تواصل معنا".</p></article>` }));

page('/privacy', async () => ({ title: 'سياسة الخصوصية', body: html`<article class="prose"><h1>سياسة الخصوصية</h1><p class="note">مسودة بالعربية تحتاج مراجعة قانونية قبل النشر.</p>
  <h2>ما نجمعه</h2><p>بيانات حسابك التي تكتبها عند التسجيل، وتقدمك في الدروس، ودرجاتك، وأسئلتك، وتسجيلات التسميع التي ترفعها.</p>
  <h2>فيم نستخدمها</h2><p>لتشغيل حسابك ومتابعة دراستك والرد عليك. لا تحتوي هذه النسخة على أدوات تتبع إعلاني.</p>
  <h2>من يراها</h2><p>تسجيلاتك الصوتية لك وللإدارة فقط. السؤال المجهول لا يظهر اسم صاحبه للطلاب، ويظهر لفريق البرنامج.</p>
  <h2>الإشعارات</h2><p>لو فعّلتها، نحفظ عنوان الإشعارات الخاص بجهازك وتوقيت بلدك، ونرسل التنبيه مشفّرًا عبر خدمة متصفحك (جوجل أو آبل أو موزيلا أو مايكروسوفت). تتوقف عند إيقافها أو تسجيل الخروج.</p>
  <h2>حقوقك</h2><p>يمكنك تعديل بياناتك من حسابك، وطلب حذفها بمراسلة الإدارة.</p></article>` }));

page('/terms', async () => ({ title: 'شروط الخدمة', body: html`<article class="prose"><h1>شروط الخدمة</h1><p class="note">مسودة بالعربية تحتاج مراجعة قانونية قبل النشر.</p>
  <h2>استخدام المحتوى</h2><p>مواد البرنامج للدراسة الشخصية، ولا تُنشر أو تُباع دون إذن.</p>
  <h2>حسابك</h2><p>بيانات الدخول خاصة بك ولا تشاركها مع غيرك.</p>
  <h2>من هم دون 18 سنة</h2><p>يستخدمون المنصة بإشراف ولي الأمر.</p></article>` }));

/* ---------- الحساب ---------- */
const auth = (title, body, side) => html`<div class="auth"><aside>${logo}<h2>برنامج التأسيس العلمي</h2><p>${side}</p></aside><div><h1>${title}</h1>${body}</div></div>`;
const EDU = ['دكتوراه', 'ماجستير', 'جامعي', 'ثانوي', 'أقل من ذلك'].map((x) => [x, x]);
export const DIV = [['men', 'الرجال'], ['women', 'النساء']];
export { EDU };
const regions = new Intl.DisplayNames('ar', { type: 'region' });
export const COUNTRIES = 'EG SA AE KW QA BH OM YE JO PS LB SY IQ SD LY TN DZ MA MR SO DJ KM TR MY ID PK IN BD NG SN GB US CA DE FR IT ES NL BE SE NO DK AT CH AU'.split(' ').map((c) => regions.of(c)).sort((a, b) => a.localeCompare(b, 'ar')).map((x) => [x, x]);

page('/register', async () => {
  if (state.user) return go('/app', true);
  if (!state.registration_open) return { title: 'التسجيل', body: html`<section class="empty"><h1>التسجيل مغلق حاليًا</h1><p>تابع قناة البرنامج لتعرف موعد الدفعة القادمة.</p><a class="btn" href="https://t.me/alt2sees" target="_blank" rel="noopener">قناة التليجرام</a></section>` };
  return { title: 'التسجيل', body: auth('إنشاء حساب طالب', html`<form data-form="register" class="grid2">
    ${field('الاسم الأول', 'first', { ac: 'given-name', min: 2 })}${field('الاسم الأخير', 'last', { ac: 'family-name', min: 2 })}
    ${field('البريد الإلكتروني', 'email', { type: 'email', ac: 'email', ltr: true })}${field('رقم الهاتف', 'phone', { type: 'tel', ac: 'tel', ltr: true, ph: '+20' })}
    ${field('بلد الإقامة', 'country', { options: COUNTRIES, blank: 'اختر البلد' })}${field('الجنسية', 'nationality', { options: COUNTRIES, blank: 'اختر الجنسية' })}
    ${field('المستوى التعليمي', 'education', { options: EDU, blank: 'اختر المستوى' })}${field('الشعبة', 'division', { options: DIV, blank: 'اختر الشعبة' })}
    ${field('كلمة المرور', 'password', { type: 'password', ac: 'new-password', ltr: true, min: 8, hint: '8 أحرف على الأقل' })}${field('معرف التليجرام', 'telegram', { optional: true, ltr: true, ph: '@' })}
    <label class="check full"><input type="checkbox" name="terms" required><span>أوافق على <a href="/terms" target="_blank">الشروط</a> و<a href="/privacy" target="_blank">سياسة الخصوصية</a></span></label>
    <div class="full">${error}<button class="btn big">إنشاء الحساب</button><p>لديك حساب؟ <a href="/login">سجّل الدخول</a></p></div></form>`, 'خطوة واحدة وتبدأ أول دروسك.') };
});
const enter = (user) => { state.user = user; const b = sessionStorage.getItem('back'); sessionStorage.removeItem('back'); return refresh().then(() => { sync(); return go(b || (user.role === 'student' ? '/app' : '/admin')); }); };
export async function refresh() {
  const m = await api('/me');
  state.user = m.user; state.unread = m.unread;
  (m.unread ? navigator.setAppBadge?.(m.unread) : navigator.clearAppBadge?.())?.catch(() => {});
}
forms.register = async (d) => enter((await post('/register', d)).user);

page('/login', async () => {
  if (state.user) return go('/app', true);
  return { title: 'تسجيل الدخول', body: auth('تسجيل الدخول', html`<form data-form="login">${field('البريد الإلكتروني', 'email', { type: 'email', ac: 'username', ltr: true })}${field('كلمة المرور', 'password', { type: 'password', ac: 'current-password', ltr: true })}
    ${error}<button class="btn big">دخول</button><p><a href="/reset/password">نسيت كلمة المرور؟</a></p><p>ليس لديك حساب؟ <a href="/register">انضم إلينا</a></p></form>`, 'مرحبًا بعودتك. دروس اليوم في انتظارك.') };
});
forms.login = async (d) => enter((await post('/login', d)).user);
actions.logout = async () => { await post('/logout'); await forget(); state.user = null; state.unread = 0; go('/'); };

page('/reset/password', async (_, q) => {
  const t = q.get('token');
  return { title: 'استعادة كلمة المرور', body: auth(t ? 'كلمة مرور جديدة' : 'استعادة كلمة المرور', t
    ? html`<form data-form="resetConfirm"><input type="hidden" name="token" value="${t}">${field('كلمة المرور الجديدة', 'password', { type: 'password', ac: 'new-password', ltr: true, min: 8 })}${field('تأكيد كلمة المرور', 'again', { type: 'password', ac: 'new-password', ltr: true, min: 8 })}${error}<button class="btn big">حفظ كلمة المرور</button></form>`
    : html`<form data-form="resetRequest">${field('البريد الإلكتروني', 'email', { type: 'email', ac: 'email', ltr: true })}${error}<button class="btn big">أرسل رابط الاستعادة</button></form>`, t ? 'الرابط يُستخدم مرة واحدة.' : 'الرابط صالح لمدة ساعة ويُستخدم مرة واحدة.') };
});
forms.resetRequest = async (d, f) => { await post('/reset/request', d); f.innerHTML = '<p>إن كان البريد مسجلًا لدينا فستصلك رسالة بالرابط خلال دقائق.</p>'; };
forms.resetConfirm = async (d) => { if (d.password !== d.again) throw new Error('كلمتا المرور غير متطابقتين'); await post('/reset/confirm', d); toast('تم تغيير كلمة المرور. سجّل الدخول بها.'); go('/login'); };

page('/donation', async () => ({ title: 'ادعم طالب علم', body: html`<h1>ادعم طالب علم</h1><p class="lead">سجّل رغبتك في كفالة طالب أو أكثر، لنفسك أو هدية لغيرك، وتتواصل معك الإدارة. لا يتم أي دفع من هذه الصفحة.</p>
  <form class="card narrow" data-form="pledge">${field('عدد الطلاب', 'students', { type: 'number', value: 1 })}${field('الاسم', 'name', { ac: 'name' })}${field('البريد الإلكتروني', 'email', { type: 'email', ac: 'email', ltr: true })}${field('بريد المُهدى إليه', 'gift_to', { type: 'email', optional: true, ltr: true })}${error}<button class="btn big">أرسل الرغبة</button></form>` }));
forms.pledge = async (d, f) => { await post('/pledges', d); f.innerHTML = '<h2>وصلنا طلبك</h2><p>جزاك الله خيرًا. ستتواصل معك الإدارة على بريدك.</p>'; };
