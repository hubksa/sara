"""Second template «بطاقة دخول»: exact placement, original pixels kept, readable QR; first template unchanged."""
import base64
import pytest
from test_qr_robustness import new_token, data_url_to_img, compress, decode_cv

# Measured on assets/entry-pass-template.jpg (800×1225): inner edges of the drawn frames.
NAME_FIELD = (95, 654, 585, 723)    # x0, y0, x1, y1 inside the rounded name field
QR_FRAME = (292, 895, 489, 1080)    # inside the square frame lines
DATE_AREA = (66, 1135, 262, 1190)   # under the «تاريخ اللقاء» line, above the card edge
NAMES = ["سارة", "نورة بنت عبدالله بن محمد آل سعود القحطاني", "رَيْمَا الشَّهْرِي"]


def inside(box, area):
    return box["x"] >= area[0] and box["y"] >= area[1] and box["x"] + box["w"] <= area[2] and box["y"] + box["h"] <= area[3]


def test_templates_are_listed_with_labels(page):
    t = page.evaluate("Object.fromEntries(Object.entries(cardTest.api.TEMPLATES).map(([k, v]) => [k, [v.label, v.w, v.h]]))")
    assert t["classic"] == ["بطاقة الدعوة", 908, 1280]
    assert t["entry"] == ["بطاقة دخول", 800, 1225]


@pytest.mark.parametrize("name", NAMES)
def test_entry_name_qr_and_date_sit_in_their_places(page, name):
    m = page.evaluate("n => cardTest.api.measureCard({ name: n, layout: cardTest.api.TEMPLATES.entry.layout, tpl: 'entry' })", name)
    assert inside(m["name"], NAME_FIELD), m["name"]
    assert inside(m["qr"], QR_FRAME), m["qr"]
    assert len(m["texts"]) == 1 and inside(m["texts"][0], DATE_AREA), m["texts"]
    q = m["qr"]  # centred in the frame to within 2px
    assert abs(q["x"] + q["w"] / 2 - (QR_FRAME[0] + QR_FRAME[2]) / 2) <= 2
    assert abs(q["y"] + q["h"] / 2 - (QR_FRAME[1] + QR_FRAME[3]) / 2) <= 2


def test_entry_date_text(page):
    assert page.evaluate("cardTest.api.TEMPLATES.entry.texts.map(t => t.text)") == ["25 ديسمبر 2026"]


def test_entry_keeps_original_size_and_is_lossless(page):
    out = page.evaluate("([n, t]) => cardTest.render(n, t, null, 'entry')", ["سارة", new_token()])
    assert out["type"] == "image/png"
    assert (out["width"], out["height"]) == (800, 1225)
    assert page.evaluate("([n, t]) => cardTest.exportVsTemplate(n, t, 'entry')", ["سارة", new_token()]) == 0


def test_entry_template_pixels_untouched_outside_name_qr_date(page):
    assert page.evaluate("([n, t]) => cardTest.untouchedDiff(n, t, 'entry')", ["نورة بنت عبدالله القحطاني", new_token()]) == 0


@pytest.mark.parametrize("name", NAMES)
def test_entry_qr_survives_compression(page, name):
    token = new_token()
    want = "SARA:" + token
    out = page.evaluate("([n, t]) => cardTest.render(n, t, null, 'entry')", [name, token])
    base = data_url_to_img(out["jpeg"])
    for v in [None, (1600, 80), (1225, 70), (1225, 60), (1024, 60)]:
        img, url = (base, out["jpeg"]) if v is None else compress(base, *v)
        assert decode_cv(img) == want, f"OpenCV failed at {v}"
        assert page.evaluate("u => cardTest.decode(u)", url) == want, f"jsQR failed at {v}"


# Pixel fingerprints of the first template recorded before the second template was added.
CLASSIC_BEFORE = {
    "سارة": "1237bd61153007428c514dec96195c43f41f61019b9705989db1dcc37e6f0dfe",
    "نورة بنت عبدالله بن محمد آل سعود القحطاني": "18db2b4ba5fc60a59b2dc667d6d8d6288b1c56d6ac260a484243e961cacff79f",
}


@pytest.mark.parametrize("name", list(CLASSIC_BEFORE))
def test_classic_card_is_pixel_identical_to_before(page, name):
    assert page.evaluate("([n, t]) => cardTest.pixelHash(n, t, 'classic')", [name, "AbCdEfGhIjKlMnOpQrStUv"]) == CLASSIC_BEFORE[name]
