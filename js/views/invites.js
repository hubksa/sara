// الدعوات: إنشاء، معاينة البطاقة، حفظ ومشاركة، تعديل الاسم، حذف.
import { h, confirmDialog, promptDialog } from '../ui.js';
import { TEMPLATES, loadTemplate, renderCard, cardBlob, cardFileName } from '../card.js';
import { fmtTime, normalizeAr } from '../format.js';

let ctx, root, items = [], layouts = {}, current = null, previewUrl = null, unsubscribe = null, reloadTimer = null;
let tpl = 'classic', showSeq = 0;

export async function mount(el, c) {
  ctx = c; root = el;
  const nameInput = h('input', { id: 'invite-name', type: 'text', maxlength: 100, autocomplete: 'off', enterkeyhint: 'done' });
  const createBtn = h('button', { id: 'invite-create', type: 'submit', class: 'btn btn-primary', disabled: true, text: 'إنشاء الدعوة' });
  nameInput.addEventListener('input', () => { createBtn.disabled = !nameInput.value.trim(); });
  const tplPicker = h('div', { class: 'field' },
    h('span', { class: 'field-label', id: 'invite-tpl-label', text: 'القالب' }),
    h('div', { id: 'invite-tpl', class: 'segs', role: 'group', 'aria-labelledby': 'invite-tpl-label' },
      ...Object.values(TEMPLATES).map((t) => h('button', { type: 'button', class: 'seg', 'data-tpl': t.id,
        'aria-pressed': String(t.id === tpl), text: t.label, onclick: () => selectTemplate(t.id) }))));
  const form = h('form', { id: 'invite-form', class: 'compose' },
    tplPicker,
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'اسم المدعوة' }), nameInput),
    createBtn);
  form.addEventListener('submit', (e) => { e.preventDefault(); onCreate(nameInput, createBtn); });

  const filter = h('input', { id: 'invite-filter', type: 'search', placeholder: 'ابحث في القائمة…', 'aria-label': 'ابحث في قائمة الدعوات' });
  filter.addEventListener('input', renderList);

  root.append(
    h('div', { class: 'invites' },
      h('div', { class: 'invites-main' },
        h('h1', { class: 'screen-title', text: 'دعوة جديدة' }),
        form,
        h('section', { id: 'card-area', class: 'card-area', hidden: true, 'aria-live': 'polite' },
          h('p', { class: 'card-preview-name' }),
          h('img', { id: 'card-preview', class: 'card-preview', alt: '', width: 908, height: 1280 }),
          h('div', { class: 'card-actions' },
            h('a', { id: 'card-save', class: 'btn btn-primary', role: 'button', text: 'حفظ الصورة' }),
            h('button', { id: 'card-share', type: 'button', class: 'btn', hidden: true, text: 'مشاركة', onclick: onShare })))),
      h('section', { class: 'invites-side', 'aria-labelledby': 'list-title' },
        h('div', { class: 'list-head' },
          h('h2', { id: 'list-title', class: 'list-title' }, 'الدعوات ', h('span', { id: 'invite-count', class: 'count' })),
          filter),
        h('ul', { id: 'invite-list', class: 'invite-list' }))));

  if (matchMedia('(pointer: fine)').matches) nameInput.focus(); // لا تركيز تلقائي على الجوال
  await Promise.all([loadLayout(tpl), reload(), loadTemplate(tpl).catch(() => {})]);
  unsubscribe = ctx.api.subscribeInvitations(scheduleReload, reload);
}

export function unmount() {
  if (unsubscribe) unsubscribe();
  clearTimeout(reloadTimer);
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  unsubscribe = null; previewUrl = null; current = null; items = []; layouts = {}; root = null;
}

async function loadLayout(t) {
  try { layouts[t] = await ctx.api.getLayout(t); } catch (e) { ctx.toast(e.message, { error: true }); }
}

// القالب المختار يُستخدم للبطاقة الجديدة ولأي بطاقة تُفتح من القائمة. الرمز نفسه في كل القوالب.
function selectTemplate(id) {
  if (!root || id === tpl) return;
  tpl = id;
  for (const b of root.querySelectorAll('#invite-tpl .seg')) b.setAttribute('aria-pressed', String(b.dataset.tpl === id));
  if (current) showCard(current.inv, false);
}

function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(reload, 250);
}

async function reload() {
  try {
    items = await ctx.api.listInvitations();
    if (root) renderList();
  } catch (e) { ctx.toast(e.message, { error: true }); }
}

