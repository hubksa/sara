// رسم البطاقة: صورة القالب + اسم المدعوة + رمز QR (+ نصوص ثابتة للقالب).
// كل الإحداثيات بوحدات صورة القالب، والرسم الفعلي بمضاعف scale.

import { qrSegments } from './payload.js';
export { qrText, parsePayload } from './payload.js';

export const TEMPLATE_W = 908;
export const TEMPLATE_H = 1280;
const FONT_FAMILY = 'SaraCard';
const NAME_MAX_WIDTH = 740;
const NAME_MIN_SIZE = 18;
// لون الرمز ثابت في القالبين: عنابي البطاقة (#440301) بدرجة أغمق، لأعلى تباين في الإضاءة الضعيفة
// (16:1 تقريباً على خلفية الرمز)، ولا يتبع لون الاسم حتى لا يضعف الرمز إن اختير للاسم لون فاتح.
export const QR_INK = '#1E0302';

// مواضع المراكز. حجم الرمز يشمل الهامش الهادئ (4 وحدات من كل جهة).
export const DEFAULT_LAYOUT = Object.freeze({
  name: Object.freeze({ x: 454, y: 436, size: 38, color: '#440301' }),
  qr: Object.freeze({ x: 454, y: 562, size: 200 }),
});

// القوالب. الرمز نفسه للمدعوة في كل القوالب، فالحضور واحد مهما كانت البطاقة.
export const TEMPLATES = Object.freeze({
  classic: Object.freeze({
    id: 'classic', label: 'بطاقة الدعوة',
    src: '../assets/invitation-template.png', w: TEMPLATE_W, h: TEMPLATE_H,
    scale: 2, mime: 'image/jpeg', quality: 0.92, ext: 'jpg', filePrefix: 'دعوة',
    nameMaxWidth: NAME_MAX_WIDTH, qrMin: 160, qrMax: 320, qrStep: 2,
    layout: DEFAULT_LAYOUT, texts: Object.freeze([]),
  }),
  // «بطاقة دخول»: تُصدَّر بأبعاد الصورة الأصلية (800×1225) وبصيغة PNG دون ضغط.
  // المواضع مقيسة من الصورة: خانة الاسم 92–588 × 651–726، وإطار الرمز من الداخل 292–489 × 895–1080.
  // الرمز 164 = (33 وحدة + هامش 4 من كل جهة) × 4 بكسل، وهو أكبر ما يتسع له الإطار بوحدات صحيحة.
  entry: Object.freeze({
    id: 'entry', label: 'بطاقة دخول',
    src: '../assets/entry-pass-template.jpg', w: 800, h: 1225,
    scale: 1, mime: 'image/png', ext: 'png', filePrefix: 'بطاقة دخول',
    nameMaxWidth: 440, qrMin: 164, qrMax: 197, qrStep: 1,
    layout: Object.freeze({
      name: Object.freeze({ x: 340, y: 689, size: 34, color: '#6E3A36' }),
      qr: Object.freeze({ x: 390, y: 988, size: 164 }),
    }),
    texts: Object.freeze([
      Object.freeze({ text: '25 ديسمبر 2026', x: 163, y: 1160, size: 22, color: '#816059' }),
    ]),
  }),
});

const tplOf = (id) => TEMPLATES[id] ?? TEMPLATES.classic;

let fontPromise = null;
function loadFont() {
  if (!fontPromise) {
    const font = new FontFace(FONT_FAMILY, `url(${new URL('../fonts/Tajawal-Bold.ttf', import.meta.url)})`, { weight: '700' });
    fontPromise = font.load().then((f) => { document.fonts.add(f); }).catch((e) => { fontPromise = null; throw e; });
  }
  return fontPromise;
}

const templatePromises = {};
export function loadTemplate(id = 'classic') {
  const t = tplOf(id);
  if (!templatePromises[t.id]) {
    const img = new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('تعذر تحميل صورة البطاقة'));
      i.src = new URL(t.src, import.meta.url).href;
    });
    templatePromises[t.id] = Promise.all([loadFont(), img])
      .then(([, i]) => i)
      .catch((e) => { delete templatePromises[t.id]; throw e; });
  }
  return templatePromises[t.id];
}

