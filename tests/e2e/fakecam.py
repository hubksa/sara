"""A camera the test controls: frames drawn on a canvas and handed to the page as its camera stream.

Unlike Chromium's looping fake device, the test decides exactly when a card enters or leaves the view,
so it can time detection from the moment the card appears and check what happens while it stays.
"""
import base64
import cv2

FAKE_CAMERA_JS = r"""
(() => {
  const W = __W__, H = __H__; // 1280x720 is what the scanner asks for; a phone held upright gives 720x1280
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  let img = null;
  const cam = window.__cam = { calls: [], shownAt: null, stream: null,
    show(url) { return new Promise((ok) => { const i = new Image(); i.onload = () => { img = i; paint(); cam.shownAt = performance.now(); ok(); }; i.src = url; }); },
    hide() { img = null; paint(); cam.shownAt = null; },
  };
  function paint() {
    g.fillStyle = '#7d7468'; g.fillRect(0, 0, W, H);  // a table top, no code in view
    if (img) { // fill the frame, keeping the image's proportions (cropped at the edges if needed)
      const k = Math.max(W / img.naturalWidth, H / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    }
  }
  paint();
  setInterval(paint, 33);
  navigator.mediaDevices.getUserMedia = async (c) => {
    cam.calls.push(JSON.parse(JSON.stringify(c)));
    if (!cam.stream) cam.stream = canvas.captureStream(30);
    return cam.stream.clone();
  };
})();
"""


def fake_camera(w=1280, h=720):
    return FAKE_CAMERA_JS.replace("__W__", str(w)).replace("__H__", str(h))


FAKE_CAMERA = fake_camera()


def data_url(img_bgr):
    ok, buf = cv2.imencode(".png", img_bgr)
    return "data:image/png;base64," + base64.b64encode(buf.tobytes()).decode()


def show(page, img_bgr):
    page.evaluate("u => __cam.show(u)", data_url(img_bgr))


def hide(page):
    page.evaluate("() => __cam.hide()")
