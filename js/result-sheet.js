// نافذة نتيجة الحضور، مشتركة بين المسح والبحث اليدوي.
// الحالات: loading | valid | already | invalid | ok | error
import { h } from './ui.js';
import { fmtDateTime } from './format.js';

const KICKER = {
  loading: 'جارٍ التحقق…',
  valid: 'دعوة صالحة',
  already: 'سجّلت حضورها مسبقاً',
  invalid: 'الدعوة غير صالحة',
  ok: 'تم تسجيل الحضور',
  error: 'تعذر إتمام العملية',
};

export function createResultSheet({ closeLabel, onConfirm, onClose, onRetry }) {
  const kicker = h('p', { class: 'result-kicker', id: 'result-kicker' });
  const name = h('p', { class: 'result-name', id: 'result-name' });
  const time = h('p', { class: 'result-time', id: 'result-time' });
  const note = h('p', { class: 'result-note', id: 'result-note' });
  const confirm = h('button', { id: 'confirm-checkin', type: 'button', class: 'btn btn-primary btn-big', text: 'تأكيد الحضور', onclick: () => onConfirm() });
  const retry = h('button', { id: 'result-retry', type: 'button', class: 'btn btn-primary btn-big', text: 'إعادة المحاولة', onclick: () => onRetry() });
  const close = h('button', { id: 'result-close', type: 'button', class: 'btn btn-big', onclick: () => onClose() });
  const el = h('section', { id: 'scan-result', class: 'result', hidden: true, role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'result-kicker', 'aria-live': 'assertive' },
    h('div', { class: 'result-inner' }, kicker, name, time, note, h('div', { class: 'result-actions' }, confirm, retry, close)));

  function show(state, { name: n = '', checkedInAt = null, message = '' } = {}) {
    el.dataset.state = state;
    el.hidden = false;
    kicker.textContent = KICKER[state];
    name.textContent = n;
    name.hidden = !n;
    time.textContent = checkedInAt ? `وقت الدخول: ${fmtDateTime(checkedInAt)}` : '';
    time.hidden = !checkedInAt;
    note.textContent = state === 'invalid' ? (message || 'الرمز غير معروف، أو أن الدعوة حُذفت.') : message;
    note.hidden = !note.textContent;
    confirm.hidden = state !== 'valid';
    retry.hidden = state !== 'error';
    close.hidden = state === 'loading';
    close.textContent = state === 'valid' ? 'إلغاء' : closeLabel;
    confirm.disabled = false;
    (state === 'valid' ? confirm : state === 'error' ? retry : close).focus({ preventScroll: true });
  }

  function hide() {
    el.hidden = true;
    delete el.dataset.state;
  }

  return { el, show, hide, isOpen: () => !el.hidden };
}

// فرق مقبول بين ساعة الجهاز وساعة الخادم
const CLOCK_SLACK_MS = 60000;

// يحوّل ردّ الخادم إلى حالة النافذة.
// uncertainSince: وقت محاولة تأكيد سابقة انقطع ردها. إن وُجد الحضور مسجلاً بعد ذلك الوقت
// فهو تسجيل هذا الجهاز نفسه (الرد ضاع في الطريق)، فيُعرض "تم" لا "مسبقاً".
export function stateFromReply(r, uncertainSince = null) {
  if (r.status === 'already' && uncertainSince != null && Date.parse(r.checked_in_at) >= uncertainSince - CLOCK_SLACK_MS) {
    return ['ok', { name: r.name, checkedInAt: r.checked_in_at }];
  }
  if (r.status === 'ok' || r.status === 'valid' || r.status === 'already') {
    return [r.status, { name: r.name, checkedInAt: r.status === 'valid' ? null : r.checked_in_at }];
  }
  return ['invalid', {}];
}
