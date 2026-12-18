"""Turn an image into a looping fake-camera video (Y4M) for Chromium's fake capture device."""
import cv2, numpy as np

W, H = 640, 480


def frame_from_card(card_bgr, cx, cy, crop_w=640, crop_h=480):
    """Crop the card around (cx, cy) like a phone held over the QR."""
    h, w = card_bgr.shape[:2]
    x0 = int(min(max(cx - crop_w // 2, 0), w - crop_w))
    y0 = int(min(max(cy - crop_h // 2, 0), h - crop_h))
    crop = card_bgr[y0:y0 + crop_h, x0:x0 + crop_w]
    return cv2.resize(crop, (W, H), interpolation=cv2.INTER_AREA)


def qr_frame(text):
    """A plain QR (for foreign codes) on a light background."""
    qr = cv2.QRCodeEncoder.create().encode(text)
    qr = cv2.resize(qr, (300, 300), interpolation=cv2.INTER_NEAREST)
    canvas = np.full((H, W, 3), 235, np.uint8)
    canvas[90:390, 170:470] = cv2.cvtColor(qr, cv2.COLOR_GRAY2BGR)
    return canvas


def write_y4m(frame_bgr, out_path, seconds=2, fps=10):
    yuv = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2YUV_I420).tobytes()
    with open(out_path, "wb") as f:
        f.write(f"YUV4MPEG2 W{W} H{H} F{fps}:1 Ip A1:1 C420jpeg\n".encode())
        for _ in range(seconds * fps):
            f.write(b"FRAME\n")
            f.write(yuv)
    return out_path
