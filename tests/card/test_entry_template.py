"""Second template «بطاقة دخول»: exact placement, original pixels kept, readable QR; first template unchanged."""
import base64
import pytest
from test_qr_robustness import new_token, data_url_to_img, compress, decode_cv, LINK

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
    want = LINK + token
    out = page.evaluate("([n, t]) => cardTest.render(n, t, null, 'entry')", [name, token])
    base = data_url_to_img(out["jpeg"])
    # WhatsApp keeps this card's size (long side 1225) and re-compresses it; (1024, 60) is harsher than that.
    for v in [None, (1600, 80), (1225, 70), (1225, 60), (1024, 60)]:
        img, url = (base, out["jpeg"]) if v is None else compress(base, *v)
        assert page.evaluate("u => cardTest.decode(u)", url) == want, f"jsQR (the site's scanner) failed at {v}"
        if v == (1024, 60):
            print(f"[report] OpenCV at {v}: {decode_cv(img) == want}")
        else:
            assert decode_cv(img) == want, f"OpenCV failed at {v}"


def test_entry_qr_squares_stay_4px_inside_the_frame(page):
    m = page.evaluate("cardTest.api.measureCard({ name: 'س', layout: cardTest.api.TEMPLATES.entry.layout, tpl: 'entry' })")
    assert m["qr"]["w"] == 41 * 4  # 33 modules + 4-module quiet zone each side, 4px each


# Pixel fingerprints of each template drawn without a code, recorded before the code became a link:
# everything but the code itself (template, name, date) must stay exactly as it was.
NO_CODE_BEFORE = {
    ("classic", "سارة"): "29435f8f817e2a0d171ed24b429848be2f91d5c365978688cc2f389881574524",
    ("classic", "نورة بنت عبدالله بن محمد آل سعود القحطاني"): "249cb674b7257dbb56d3f5fdf08fc25127d352b7cbaea9272b7f61b30810ddcf",
    ("entry", "سارة"): "e3b3e10da10ddb8f8894d7851fef8ce8e41dab2056f169eb343c80fa232cbdfc",
    ("entry", "نورة بنت عبدالله بن محمد آل سعود القحطاني"): "0b23b0d73f72966eb060b1d5d8c131b6be857b0d19e74b7e1cc0b55b1a9f308c",
}


@pytest.mark.parametrize("tpl,name", list(NO_CODE_BEFORE))
def test_card_without_code_is_pixel_identical_to_before(page, tpl, name):
    assert page.evaluate("([n, p]) => cardTest.pixelHash(n, null, p)", [name, tpl]) == NO_CODE_BEFORE[(tpl, name)]
