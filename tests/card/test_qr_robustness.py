"""The QR on the final card must decode after WhatsApp-like resizing and JPEG compression."""
import base64, secrets
import cv2, numpy as np
import pytest

NAMES = ["سارة", "نورة بنت عبدالله بن محمد آل سعود القحطاني", "رَيْمَا الشَّهْرِي"]
# (long side px, JPEG quality); None = the exported file itself
MUST_PASS = [None, (1600, 80), (1280, 70), (1024, 60)]
REPORT_ONLY = [(800, 50)]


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
    text, _, _ = cv2.QRCodeDetector().detectAndDecode(img)
    return text or None


def test_payload_roundtrip(page):
    t = new_token()
    assert page.evaluate("t => cardTest.api.qrPayload(t)", t) == "SARA:" + t
    assert page.evaluate("t => cardTest.api.parsePayload('SARA:' + t)", t) == t
    for bad in ["https://example.com", "SARA:short", "sara:" + t, "SARA:" + t + "x", "", "SARA:" + t[:-1] + "+"]:
        assert page.evaluate("s => cardTest.api.parsePayload(s)", bad) is None, bad


@pytest.mark.parametrize("name", NAMES)
def test_qr_survives_compression(page, name):
    token = new_token()
    want = "SARA:" + token
    out = page.evaluate("([n, t]) => cardTest.render(n, t)", [name, token])
    assert out["type"] == "image/jpeg"
    assert (out["width"], out["height"]) == (1816, 2560)
    base = data_url_to_img(out["jpeg"])
    for v in MUST_PASS + REPORT_ONLY:
        if v is None:
            img, url = base, out["jpeg"]
        else:
            img, url = compress(base, *v)
        got_cv = decode_cv(img)
        got_js = page.evaluate("u => cardTest.decode(u)", url)
        label = f"{name[:10]} {v}"
        if v in REPORT_ONLY:
            print(f"[report] {label}: cv={got_cv == want} js={got_js == want}")
            continue
        assert got_cv == want, f"OpenCV failed at {label}: {got_cv!r}"
        assert got_js == want, f"jsQR failed at {label}: {got_js!r}"
