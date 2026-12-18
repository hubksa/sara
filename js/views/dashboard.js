// لوحة التحكم: الأرقام، قائمة الحضور، التصفية، التراجع، والمزامنة اللحظية.
import { h, confirmDialog } from '../ui.js';
import { fmtDateTime, pct } from '../format.js';

let ctx, root, items = [], filter = 'all', unsubscribe = null, timer = 0;

const collator = new Intl.Collator('ar');

export async function mount(el, c) {
  ctx = c; root = el;
  const stat = (key, label) => h('div', { class: 'stat' },
    h('span', { class: 'stat-value', id: `stat-${key}` }), h('span', { class: 'stat-label', text: label }));
  const seg = (key, label) => h('button', { type: 'button', id: `filter-${key}`, class: 'seg', 'aria-pressed': String(key === filter), onclick: () => setFilter(key) },
    label, ' ', h('span', { class: 'seg-count', id: `filter-${key}-count` }));

  root.append(h('div', { class: 'dash' },
    h('section', { class: 'dash-summary', 'aria-label': 'ملخص الحضور' },
      h('div', { class: 'meter', role: 'img', id: 'meter', 'aria-label': '' }, h('div', { class: 'meter-fill', id: 'meter-fill' })),
      h('div', { class: 'stats' },
        stat('in', 'الحاضرات'), stat('out', 'المتبقيات'), stat('total', 'إجمالي الدعوات'), stat('rate', 'نسبة الحضور'))),
    h('section', { class: 'dash-list', 'aria-labelledby': 'dash-title' },
      h('div', { class: 'dash-head' },
        h('h2', { id: 'dash-title', class: 'list-title', text: 'المدعوات' }),
        h('div', { class: 'segs', role: 'group', 'aria-label': 'تصفية القائمة' }, seg('all', 'الكل'), seg('in', 'الحاضرات'), seg('out', 'المتبقيات'))),
      h('ul', { id: 'dash-rows', class: 'invite-list' }))));

  await reload();
  unsubscribe = ctx.api.subscribeInvitations(schedule, reload);
}

export function unmount() {
  if (unsubscribe) unsubscribe();
  clearTimeout(timer);
  unsubscribe = null; root = null; items = [];
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(reload, 200);
}

async function reload() {
  try {
    const rows = await ctx.api.listInvitations();
    if (!root) return;
    items = rows;
    render();
  } catch (e) {
    ctx.toast(e.message, { error: true });
  }
}

function setFilter(key) {
  filter = key;
  for (const k of ['all', 'in', 'out']) root.querySelector(`#filter-${k}`).setAttribute('aria-pressed', String(k === key));
  renderRows();
}

function setStat(key, value) {
  const el = root.querySelector(`#stat-${key}`);
  el.textContent = value;
  el.dataset.value = value;
}

function render() {
  const total = items.length;
  const nIn = items.filter((i) => i.checked_in_at).length;
  const rate = pct(nIn, total);
  setStat('total', total);
  setStat('in', nIn);
  setStat('out', total - nIn);
  setStat('rate', rate);
  root.querySelector('#meter-fill').style.inlineSize = rate;
  root.querySelector('#meter').setAttribute('aria-label', `حضرت ${nIn} من ${total}`);
  root.querySelector('#filter-all-count').textContent = total;
  root.querySelector('#filter-in-count').textContent = nIn;
  root.querySelector('#filter-out-count').textContent = total - nIn;
  renderRows();
}

function renderRows() {
  const list = root.querySelector('#dash-rows');
  const present = items.filter((i) => i.checked_in_at).sort((a, b) => b.checked_in_at.localeCompare(a.checked_in_at));
  const absent = items.filter((i) => !i.checked_in_at).sort((a, b) => collator.compare(a.name, b.name));
  const shown = filter === 'in' ? present : filter === 'out' ? absent : [...present, ...absent];
  if (!items.length) { list.replaceChildren(h('li', { class: 'empty', text: 'لا توجد دعوات بعد.' })); return; }
  if (!shown.length) { list.replaceChildren(h('li', { class: 'empty', text: filter === 'in' ? 'لم تحضر أي مدعوة بعد.' : 'حضرت جميع المدعوات.' })); return; }
  list.replaceChildren(...shown.map((i) => h('li', { class: 'dash-row invite-row', 'data-id': i.id },
    h('div', { class: 'invite-info' },
      h('span', { class: 'invite-name', text: i.name }),
      i.checked_in_at
        ? h('span', { class: 'status status-in', text: `حضرت: ${fmtDateTime(i.checked_in_at)}` })
        : h('span', { class: 'status status-out', text: 'لم تحضر بعد' })),
    i.checked_in_at
      ? h('button', { type: 'button', class: 'btn btn-small btn-quiet', 'data-act': 'undo', text: 'تراجع', onclick: () => undo(i) })
      : null)));
}

async function undo(inv) {
  const ok = await confirmDialog({
    title: `التراجع عن حضور ${inv.name}؟`,
    body: 'ستعود الدعوة إلى المتبقيات، ويصبح رمزها صالحاً للمسح من جديد.',
    confirmText: 'تراجع عن الحضور',
  });
  if (!ok) return;
  try {
    const r = await ctx.api.undoCheckIn(inv.id);
    if (r.status === 'ok') ctx.toast('تم التراجع. الرمز صالح من جديد.');
    await reload();
  } catch (e) {
    ctx.toast(e.message, { error: true });
  }
}
