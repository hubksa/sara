"""Name and QR stay inside their places, never overlap, and nothing else on the template changes."""
import base64, secrets

LONG = "نورة بنت عبدالله بن محمد بن عبدالرحمن بن سعود آل سعود القحطاني الشمري"  # 70 characters: far beyond a real name
REAL_LONG = "نورة بنت عبدالله بن محمد آل سعود القحطاني"
NAME_FIELD = (119, 829, 743, 919)  # inside the rounded name field, measured on the template
FIELD_W = NAME_FIELD[2] - NAME_FIELD[0]


def tok():
    return base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("=")


def overlap(a, b):
    return a["x"] < b["x"] + b["w"] and b["x"] < a["x"] + a["w"] and a["y"] < b["y"] + b["h"] and b["y"] < a["y"] + a["h"]


def measure(page, name):
    return page.evaluate("n => cardTest.api.measureCard({ name: n, layout: cardTest.api.TEMPLATES.entry.layout })", name)


def test_long_names_shrink_to_fit_the_field(page):
    default = page.evaluate("cardTest.api.TEMPLATES.entry.layout.name.size")
    m = measure(page, REAL_LONG)
    assert m["name"]["w"] <= 560 and m["fontSize"] < default, m
    for n in (REAL_LONG, LONG):  # even the extreme name stays inside the drawn field
        m = measure(page, n)
        assert m["name"]["x"] >= NAME_FIELD[0] and m["name"]["x"] + m["name"]["w"] <= NAME_FIELD[2], m
        assert m["name"]["y"] >= NAME_FIELD[1] and m["name"]["y"] + m["name"]["h"] <= NAME_FIELD[3], m


def test_short_name_keeps_size(page):
    m = measure(page, "سارة")
    assert m["fontSize"] == page.evaluate("cardTest.api.TEMPLATES.entry.layout.name.size")


def test_name_and_qr_do_not_overlap(page):
    for n in ["سارة", LONG]:
        m = measure(page, n)
        assert not overlap(m["name"], m["qr"]), m


def test_template_untouched_outside_boxes(page):
    for n in ["سارة", LONG]:
        assert page.evaluate("([n, t]) => cardTest.untouchedDiff(n, t)", [n, tok()]) == 0
