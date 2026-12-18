"""Read the card image shown in the page and decode its QR with OpenCV."""
import base64
import cv2, numpy as np


def preview_bytes(page, selector="#card-preview"):
    url = page.evaluate("""async (sel) => {
        const img = document.querySelector(sel);
        const b = await (await fetch(img.src)).blob();
        return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
    }""", selector)
    return base64.b64decode(url.split(",", 1)[1])


def decode_bytes(raw):
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    text, _, _ = cv2.QRCodeDetector().detectAndDecode(img)
    return text or None
