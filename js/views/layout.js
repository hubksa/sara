// تنسيق البطاقة: سحب الاسم والرمز، حجم الخط ولونه، حجم الرمز، حفظ للبطاقات التالية.
import { h } from '../ui.js';
import { DEFAULT_LAYOUT, TEMPLATE_W, TEMPLATE_H, loadTemplate, renderCard, measureCard } from '../card.js';

const SAMPLE_NAME = 'اسم المدعوة';
const SAMPLE_TOKEN = 'A'.repeat(22); // للمعاينة فقط، ليس رمز دعوة
const QR_MIN = 160; // أصغر حجم نجح في اختبار ضغط الواتساب كان 140
const QR_MAX = 320;
const HIT_PAD = 14;

let ctx, root, canvas, template, layout, dirty = false, drag = null, frame = 0;

const clone = (l) => JSON.parse(JSON.stringify(l));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export async function mount(el, c) {
  ctx = c; root = el;
  canvas = h('canvas', { id: 'layout-canvas', class: 'layout-canvas', width: TEMPLATE_W, height: TEMPLATE_H,
    role: 'img', 'aria-label': 'معاينة البطاقة بالتنسيق الحالي' });
  const nameSize = h('input', { id: 'name-size', type: 'range', min: 18, max: 72, step: 1 });
  const nameColor = h('input', { id: 'name-color', type: 'color' });
  const qrSize = h('input', { id: 'qr-size', type: 'range', min: QR_MIN, max: QR_MAX, step: 2 });
  const save = h('button', { id: 'layout-save', type: 'button', class: 'btn btn-primary', disabled: true, text: 'حفظ التنسيق', onclick: onSave });
  const reset = h('button', { id: 'layout-reset', type: 'button', class: 'btn btn-quiet', text: 'استعادة الافتراضي', onclick: onReset });

  nameSize.addEventListener('input', () => { layout.name.size = Number(nameSize.value); changed(); });
  nameColor.addEventListener('input', () => { layout.name.color = nameColor.value; changed(); });
  qrSize.addEventListener('input', () => { layout.qr.size = Number(qrSize.value); clampQr(); changed(); });

  root.append(h('div', { class: 'layout' },
    h('div', { class: 'layout-stage' }, canvas),
    h('div', { class: 'layout-controls' },
      h('h1', { class: 'screen-title', text: 'تنسيق البطاقة' }),
      h('p', { class: 'hint', text: 'يمكن سحب الاسم والرمز بالإصبع أو الفأرة لتغيير موضعهما. يُطبَّق التنسيق المحفوظ على كل بطاقة تُعرض بعده.' }),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'حجم خط الاسم ', h('output', { id: 'name-size-out' })), nameSize),
      h('label', { class: 'field field-inline' }, h('span', { class: 'field-label', text: 'لون الاسم والرمز' }), nameColor),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'حجم الرمز ', h('output', { id: 'qr-size-out' })), qrSize),
      h('p', { id: 'layout-warn', class: 'form-error', role: 'alert', hidden: true, text: 'الاسم يتداخل مع الرمز. يُرجى إبعادهما حتى يبقى الرمز قابلاً للمسح.' }),
      h('div', { class: 'layout-actions' }, save, reset))));

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  const mine = canvas;
  let loaded;
  try {
    loaded = await Promise.all([loadTemplate(), ctx.api.getLayout()]);
  } catch (e) {
    ctx.toast(e.message, { error: true });
    return;
  }
  if (canvas !== mine) return; // الشاشة تغيّرت أثناء التحميل
  [template, layout] = loaded;
  layout = clone(layout);
  dirty = false;
  syncControls();
  draw();
}

export function unmount() {
  cancelAnimationFrame(frame);
  root = canvas = null; drag = null;
}

function syncControls() {
  root.querySelector('#name-size').value = layout.name.size;
  root.querySelector('#name-color').value = layout.name.color;
  root.querySelector('#qr-size').value = layout.qr.size;
}

function changed() {
  dirty = true;
  if (canvas) canvas.dataset.layout = JSON.stringify(layout);
  schedule();
}

function schedule() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}

function draw() {
  if (!canvas || !template) return;
  const card = renderCard({ name: SAMPLE_NAME, token: SAMPLE_TOKEN, layout, template, scale: 1 });
  canvas.getContext('2d').drawImage(card, 0, 0);
  canvas.dataset.layout = JSON.stringify(layout);
  root.querySelector('#name-size-out').textContent = layout.name.size;
  root.querySelector('#qr-size-out').textContent = layout.qr.size;
  root.querySelector('#layout-save').disabled = !dirty;
  const m = measureCard({ name: SAMPLE_NAME, layout });
  const a = m.name, b = m.qr;
  root.querySelector('#layout-warn').hidden = !(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
}

function clampQr() {
  const half = layout.qr.size / 2;
  layout.qr.x = Math.round(clamp(layout.qr.x, half, TEMPLATE_W - half));
  layout.qr.y = Math.round(clamp(layout.qr.y, half, TEMPLATE_H - half));
}

function toTemplate(e) {
  const r = canvas.getBoundingClientRect();
  const k = r.width / TEMPLATE_W;
  return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
}

const inside = (p, b, pad) => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;

function onDown(e) {
  if (!layout) return;
  const p = toTemplate(e);
  const m = measureCard({ name: SAMPLE_NAME, layout });
  // الاسم أولاً: صندوقه أصغر، فلا يبتلعه الرمز إن تقاربا.
  const target = inside(p, m.name, HIT_PAD / 2) ? 'name' : inside(p, m.qr, HIT_PAD) ? 'qr' : null;
  if (!target) return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* المؤشر الاصطناعي في الاختبار */ }
  drag = { target, id: e.pointerId, sx: p.x, sy: p.y, ox: layout[target].x, oy: layout[target].y };
  canvas.classList.add('is-dragging');
}

function onMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  e.preventDefault();
  const p = toTemplate(e);
  const el = layout[drag.target];
  el.x = Math.round(drag.ox + p.x - drag.sx);
  el.y = Math.round(drag.oy + p.y - drag.sy);
  if (drag.target === 'qr') clampQr();
  else {
    el.x = clamp(el.x, 20, TEMPLATE_W - 20);
    el.y = clamp(el.y, 20, TEMPLATE_H - 20);
  }
  changed();
}

function onUp(e) {
  if (!drag || e.pointerId !== drag.id) return;
  drag = null;
  canvas?.classList.remove('is-dragging');
}

async function onSave() {
  const btn = root.querySelector('#layout-save');
  btn.disabled = true;
  try {
    await ctx.api.saveLayout(layout);
    dirty = false;
    ctx.toast('تم حفظ التنسيق.');
  } catch (e) {
    ctx.toast(e.message, { error: true });
  }
  if (root) draw();
}

function onReset() {
  layout = clone(DEFAULT_LAYOUT);
  syncControls();
  changed();
  draw();
}
