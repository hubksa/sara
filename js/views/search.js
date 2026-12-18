// البحث بالاسم وتأكيد الحضور يدوياً عند نسيان البطاقة. نفس قواعد المسح.
import { h } from '../ui.js';
import { fmtTime } from '../format.js';
import { createResultSheet, stateFromReply } from '../result-sheet.js';

const DEBOUNCE_MS = 250;

let ctx, root, sheet, timer = 0, seq = 0, selected = null, retryFn = null, uncertainSince = null;

export function mount(el, c) {
  ctx = c; root = el;
  const q = h('input', { id: 'search-q', type: 'search', placeholder: 'اكتب جزءاً من اسم المدعوة…', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'اسم المدعوة' });
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => runSearch(q.value), DEBOUNCE_MS); });
  sheet = createResultSheet({ closeLabel: 'إغلاق', onConfirm: confirm, onClose: close, onRetry: () => retryFn?.() });
  root.append(
    h('div', { class: 'search' },
      h('h1', { class: 'screen-title', text: 'تسجيل الحضور بالاسم' }),
      h('p', { class: 'hint', text: 'للمدعوات اللواتي لم يُحضرن بطاقة الدعوة.' }),
      q,
      h('ul', { id: 'search-results', class: 'search-results', 'aria-live': 'polite' })),
    sheet.el);
  if (matchMedia('(pointer: fine)').matches) q.focus();
}

export function unmount() {
  clearTimeout(timer);
  root = null; selected = null; retryFn = null;
}

async function runSearch(value) {
  const term = value.trim();
  const list = root?.querySelector('#search-results');
  if (!list) return;
  const my = ++seq;
  if (!term) { list.replaceChildren(); list.dataset.q = ''; return; }
  try {
    const rows = await ctx.api.searchInvitations(term);
    if (my !== seq || !root) return;
    list.replaceChildren(...(rows.length ? rows.map(renderRow) : [h('li', { class: 'empty', text: 'لا توجد نتائج.' })]));
    list.dataset.q = value;
  } catch (e) {
    if (my !== seq || !root) return;
    if (/الحساب معطّل|صلاحية/.test(e.message)) { await ctx.signOutForced(e.message); return; }
    list.replaceChildren(h('li', { class: 'empty', text: e.message }));
    list.dataset.q = value;
  }
}

function renderRow(r) {
  return h('li', { class: 'search-row invite-row', 'data-id': r.id },
    h('div', { class: 'invite-info' },
      h('span', { class: 'search-name invite-name', text: r.name }),
      r.checked_in_at
        ? h('span', { class: 'status status-in', text: `حضرت ${fmtTime(r.checked_in_at)}` })
        : h('span', { class: 'status status-out', text: 'لم تحضر بعد' })),
    r.checked_in_at ? null
      : h('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-act': 'checkin', text: 'تأكيد الحضور', onclick: () => pick(r) }));
}

function pick(r) {
  selected = r;
  retryFn = null;
  uncertainSince = null;
  sheet.show('valid', { name: r.name });
}

async function confirm() {
  const r = selected;
  if (!r) return;
  retryFn = confirm;
  sheet.show('loading');
  const started = Date.now();
  try {
    const reply = await ctx.api.checkInId(r.id);
    if (!root) return;
    const [s, data] = stateFromReply(reply, uncertainSince);
    uncertainSince = null;
    sheet.show(s, data);
  } catch (e) {
    if (!root) return;
    if (/الحساب معطّل|صلاحية/.test(e.message)) { await ctx.signOutForced(e.message); return; }
    if (uncertainSince == null) uncertainSince = started; // ربما وصل الطلب وسُجّل
    sheet.show('error', { message: e.message });
  }
}

function close() {
  sheet.hide();
  selected = null;
  retryFn = null;
  uncertainSince = null;
  const q = root?.querySelector('#search-q');
  if (q?.value.trim()) runSearch(q.value);
}
