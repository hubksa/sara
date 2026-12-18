// قراءة رموز QR من الكاميرا الخلفية بـ jsQR. بعد أول قراءة يتوقف حتى resume().

const SAMPLE_WIDTH = 640;
const INTERVAL_MS = 120;

export class CameraError extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind; // 'denied' | 'unavailable' | 'insecure'
  }
}

export async function startScanner(video, onText) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new CameraError('insecure');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (e) {
    throw new CameraError(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'unavailable');
  }

  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  await video.play().catch(() => {});

  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true });
  let paused = false;
  let stopped = false;
  let last = 0;
  let raf = 0;

  const tick = (now) => {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    if (paused || now - last < INTERVAL_MS || video.readyState < 2 || !video.videoWidth) return;
    last = now;
    const k = Math.min(1, SAMPLE_WIDTH / video.videoWidth);
    const w = Math.round(video.videoWidth * k);
    const h = Math.round(video.videoHeight * k);
    if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
    g.drawImage(video, 0, 0, w, h);
    const img = g.getImageData(0, 0, w, h);
    const code = window.jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
    if (code?.data) {
      paused = true;
      onText(code.data);
    }
  };
  raf = requestAnimationFrame(tick);

  return {
    pause() { paused = true; },
    resume() { paused = false; },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      for (const t of stream.getTracks()) t.stop();
      video.srcObject = null;
    },
  };
}
