"""Simulated phone-camera frames of a card, under the conditions met at the door.

Each frame is 1280x720 (what the scanner asks the camera for): the card is placed with its QR near the
middle, slightly rotated and tilted, then light, blur and sensor noise are applied. Randomness comes from
the given generator so a run can be repeated.
"""
import cv2, numpy as np

W, H = 1280, 720

# name: (brightness, contrast, noise sigma, blur sigma, QR side in the frame px)
CONDITIONS = {
    "normal": (1.00, 1.00, 3, 0.8, 300),
    "low-1": (0.45, 0.90, 6, 1.0, 300),    # dim hall
    "low-2": (0.25, 0.80, 9, 1.3, 300),    # dark corner
    "low-3": (0.14, 0.70, 12, 1.6, 300),   # very dark
    "low-4": (0.09, 0.65, 14, 1.8, 300),   # darker still: reported only, the limit
    "far": (1.00, 1.00, 3, 0.8, 170),      # card held further away
    "screen": (1.00, 1.00, 4, 1.0, 300),   # card shown on another phone's screen
    "whatsapp": (1.00, 1.00, 3, 0.8, 300), # card received through WhatsApp, then shown
}


def jpeg(img, q):
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, q])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)


def whatsapp(card, long_side=1600, q=70):
    h, w = card.shape[:2]
    s = min(1.0, long_side / max(h, w))
    small = cv2.resize(card, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA) if s < 1 else card
    return jpeg(small, q), s


def on_screen(card, rng):
    """The card as it looks on a phone screen: screen resolution, pixel grid, extra brightness, glare."""
    h, w = card.shape[:2]
    sw = 1170  # a phone screen's width in pixels, card shown full width
    s = sw / w
    img = cv2.resize(card, (sw, round(h * s)), interpolation=cv2.INTER_AREA).astype(np.float32)
    grid = np.ones_like(img)
    grid[:, 0::3, 0] *= 0.82; grid[:, 1::3, 1] *= 0.82; grid[:, 2::3, 2] *= 0.82  # RGB sub-pixels
    grid[0::3, :, :] *= 0.9                                                      # pixel rows
    img = img * grid
    img = 255 * (img / 255) ** 0.85 + 12                                         # screens glow
    yy, xx = np.mgrid[0:img.shape[0], 0:img.shape[1]]
    cx, cy = rng.uniform(0.2, 0.8) * img.shape[1], rng.uniform(0.2, 0.8) * img.shape[0]
    glare = np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * (0.25 * img.shape[1]) ** 2)))
    img = img + 70 * glare[..., None]                                            # a reflection
    return np.clip(img, 0, 255).astype(np.uint8), s


def frame(card, qr_center, qr_side, condition, rng):
    """One camera frame of the card with its QR (center/side in card pixels) under a condition."""
    bright, contrast, noise, blur, target = CONDITIONS[condition]
    cx, cy = qr_center
    if condition == "whatsapp":
        card, s = whatsapp(card, 1600 if max(card.shape[:2]) > 1600 else max(card.shape[:2]), 70)
        cx, cy, qr_side = cx * s, cy * s, qr_side * s
    elif condition == "screen":
        card, s = on_screen(jpeg(card, 75), rng)
        cx, cy, qr_side = cx * s, cy * s, qr_side * s
    k = target * rng.uniform(0.9, 1.1) / qr_side
    angle = rng.uniform(-8, 8)
    m = cv2.getRotationMatrix2D((cx, cy), angle, k)
    m[0, 2] += W / 2 - cx + rng.uniform(-50, 50)
    m[1, 2] += H / 2 - cy + rng.uniform(-30, 30)
    img = cv2.warpAffine(card, m, (W, H), flags=cv2.INTER_LINEAR, borderValue=(104, 116, 125))
    # a slight tilt of the phone
    d = rng.uniform(-0.04, 0.04, size=(4, 2)) * [W, H]
    src = np.float32([[0, 0], [W, 0], [W, H], [0, H]])
    img = cv2.warpPerspective(img, cv2.getPerspectiveTransform(src, np.float32(src + d)), (W, H), borderValue=(104, 116, 125))
    img = cv2.GaussianBlur(img, (0, 0), blur)
    f = img.astype(np.float32)
    f = (f - 128) * contrast + 128
    f = f * bright
    f = f + rng.normal(0, noise, f.shape)
    return np.clip(f, 0, 255).astype(np.uint8)
