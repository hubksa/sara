// المسح: الكاميرا ← قراءة الرمز ← عرض النتيجة ← تأكيد الحضور بضغطة.
import { h } from '../ui.js';
import { parsePayload } from '../payload.js';
import { startScanner, CameraError } from '../scanner.js';
import { createResultSheet, stateFromReply } from '../result-sheet.js';

const SAME_CODE_GRACE_MS = 2500; // لا تُعاد قراءة نفس البطاقة فور إغلاق النتيجة

let gen = 0;
let ctx, root, video, scanner = null, sheet, token = null, lastText = null, retryFn = null, lastClosed = null, starting = false, uncertainSince = null;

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
      h('div', { id: 'camera-error', class: 'camera-error', role: 'alert', hidden: true },
        h('p', { id: 'camera-error-text' }),
        h('button', { id: 'camera-retry', type: 'button', class: 'btn btn-primary', text: 'تشغيل الكاميرا', onclick: start }))),
    sheet.el);
  document.addEventListener('visibilitychange', onVisibility);
  await start();
}

export function unmount() {
  gen++;
  starting = false;
  document.removeEventListener('visibilitychange', onVisibility);
  stopCamera();
  root = null; token = null; lastText = null; retryFn = null; lastClosed = null;
}

function stopCamera() {
  if (scanner) { scanner.stop(); scanner = null; }
}

// إطفاء الكاميرا عند إخفاء الصفحة وإعادتها عند العودة
function onVisibility() {
  if (document.hidden) stopCamera();
  else if (root && !scanner) start();
}

async function start() {
  if (starting || scanner || !root) return;
  starting = true;
  const my = gen;
  const box = root.querySelector('#camera-error');
  box.hidden = true;
  try {
    const s = await startScanner(video, onText);
    if (my !== gen || !root) { s.stop(); return; } // الشاشة أُغلقت أثناء تشغيل الكاميرا
    scanner = s;
    if (sheet.isOpen()) scanner.pause();
  } catch (e) {
    if (my !== gen || !root) return;
    root.querySelector('#camera-error-text').textContent = CAMERA_MSG[e instanceof CameraError ? e.kind : 'unavailable'];
    box.hidden = false;
  } finally {
    if (my === gen) starting = false;
  }
}

function resume() {
  scanner?.resume();
}

function onText(text) {
  if (!root) return;
  const t = parsePayload(text);
  lastText = text;
  if (lastClosed && lastClosed.text === text && Date.now() - lastClosed.at < SAME_CODE_GRACE_MS) { resume(); return; }
  if (!t) { token = null; sheet.show('invalid'); return; }
  token = t;
  lookup();
}

async function run(state, action) {
  retryFn = () => run(state, action);
  sheet.show('loading');
  const started = Date.now();
  try {
    const r = await action();
    if (!root) return;
    const [s, data] = stateFromReply(r, state === 'confirm' ? uncertainSince : null);
    uncertainSince = null;
    sheet.show(s, data);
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
  sheet.hide();
  lastClosed = lastText ? { text: lastText, at: Date.now() } : null;
  token = null;
  retryFn = null;
  uncertainSince = null;
  resume();
}