function renderList() {
  if (!root) return;
  const q = normalizeAr(root.querySelector('#invite-filter').value);
  root.querySelector('#invite-count').textContent = `(${items.length})`;
  const list = root.querySelector('#invite-list');
  const shown = q ? items.filter((i) => normalizeAr(i.name).includes(q)) : items;
  if (!items.length) { list.replaceChildren(h('li', { class: 'empty', text: 'لا توجد دعوات بعد. اكتب اسم المدعوة لإنشاء أول دعوة.' })); return; }
  if (!shown.length) { list.replaceChildren(h('li', { class: 'empty', text: 'لا توجد نتائج.' })); return; }
  list.replaceChildren(...shown.map((inv) => h('li', { class: 'invite-row', 'data-id': inv.id },
    h('div', { class: 'invite-info' },
      h('span', { class: 'invite-name', text: inv.name }),
      inv.checked_in_at
        ? h('span', { class: 'status status-in', text: `حضرت ${fmtTime(inv.checked_in_at)}` })
        : h('span', { class: 'status status-out', text: 'لم تحضر بعد' })),
    h('div', { class: 'invite-actions' },
      h('button', { type: 'button', class: 'btn btn-small', 'data-act': 'card', text: 'البطاقة', onclick: () => showCard(inv, true) }),
      h('button', { type: 'button', class: 'btn btn-small btn-quiet', 'data-act': 'rename', text: 'تعديل', onclick: () => onRename(inv) }),
      h('button', { type: 'button', class: 'btn btn-small btn-quiet btn-text-danger', 'data-act': 'delete', text: 'حذف', onclick: () => onDelete(inv) })))));
}

async function onCreate(input, btn) {
  const name = input.value.trim();
  if (!name) return;
  btn.disabled = true;
  try {
    const inv = await ctx.api.createInvitation(name);
    input.value = '';
    items = [inv, ...items.filter((i) => i.id !== inv.id)];
    renderList();
    await showCard(inv, true);
  } catch (e) {
    ctx.toast(e.message, { error: true });
  } finally {
    btn.disabled = !input.value.trim();
  }
}

async function showCard(inv, scroll) {
  if (!root) return;
  const my = ++showSeq; // آخر طلب يفوز عند تبديل القالب بسرعة
  const t = tpl;
  try {
    const template = await loadTemplate(t);
    if (!layouts[t]) await loadLayout(t);
    const canvas = renderCard({ name: inv.name, token: inv.token, layout: layouts[t], template, tpl: t });
    const blob = await cardBlob(canvas, t);
    if (!root || my !== showSeq) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    current = { inv, file: new File([blob], cardFileName(inv.name, t), { type: blob.type }) };
    const area = root.querySelector('#card-area');
    const img = area.querySelector('#card-preview');
    img.alt = `${TEMPLATES[t].label}: ${inv.name}`;
    img.width = TEMPLATES[t].w;
    img.height = TEMPLATES[t].h;
    img.src = previewUrl;
    await img.decode().catch(() => {});
    if (!root || my !== showSeq) return;
    area.hidden = false;
    area.querySelector('.card-preview-name').textContent = inv.name;
    const save = area.querySelector('#card-save');
    save.href = previewUrl;
    save.download = current.file.name;
    area.querySelector('#card-share').hidden = !(navigator.canShare && navigator.canShare({ files: [current.file] }));
    if (scroll) area.scrollIntoView({ block: 'nearest' });
  } catch (e) {
    ctx.toast(e.message, { error: true });
  }
}

async function onShare() {
  if (!current) return;
  try {
    await navigator.share({ files: [current.file] });
  } catch (e) {
    if (e.name !== 'AbortError') ctx.toast('تعذرت المشاركة. يمكن حفظ الصورة وإرسالها يدوياً.', { error: true });
  }
}

async function onRename(inv) {
  const name = await promptDialog({ title: 'تعديل اسم المدعوة', label: 'الاسم', value: inv.name, confirmText: 'حفظ وإعادة إصدار البطاقة' });
  if (!name || name === inv.name) return;
  try {
    const updated = await ctx.api.renameInvitation(inv.id, name);
    items = items.map((i) => (i.id === updated.id ? updated : i));
    renderList();
    await showCard(updated, true);
    ctx.toast('تم تعديل الاسم. الرمز نفسه ما زال صالحاً.');
  } catch (e) { ctx.toast(e.message, { error: true }); }
}

async function onDelete(inv) {
  const ok = await confirmDialog({
    title: `حذف دعوة ${inv.name}؟`,
    body: 'سيتوقف رمز هذه الدعوة عن العمل فوراً، ولا يمكن استرجاعه.',
    confirmText: 'حذف الدعوة', danger: true,
  });
  if (!ok) return;
  try {
    await ctx.api.deleteInvitation(inv.id);
    items = items.filter((i) => i.id !== inv.id);
    renderList();
    if (current?.inv.id === inv.id) { root.querySelector('#card-area').hidden = true; current = null; }
    ctx.toast('تم حذف الدعوة.');
  } catch (e) { ctx.toast(e.message, { error: true }); }
}
