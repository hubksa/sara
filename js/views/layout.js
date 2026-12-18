// تنسيق البطاقة لكل قالب: سحب الاسم والرمز، حجم الخط ولونه، حجم الرمز، حفظ للبطاقات التالية.
import { h, confirmDialog } from '../ui.js';
import { TEMPLATES, loadTemplate, renderCard, measureCard } from '../card.js';

const SAMPLE_NAME = 'اسم المدعوة';
const SAMPLE_TOKEN = 'A'.repeat(22); // للمعاينة فقط، ليس رمز دعوة
// حدود حجم الرمز لكل قالب في card.js (qrMin/qrMax): الأول أصغر حجم نجح بعد ضغط الواتساب 140،
// والثاني داخل إطار الرمز المرسوم في الصورة.
const HIT_PAD = 14;
const NUDGE = 4;

let ctx, root, canvas, template, layout, dirty = false, drag = null, frame = 0, target = 'name';
let tpl = 'classic', T = TEMPLATES.classic, loadSeq = 0;

const clone = (l) => JSON.parse(JSON.stringify(l));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export async function mount(el, c) {
  ctx = c; root = el;
  T = TEMPLATES[tpl];
  canvas = h('canvas', { id: 'layout-canvas', class: 'layout-canvas', width: T.w, height: T.h, tabindex: 0,
    role: 'img', 'aria-label': 'معاينة البطاقة. مفاتيح الأسهم تحرّك العنصر المحدد.' });
  const pick = (key, label) => h('button', { type: 'button', id: `move-${key}`, class: 'seg', 'aria-pressed': String(key === target), text: label, onclick: () => setTarget(key) });
  const arrow = (id, label, dx, dy) => h('button', { type: 'button', id, class: 'btn btn-small', 'aria-label': label, text: label, onclick: () => nudge(dx, dy) });
  const nameSize = h('input', { id: 'name-size', type: 'range', min: 18, max: 72, step: 1 });
  const nameColor = h('input', { id: 'name-color', type: 'color' });
  const qrSize = h('input', { id: 'qr-size', type: 'range', min: T.qrMin, max: T.qrMax, step: T.qrStep });
  const tplPicker = h('div', { class: 'field' },
    h('span', { class: 'field-label', id: 'layout-tpl-label', text: 'القالب' }),
    h('div', { id: 'layout-tpl', class: 'segs', role: 'group', 'aria-labelledby': 'layout-tpl-label' },
      ...Object.values(TEMPLATES).map((t) => h('button', { type: 'button', class: 'seg', 'data-tpl': t.id,
        'aria-pressed': String(t.id === tpl), text: t.label, onclick: () => switchTemplate(t.id) }))));
  const save = h('button', { id: 'layout-save', type: 'button', class: 'btn btn-primary', disabled: true, text: 'حفظ التنسيق', onclick: onSave });
  const reset = h('button', { id: 'layout-reset', type: 'button', class: 'btn btn-quiet', text: 'استعادة الافتراضي', onclick: onReset });

  nameSize.addEventListener('input', () => { layout.name.size = Number(nameSize.value); changed(); });
  nameColor.addEventListener('input', () => { layout.name.color = nameColor.value; changed(); });
  qrSize.addEventListener('input', () => { layout.qr.size = Number(qrSize.value); clampQr(); changed(); });

  root.append(h('div', { class: 'layout' },
    h('div', { class: 'layout-stage' }, canvas),
    h('div', { class: 'layout-controls' },
      h('h1', { class: 'screen-title', text: 'تنسيق البطاقة' }),
      h('p', { class: 'hint', text: 'يمكن سحب الاسم والرمز بالإصبع أو الفأرة لتغيير موضعهما. لكل قالب تنسيقه، ويُطبَّق المحفوظ على كل بطاقة تُعرض بعده.' }),
      tplPicker,
      h('div', { class: 'field' },
        h('span', { class: 'field-label', id: 'move-label', text: 'تحريك دقيق' }),
        h('div', { class: 'move-row' },
          h('div', { class: 'segs', role: 'group', 'aria-labelledby': 'move-label' }, pick('name', 'الاسم'), pick('qr', 'الرمز')),
          h('div', { class: 'nudges' },
            arrow('nudge-up', 'أعلى', 0, -NUDGE), arrow('nudge-down', 'أسفل', 0, NUDGE),
            arrow('nudge-right', 'يمين', NUDGE, 0), arrow('nudge-left', 'يسار', -NUDGE, 0)))),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'حجم خط الاسم ', h('output', { id: 'name-size-out' })), nameSize),
      h('label', { class: 'field field-inline' }, h('span', { class: 'field-label', text: 'لون الاسم والرمز' }), nameColor),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'حجم الرمز ', h('output', { id: 'qr-size-out' })), qrSize),
      h('p', { id: 'layout-warn', class: 'form-error', role: 'alert', hidden: true, text: 'الاسم يتداخل مع الرمز. يُرجى إبعادهما حتى يبقى الرمز قابلاً للمسح.' }),
      h('div', { class: 'layout-actions' }, save, reset))));

  window.addEventListener('beforeunload', onBeforeUnload);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE], ArrowRight: [NUDGE, 0], ArrowLeft: [-NUDGE, 0] }[e.key];
    if (!d) return;
    e.preventDefault();
    nudge(...d);
  });

  await load(tpl);
}

