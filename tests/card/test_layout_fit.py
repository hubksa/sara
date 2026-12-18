"""Name and QR stay inside the empty area, never overlap, and nothing else on the template changes."""
import base64, secrets

LONG = "نورة بنت عبدالله بن محمد بن عبدالرحمن بن سعود آل سعود القحطاني الشمري"


def tok():
    return base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("=")


def overlap(a, b):
    return a["x"] < b["x"] + b["w"] and b["x"] < a["x"] + a["w"] and a["y"] < b["y"] + b["h"] and b["y"] < a["y"] + a["h"]


def measure(page, name):
    return page.evaluate("n => cardTest.api.measureCard({ name: n, layout: cardTest.api.DEFAULT_LAYOUT })", name)


def test_long_name_shrinks_to_fit(page):
    m = measure(page, LONG)
    assert m["name"]["w"] <= 760, m
    assert m["fontSize"] < page.evaluate("cardTest.api.DEFAULT_LAYOUT.name.size")


def test_short_name_keeps_size(page):
    m = measure(page, "سارة")
    assert m["fontSize"] == page.evaluate("cardTest.api.DEFAULT_LAYOUT.name.size")


def test_name_and_qr_do_not_overlap(page):
    for n in ["سارة", LONG]:
        m = measure(page, n)
        assert not overlap(m["name"], m["qr"]), m


def test_default_layout_inside_empty_area(page):
    # empty band of the template: below "هذا رمز الدخول…" (y≈385) and above "موعد اللقاء" (y≈672)
    m = measure(page, LONG)
    for box in (m["name"], m["qr"]):
        assert box["y"] >= 385 and box["y"] + box["h"] <= 672, box


def test_template_untouched_outside_boxes(page):
    for n in ["سارة", LONG]:
        assert page.evaluate("([n, t]) => cardTest.untouchedDiff(n, t)", [n, tok()]) == 0
