// قراءة رموز QR من الكاميرا الخلفية. BarcodeDetector حين يتوفر (أسرع، وأغلبه في أندرويد)، وjsQR بديلاً.
// بعد أول قراءة يتوقف حتى resume(). resume({ ignore }) يتجاهل البطاقة نفسها حتى تغيب عن الكاميرا.

// jsQR: المربع الأوسط من الصورة بثلاثة أحجام، الأصغر أولاً. التصغير الأكبر يمحو تشويش الإضاءة الضعيفة
// وهو الأسرع، والأكبر يقرأ البطاقة البعيدة. القياس على عشرات الرموز: tests/card/test_scan_conditions.py
const SIZES = [256, 360, 512];
const GAP_MS = 50;         // أقل فاصل بين محاولتين
const ABSENT_MS = 1500;    // غياب البطاقة المتجاهَلة هذه المدة يعيدها للقراءة
const NATIVE_FAILS = 3;    // أخطاء متتالية من BarcodeDetector قبل التحول إلى jsQR
const CAMERA_KEY = 'sara.camera';

export class CameraError extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind; // 'denied' | 'unavailable' | 'insecure'
  }
}

// ---------- الإضاءة الشديدة الضعف ----------
// في الظلام يضيق مدى سطوع الرمز حتى يقارب 24 درجة، وjsQR يعدّ كل مربع صغير مداه دون ذلك فاتحاً كله، فيختفي الرمز.
// تمديد السطوع وحده لا يفيد: يرفع التشويش فوق الحد نفسه فتمتلئ الورقة بنقاط زائفة. لذلك تُنعَّم الصورة
// (متوسط 3×3) ثم يُضاعف سطوعها: يتجاوز الرمز الحد ويبقى التشويش دونه. هذه محاولة ثانية فقط، حين تفشل الأولى
// والصورة معتمة، فلا أثر لها في الإضاءة العادية.
const DARK_RANGE = 64; // صورة مدى سطوعها (بين أدنى 1% وأعلى 1%) أضيق من هذا تُعدّ معتمة
const DARK_GAIN = 2;

// يعيد false إن لم تكن الصورة معتمة؛ وإلا يكتب فيها النسخة المنعَّمة المضاعفة السطوع.
function brightenDark(d, size, y, t) {
  const n = size * size;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    y[i] = (d[4 * i] * 54 + d[4 * i + 1] * 183 + d[4 * i + 2] * 19) / 256;
    hist[y[i] | 0]++;
  }
  const cut = n * 0.01;
  let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && (acc += hist[lo]) < cut) lo++;
  acc = 0;
  while (hi > 0 && (acc += hist[hi]) < cut) hi--;
  if (hi - lo >= DARK_RANGE) return false;
  for (let r = 0; r < size; r++) { // متوسط أفقي ثم رأسي، والحواف تكرر آخر بكسل
    const o = r * size;
    for (let x = 0; x < size; x++) t[o + x] = y[o + (x ? x - 1 : 0)] + y[o + x] + y[o + (x < size - 1 ? x + 1 : x)];
  }
  const k = DARK_GAIN / 9;
  for (let r = 0; r < size; r++) {
    const o = r * size, up = (r ? r - 1 : 0) * size, dn = (r < size - 1 ? r + 1 : r) * size;
    for (let x = 0; x < size; x++) {
      const i = 4 * (o + x);
      d[i] = d[i + 1] = d[i + 2] = (t[up + x] + t[o + x] + t[dn + x]) * k; // Uint8ClampedArray يقص فوق 255
    }
  }
  return true;
}

// ---------- القارئ ----------

function jsqrEngine() {
  const passes = SIZES.map((size) => {
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    return { size, g, y: new Float32Array(size * size), t: new Float32Array(size * size) };
  });
  const read = (img, size) => window.jsQR(img.data, size, size, { inversionAttempts: 'dontInvert' })?.data;
  return {
    name: 'jsqr',
    async detect(src) {
      const w = src.videoWidth || src.naturalWidth || src.width;
      const h = src.videoHeight || src.naturalHeight || src.height;
      if (!w || !h) return null;
      // المربع الأوسط: إطار المسح في منتصف الشاشة، ودقة أعلى للرمز من تصغير الصورة كلها.
      const side = Math.min(w, h);
      for (const { size, g, y, t } of passes) {
        if (size > side) break;
        g.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
        const img = g.getImageData(0, 0, size, size);
        const text = read(img, size) || (brightenDark(img.data, size, y, t) ? read(img, size) : null);
        if (text) return text;
      }
      return null;
    },
  };
}

async function nativeEngine() {
  try {
    if (!('BarcodeDetector' in window)) return null;
    if (!(await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) return null;
    const d = new window.BarcodeDetector({ formats: ['qr_code'] });
    return {
      name: 'native',
      async detect(src) {
        const codes = await d.detect(src);
        return codes.find((c) => c.rawValue)?.rawValue || null;
      },
    };
  } catch {
    return null;
  }
}

// يعيد قارئاً واحداً: الأصلي إن توفر، ويتحول إلى jsQR وحده إن تعطل الأصلي.
export async function createDetector() {
  const fallback = jsqrEngine();
  let engine = (await nativeEngine()) ?? fallback;
  let fails = 0;
  return {
    get engine() { return engine.name; },
    async detect(src) {
      try {
        const text = await engine.detect(src);
        fails = 0;
        return text;
      } catch (e) {
        if (engine === fallback || ++fails < NATIVE_FAILS) throw e;
        engine = fallback;
        return engine.detect(src);
      }
    },
  };
}

// ---------- الكاميرا ----------

const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 } };

