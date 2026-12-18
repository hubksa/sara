// رسم بطاقة الدعوة: القالب الأصلي + اسم المدعوة + رمز QR.
// كل الإحداثيات بوحدات القالب (908×1280)، والرسم الفعلي بمضاعف scale.

export const TEMPLATE_W = 908;
export const TEMPLATE_H = 1280;
const PREFIX = 'SARA:';
const TOKEN_RE = /^SARA:([A-Za-z0-9_-]{22})$/;
const FONT_FAMILY = 'SaraCard';
const NAME_MAX_WIDTH = 740;
const NAME_MIN_SIZE = 18;

// مواضع المراكز. حجم الرمز يشمل الهامش الهادئ (4 وحدات من كل جهة).
export const DEFAULT_LAYOUT = Object.freeze({
  name: Object.freeze({ x: 454, y: 436, size: 38, color: '#440301' }),
  qr: Object.freeze({ x: 454, y: 562, size: 200 }),
});

export const qrPayload = (token) => PREFIX + token;

export function parsePayload(text) {
  const m = TOKEN_RE.exec(String(text ?? '').trim());
  return m ? m[1] : null;
}

let templatePromise = null;
export function loadTemplate() {
  if (!templatePromise) {
    const font = new FontFace(FONT_FAMILY, `url(${new URL('../fonts/Tajawal-Bold.ttf', import.meta.url)})`, { weight: '700' });
    const img = new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('تعذر تحميل صورة الدعوة'));
      i.src = new URL('../assets/invitation-template.png', import.meta.url).href;
    });
    templatePromise = Promise.all([font.load().then((f) => document.fonts.add(f)), img])
      .then(([, i]) => i)
      .catch((e) => { templatePromise = null; throw e; });
  }
  return templatePromise;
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

function qrModules(payload) {
  const qr = window.qrcode(0, 'Q');
  qr.addData(payload, 'Byte');
  qr.make();
  return qr;
}

// عدد وحدات الرمز ثابت لأن طول المحتوى ثابت (27 بايت).
function getModuleCount() {
  if (moduleCount === null) moduleCount = qrModules(PREFIX + 'A'.repeat(22)).getModuleCount();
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

function nameBox(ctx, name, nl, size) {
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
export function measureCard({ name, layout }) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const fontSize = fitNameSize(measureCtx, name, layout.name.size);
  const g = qrGeometry(layout.qr, 1);
  return {
    fontSize,
    name: nameBox(measureCtx, name, layout.name, fontSize),
    qr: { x: g.left, y: g.top, w: g.side, h: g.side },
  };
}

export function renderCard({ name, token, layout, template, scale = 2 }) {
  const canvas = document.createElement('canvas');
  canvas.width = TEMPLATE_W * scale;
  canvas.height = TEMPLATE_H * scale;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(template, 0, 0, canvas.width, canvas.height);

  // الاسم
  const size = fitNameSize(ctx, name, layout.name.size);
  ctx.font = fontAt(size * scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.fillStyle = layout.name.color;
  ctx.fillText(name, layout.name.x * scale, layout.name.y * scale);

  // الرمز: الوحدات الداكنة فقط، والفاتحة تبقى خلفية البطاقة نفسها.
  if (token) {
    const qr = qrModules(qrPayload(token));
    const n = qr.getModuleCount();
    const g = qrGeometry(layout.qr, scale);
    ctx.fillStyle = layout.name.color;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) ctx.fillRect(g.left + (c + 4) * g.unit, g.top + (r + 4) * g.unit, g.unit, g.unit);
      }
    }
  }
  return canvas;
}

export function cardBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('تعذر حفظ الصورة'))), 'image/jpeg', 0.92);
  });
}
