"""Helpers for decoding the card's QR after WhatsApp-like resizing and JPEG compression (the card itself is tested in test_entry_template.py)."""
import base64, secrets
import cv2, numpy as np


def new_token():
    return base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("=")


def data_url_to_img(url):
    raw = base64.b64decode(url.split(",", 1)[1])
    return cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)


def compress(img, long_side, q):
    h, w = img.shape[:2]
    s = min(1.0, long_side / max(h, w))
    small = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, q])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR), "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()


def decode_cv(img):
    """An independent decoder (OpenCV): either of its two QR detectors."""
    for det in (cv2.QRCodeDetector(), cv2.QRCodeDetectorAruco()):
        text = det.detectAndDecode(img)[0]
        if text:
            return text
    return None


LINK = "HTTPS://HUBKSA.GITHUB.IO/sara#"


def test_card_code_is_the_link(page):
    t = new_token()
    assert page.evaluate("t => cardTest.api.qrText(t)", t) == LINK + t