async function getStream(video) {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...VIDEO, ...video } });
  } catch (e) {
    if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') throw new CameraError('denied');
    throw e;
  }
}

const caps = (track) => { try { return track.getCapabilities?.() ?? {}; } catch { return {}; } };
const focuses = (track) => caps(track).focusMode?.includes('continuous');
const stopAll = (s) => { for (const t of s.getTracks()) t.stop(); };

// الكاميرا الخلفية الافتراضية في بعض أجهزة أندرويد عدسة واسعة لا تركّز على البطاقة القريبة.
// إن لم تدعم التركيز المستمر وتوفرت كاميرا خلفية أخرى تدعمه، تُستخدم تلك وتُحفظ للمرات التالية.
async function pickBackCamera(stream) {
  const track = stream.getVideoTracks()[0];
  if (!caps(track).focusMode || focuses(track)) return stream; // آيفون (لا يعلن) أو كاميرا مناسبة
  const current = track.getSettings?.().deviceId;
  const others = (await navigator.mediaDevices.enumerateDevices())
    .filter((d) => d.kind === 'videoinput' && d.deviceId && d.deviceId !== current && /back|rear|environment|خلف/i.test(d.label));
  for (const d of others) {
    stopAll(stream); // أجهزة كثيرة لا تفتح كاميرتين معاً
    try {
      const s = await getStream({ deviceId: { exact: d.deviceId } });
      if (focuses(s.getVideoTracks()[0])) {
        try { localStorage.setItem(CAMERA_KEY, d.deviceId); } catch { /* تخزين غير متاح */ }
        return s;
      }
      stopAll(s);
    } catch (e) {
      if (e instanceof CameraError) throw e;
    }
    stream = await getStream({ facingMode: { ideal: 'environment' } });
  }
  return stream;
}

async function openCamera() {
  let saved = null;
  try { saved = localStorage.getItem(CAMERA_KEY); } catch { /* تخزين غير متاح */ }
  if (saved) {
    try { return await getStream({ deviceId: { exact: saved } }); } catch (e) {
      if (e instanceof CameraError) throw e;
      try { localStorage.removeItem(CAMERA_KEY); } catch { /* تخزين غير متاح */ }
    }
  }
  return pickBackCamera(await getStream({ facingMode: { ideal: 'environment' } }));
}

// تركيز وتعريض تلقائيان مستمران حيث يدعمهما الجهاز (لا أثر لهما حيث لا يدعمهما).
async function tuneTrack(track) {
  const c = caps(track);
  const advanced = [];
  if (c.focusMode?.includes('continuous')) advanced.push({ focusMode: 'continuous' });
  if (c.exposureMode?.includes('continuous')) advanced.push({ exposureMode: 'continuous' });
  if (c.whiteBalanceMode?.includes('continuous')) advanced.push({ whiteBalanceMode: 'continuous' });
  if (advanced.length) await track.applyConstraints({ advanced }).catch(() => {});
}

// onText(text, { engine, decodeMs, frames, at }): زمن فك الإطار الناجح، وعدد المحاولات منذ الاستئناف.
export async function startScanner(video, onText) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new CameraError('insecure');
  let stream;
  try {
    stream = await openCamera();
  } catch (e) {
    throw e instanceof CameraError ? e : new CameraError('unavailable');
  }
  const track = stream.getVideoTracks()[0];
  await tuneTrack(track);

  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  await video.play().catch(() => {});

  const detector = await createDetector();
  let paused = false;
  let stopped = false;
  let ignore = null;  // { text, seen }
  let frames = 0;
  let timer = 0;

  const later = () => { if (!stopped) timer = setTimeout(tick, GAP_MS); };

  async function tick() {
    if (stopped) return;
    if (paused || video.readyState < 2 || !video.videoWidth) { later(); return; }
    const t0 = performance.now();
    let text = null;
    try { text = await detector.detect(video); } catch { /* إطار تالف أو قارئ متعثر: المحاولة التالية */ }
    const t1 = performance.now();
    if (stopped) return;
    frames++;
    if (paused) { later(); return; }
    if (text && ignore && text === ignore.text) {
      ignore.seen = t1;
    } else if (text) {
      ignore = null;
      paused = true;
      onText(text, { engine: detector.engine, decodeMs: t1 - t0, frames, at: t1 });
    } else if (ignore && t1 - ignore.seen > ABSENT_MS) {
      ignore = null;
    }
    later();
  }
  later();

  return {
    pause() { paused = true; },
    resume({ ignore: text } = {}) {
      ignore = text ? { text, seen: performance.now() } : null;
      frames = 0;
      paused = false;
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      stopAll(stream);
      video.srcObject = null;
    },
  };
}
