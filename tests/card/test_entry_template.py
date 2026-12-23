"""«بطاقة دخول», the only card: exact placement, original pixels kept, readable QR after WhatsApp compression."""
import base64
import pytest
from test_qr_robustness import new_token, data_url_to_img, compress, decode_cv, LINK

# Measured on assets/entry-pass-template.png (1013×1552): inner edges of the drawn frames.
NAME_FIELD = (119, 829, 743, 919)   # x0, y0, x1, y1 inside the rounded name field
QR_FRAME = (370, 1136, 619, 1371)   # inside the square frame lines
DATE_AREA = (83, 1440, 333, 1513)   # under the date line, above the card's inner border
NAMES = ["سارة", "نورة بنت عبدالله بن محمد آل سعود القحطاني", "رَيْمَا الشَّهْرِي"]


def inside(box, area):
    return box["x"] >= area[0] and box["y"] >= area[1] and box["x"] + box["w"] <= area[2] and box["y"] + box["h"] <= area[3]


def test_one_template_only_with_its_label_and_size(page):
    t = page.evaluate("Object.fromEntries(Object.entries(cardTest.api.TEMPLATES).map(([k, v]) => [k, [v.label, v.w, v.h, v.src]]))")
    assert t == {"entry": ["بطاقة دخول", 1013, 1552, "../assets/entry-pass-template.png"]}, "the old invitation template is gone"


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
    assert (out["width"], out["height"]) == (1013, 1552)
    assert page.evaluate("([n, t]) => cardTest.exportVsTemplate(n, t, 'entry')", ["سارة", new_token()]) == 0


def test_entry_template_pixels_untouched_outside_name_qr_date(page):
    assert page.evaluate("([n, t]) => cardTest.untouchedDiff(n, t, 'entry')", ["نورة بنت عبدالله القحطاني", new_token()]) == 0


@pytest.mark.parametrize("name", NAMES)
def test_entry_qr_survives_compression(page, name):
    token = new_token()
    want = LINK + token
    out = page.evaluate("([n, t]) => cardTest.render(n, t, null, 'entry')", [name, token])
    base = data_url_to_img(out["jpeg"])
    # WhatsApp keeps this card's size (long side 1552, under its 1600 limit) and re-compresses it; (1024, 60) is harsher.
    for v in [None, (1600, 80), (1552, 70), (1552, 60), (1024, 60)]:
        img, url = (base, out["jpeg"]) if v is None else compress(base, *v)
        assert page.evaluate("u => cardTest.decode(u)", url) == want, f"jsQR (the site's scanner) failed at {v}"
        if v == (1024, 60):
            print(f"[report] OpenCV at {v}: {decode_cv(img) == want}")
        else:
            assert decode_cv(img) == want, f"OpenCV failed at {v}"


def test_entry_qr_squares_stay_5px_inside_the_frame(page):
    m = page.evaluate("cardTest.api.measureCard({ name: 'س', layout: cardTest.api.TEMPLATES.entry.layout, tpl: 'entry' })")
    assert m["qr"]["w"] == 41 * 5  # 33 modules + 4-module quiet zone each side, 5px each (6px would not fit the frame)


# Pixel fingerprint of the card drawn without a code (template, name, date): the placement approved in the preview.
# Any change to the artwork, the name or date position or the fonts changes it on purpose, not by accident.
NO_CODE = {
    "سارة": "3945fa5799bca6dc5403af2ba4317186c6febaf5cca3046269c1aecca9b2fe29",
    "نورة بنت عبدالله بن محمد آل سعود القحطاني": "fe8278b0cfafcbc400f1840b5da5118bf71d893f48b6319f2424e10a767f14fc",
}


@pytest.mark.parametrize("name", list(NO_CODE))
def test_card_without_code_matches_the_approved_preview(page, name):
    assert page.evaluate("([n]) => cardTest.pixelHash(n, null, 'entry')", [name]) == NO_CODE[name]