const fontAt = (size) => `700 ${size}px ${FONT_FAMILY}`;

export function fitNameSize(ctx, name, size, maxWidth = NAME_MAX_WIDTH) {
  let s = size;
  ctx.font = fontAt(s);
  while (s > NAME_MIN_SIZE && ctx.measureText(name).width > maxWidth) {
    s -= 1;
    ctx.font = fontAt(s);
  }
  return s;
}

let measureCtx = null;
let moduleCount = null;

function qrModules(token) {
  const qr = window.qrcode(0, 'Q');
  for (const [data, mode] of qrSegments(token)) qr.addData(data, mode);
  qr.make();
  return qr;
}

// عدد وحدات الرمز ثابت لأن طول المحتوى ثابت.
function getModuleCount() {
  if (moduleCount === null) moduleCount = qrModules('A'.repeat(22)).getModuleCount();
  return moduleCount;
}

// موضع الرمز بالبكسل الفعلي: وحدة بعرض صحيح ليبقى الرمز حاداً.
function qrGeometry(qrLayout, scale) {
  const total = getModuleCount() + 8;
  const unit = Math.max(1, Math.floor((qrLayout.size * scale) / total));
  const side = unit * total;
  const left = Math.round(qrLayout.x * scale - side / 2);
  const top = Math.round(qrLayout.y * scale - side / 2);
  return { unit, side, left, top };
}

function textBox(ctx, name, nl, size) {
  ctx.font = fontAt(size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  const m = ctx.measureText(name);
  return {
    x: nl.x - m.actualBoundingBoxLeft,
    y: nl.y - m.actualBoundingBoxAscent,
    w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
    h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
  };
}

// الصناديق بوحدات القالب، تُستخدم للاختبار ولسحب العناصر في شاشة التنسيق.
export function measureCard({ name, layout, tpl = 'classic' }) {
  const t = tplOf(tpl);
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const fontSize = fitNameSize(measureCtx, name, layout.name.size, t.nameMaxWidth);
  const g = qrGeometry(layout.qr, 1);
  return {
    fontSize,
    name: textBox(measureCtx, name, layout.name, fontSize),
    qr: { x: g.left, y: g.top, w: g.side, h: g.side },
    texts: t.texts.map((x) => textBox(measureCtx, x.text, x, x.size)),
  };
}

export function renderCard({ name, token, layout, template, tpl = 'classic', scale = tplOf(tpl).scale }) {
  const t = tplOf(tpl);
  const canvas = document.createElement('canvas');
  canvas.width = t.w * scale;
  canvas.height = t.h * scale;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(template, 0, 0, canvas.width, canvas.height);

  // نصوص القالب الثابتة (مثل تاريخ اللقاء)
  for (const x of t.texts) {
    ctx.font = fontAt(x.size * scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.fillStyle = x.color;
    ctx.fillText(x.text, x.x * scale, x.y * scale);
  }

  // الاسم
  const size = fitNameSize(ctx, name, layout.name.size, t.nameMaxWidth);
  ctx.font = fontAt(size * scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillStyle = layout.name.color;
  ctx.fillText(name, layout.name.x * scale, layout.name.y * scale);

  // الرمز: الوحدات الداكنة فقط، والفاتحة تبقى خلفية البطاقة نفسها.
  if (token) {
    const qr = qrModules(token);
    const n = qr.getModuleCount();
    const g = qrGeometry(layout.qr, scale);
    ctx.fillStyle = QR_INK;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) ctx.fillRect(g.left + (c + 4) * g.unit, g.top + (r + 4) * g.unit, g.unit, g.unit);
      }
    }
  }
  return canvas;
}

export function cardBlob(canvas, tpl = 'classic') {
  const t = tplOf(tpl);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('تعذر حفظ الصورة'))), t.mime, t.quality);
  });
}

export function cardFileName(name, tpl = 'classic') {
  const t = tplOf(tpl);
  return `${t.filePrefix}-${name.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${t.ext}`;
}