// يحمّل صورة القالب وتنسيقه المحفوظ ويعرضهما.
async function load(id) {
  const mine = canvas;
  const my = ++loadSeq;
  let loaded;
  try {
    loaded = await Promise.all([loadTemplate(id), ctx.api.getLayout(id)]);
  } catch (e) {
    ctx.toast(e.message, { error: true });
    return;
  }
  if (canvas !== mine || my !== loadSeq) return; // الشاشة أو القالب تغيّر أثناء التحميل
  tpl = id;
  T = TEMPLATES[id];
  [template, layout] = loaded;
  layout = clone(layout);
  dirty = false;
  canvas.width = T.w;
  canvas.height = T.h;
  canvas.dataset.tpl = id;
  canvas.setAttribute('aria-label', `معاينة ${T.label}. مفاتيح الأسهم تحرّك العنصر المحدد.`);
  const qrSize = root.querySelector('#qr-size');
  qrSize.min = T.qrMin; qrSize.max = T.qrMax; qrSize.step = T.qrStep;
  for (const b of root.querySelectorAll('#layout-tpl .seg')) b.setAttribute('aria-pressed', String(b.dataset.tpl === id));
  syncControls();
  draw();
}

async function switchTemplate(id) {
  if (!root || (id === tpl && canvas.dataset.tpl === id)) return;
  if (!(await beforeLeave())) return;
  await load(id);
}

// يُستدعى قبل مغادرة الشاشة: تنبيه عند وجود تعديلات غير محفوظة
export async function beforeLeave() {
  if (!dirty) return true;
  return confirmDialog({
    title: 'التنسيق لم يُحفظ',
    body: 'عند المغادرة الآن تضيع التعديلات، وتبقى البطاقات بالتنسيق المحفوظ سابقاً.',
    confirmText: 'مغادرة دون حفظ', danger: true,
  });
}

function onBeforeUnload(e) {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
}

function setTarget(key) {
  target = key;
  for (const k of ['name', 'qr']) root.querySelector(`#move-${k}`).setAttribute('aria-pressed', String(k === key));
}

function nudge(dx, dy) {
  if (!layout) return;
  const el = layout[target];
  el.x += dx; el.y += dy;
  if (target === 'qr') clampQr();
  else { el.x = clamp(el.x, 20, T.w - 20); el.y = clamp(el.y, 20, T.h - 20); }
  changed();
}

export function unmount() {
  window.removeEventListener('beforeunload', onBeforeUnload);
  cancelAnimationFrame(frame);
  root = canvas = null; drag = null; dirty = false;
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
  const card = renderCard({ name: SAMPLE_NAME, token: SAMPLE_TOKEN, layout, template, tpl, scale: 1 });
  canvas.getContext('2d').drawImage(card, 0, 0);
  canvas.dataset.layout = JSON.stringify(layout);
  root.querySelector('#name-size-out').textContent = layout.name.size;
  root.querySelector('#qr-size-out').textContent = layout.qr.size;
  root.querySelector('#layout-save').disabled = !dirty;
  const m = measureCard({ name: SAMPLE_NAME, layout, tpl });
  const a = m.name, b = m.qr;
  root.querySelector('#layout-warn').hidden = !(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h);
}

function clampQr() {
  const half = layout.qr.size / 2;
  layout.qr.x = Math.round(clamp(layout.qr.x, half, T.w - half));
  layout.qr.y = Math.round(clamp(layout.qr.y, half, T.h - half));
}

function toTemplate(e) {
  const r = canvas.getBoundingClientRect();
  const k = r.width / T.w;
  return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
}

const inside = (p, b, pad) => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;

function onDown(e) {
  if (!layout) return;
  const p = toTemplate(e);
  const m = measureCard({ name: SAMPLE_NAME, layout, tpl });
  // الاسم أولاً: صندوقه أصغر، فلا يبتلعه الرمز إن تقاربا.
  const target = inside(p, m.name, HIT_PAD / 2) ? 'name' : inside(p, m.qr, HIT_PAD) ? 'qr' : null;
  if (!target) return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* المؤشر الاصطناعي في الاختبار */ }
  setTarget(target);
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
    el.x = clamp(el.x, 20, T.w - 20);
    el.y = clamp(el.y, 20, T.h - 20);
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
    await ctx.api.saveLayout(layout, tpl);
    dirty = false;
    ctx.toast('تم حفظ التنسيق.');
  } catch (e) {
    ctx.toast(e.message, { error: true });
  }
  if (root) draw();
}

function onReset() {
  layout = clone(T.layout);
  syncControls();
  changed();
  draw();
}
