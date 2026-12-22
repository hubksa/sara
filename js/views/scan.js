// المسح: الكاميرا ← قراءة الرمز ← عرض النتيجة ← تأكيد الحضور بضغطة ← عودة المسح تلقائياً.
// يُفتح أيضاً من رابط البطاقة (ctx.token): النتيجة أولاً، والكاميرا بعد إغلاقها.
import { h } from '../ui.js';
import { parsePayload } from '../payload.js';
import { startScanner, CameraError } from '../scanner.js';
import { createResultSheet, stateFromReply } from '../result-sheet.js';

const AUTO_RESUME_MS = 1500; // بعد «تم تسجيل الحضور» يعود المسح وحده؛ البطاقة نفسها لا تُقرأ حتى تغيب عن الكاميرا
const MEASURE = new URLSearchParams(location.search).has('measure'); // ?measure يُظهر الأزمنة لقياسها على الجوال

let gen = 0;
let ctx, root, video, scanner = null, sheet, token = null, lastText = null, retryFn = null, starting = false, uncertainSince = null;
let autoTimer = 0, metricsEl = null, times = {};

const CAMERA_MSG = {
  denied: 'لا توجد صلاحية لاستخدام الكاميرا. يمكن السماح بها من إعدادات المتصفح للموقع، ثم الضغط على «تشغيل الكاميرا». ويمكن تسجيل الحضور من قسم البحث بالاسم.',
  unavailable: 'تعذر تشغيل الكاميرا. يُرجى إغلاق أي تطبيق آخر يستخدمها ثم الضغط على «تشغيل الكاميرا».',
  insecure: 'الكاميرا تحتاج فتح الموقع عبر رابط آمن (https).',
};

export async function mount(el, c) {
  gen++;
  starting = false;
  ctx = c; root = el;
  video = h('video', { id: 'scan-video', class: 'scan-video', muted: true, playsinline: true, autoplay: true, 'aria-hidden': 'true' });
  sheet = createResultSheet({ closeLabel: 'متابعة المسح', onConfirm: confirm, onClose: close, onRetry: () => retryFn?.() });
  root.append(
    h('div', { class: 'scan' },
      h('div', { class: 'scan-viewport' }, video, h('div', { class: 'scan-frame', 'aria-hidden': 'true' })),
      h('p', { class: 'scan-hint', text: 'رمز الدعوة داخل الإطار يُقرأ تلقائياً.' }),
      metricsEl = h('p', { id: 'scan-metrics', class: 'scan-metrics', dir: 'rtl', hidden: true }),
      h('div', { id: 'camera-error', class: 'camera-error', role: 'alert', hidden: true },
        h('p', { id: 'camera-error-text' }),
        h('button', { id: 'camera-retry', type: 'button', class: 'btn btn-primary', text: 'تشغيل الكاميرا', onclick: start }))),
    sheet.el);
  document.addEventListener('visibilitychange', onVisibility);
  if (c.token) {
    token = c.token; // من رابط البطاقة: لا كاميرا قبل إغلاق النتيجة
    lookup();
    return;
  }
  await start();
}

export function unmount() {
  gen++;
  starting = false;
  document.removeEventListener('visibilitychange', onVisibility);
  clearTimeout(autoTimer);
  stopCamera();
  root = null; token = null; lastText = null; retryFn = null; metricsEl = null;
}

function stopCamera() {
  if (scanner) { scanner.stop(); scanner = null; }
}

// إطفاء الكاميرا عند إخفاء الصفحة وإعادتها عند العودة (ما لم تكن نتيجة رابط معروضة قبل تشغيلها)
function onVisibility() {
  if (document.hidden) stopCamera();
  else if (root && !scanner && !sheet.isOpen()) start();
}

async function start() {
  if (starting || scanner || !root) return;
  starting = true;
  const my = gen;
  const box = root.querySelector('#camera-error');
  box.hidden = true;
  box.parentElement.classList.remove('is-camera-off');
  try {
    const s = await startScanner(video, onText);
    if (my !== gen || !root) { s.stop(); return; } // الشاشة أُغلقت أثناء تشغيل الكاميرا
    scanner = s;
    if (sheet.isOpen()) scanner.pause();
  } catch (e) {
    if (my !== gen || !root) return;
    root.querySelector('#camera-error-text').textContent = CAMERA_MSG[e instanceof CameraError ? e.kind : 'unavailable'];
    box.hidden = false;
    box.parentElement.classList.add('is-camera-off'); // مساحة الكاميرا تصغر ليظهر الشرح وزر التشغيل دون تمرير
  } finally {
    if (my === gen) starting = false;
  }
}

function record(name, start, end, detail) {
  try { performance.measure(name, { start, end, detail }); } catch { /* متصفح قديم */ }
  if (!MEASURE || !metricsEl) return;
  const ms = (x) => `${Math.round(x)} م.ث`;
  const d = times.detect, l = times.lookup, c = times.confirm;
  metricsEl.textContent = [
    d && `الاكتشاف: ${ms(d.decodeMs)} (${d.frames} ${d.frames === 1 ? 'محاولة' : 'محاولات'}، ${d.engine === 'native' ? 'القارئ المدمج' : 'jsQR'})`,
    (l || c) && `الخادم: ${[l && `التحقق ${ms(l)}`, c && `التأكيد ${ms(c)}`].filter(Boolean).join('، ')}`,
  ].filter(Boolean).join(' — ');
  metricsEl.hidden = false;
}

function onText(text, info) {
  if (!root) return;
  times = { detect: info };
  record('sara:detect', info.at - info.decodeMs, info.at, info);
  const t = parsePayload(text);
  lastText = text;
  if (!t) { token = null; sheet.show('invalid'); return; }
  token = t;
  lookup();
}

async function run(state, action) {
  retryFn = () => run(state, action);
  clearTimeout(autoTimer);
  sheet.show('loading');
  const started = Date.now();
  const t0 = performance.now();
  const call = state === 'confirm' ? 'confirm' : 'lookup';
  try {
    const r = await action();
    if (!root) return;
    const t1 = performance.now();
    times[call] = t1 - t0;
    record('sara:server', t0, t1, { call });
    const [s, data] = stateFromReply(r, state === 'confirm' ? uncertainSince : null);
    uncertainSince = null;
    sheet.show(s, data);
    if (s === 'ok') autoTimer = setTimeout(close, AUTO_RESUME_MS);
  } catch (e) {
    if (!root) return;
    if (/الحساب معطّل|صلاحية/.test(e.message)) { await ctx.signOutForced(e.message); return; }
    if (state === 'confirm' && uncertainSince == null) uncertainSince = started; // ربما وصل الطلب وسُجّل
    sheet.show('error', { message: e.message });
  }
}

function lookup() {
  const t = token;
  return run('lookup', () => ctx.api.lookupToken(t));
}

function confirm() {
  const t = token;
  if (!t) return;
  return run('confirm', () => ctx.api.checkInToken(t));
}

function close() {
  if (!root) return;
  clearTimeout(autoTimer);
  sheet.hide();
  token = null;
  retryFn = null;
  uncertainSince = null;
  if (scanner) scanner.resume({ ignore: lastText }); // البطاقة التي أمام الكاميرا الآن لا تُقرأ ثانية
  else start();                                     // أول مرة بعد فتح رابط البطاقة
}
