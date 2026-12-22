"""The code is drawn in its own dark ink on both templates, for the most contrast in dim light,
whatever colour the name is given in the layout screen."""
import pytest

INK_JS = """async ([tpl, color]) => {
  const card = cardTest.api, t = card.TEMPLATES[tpl];
  const layout = color ? { ...t.layout, name: { ...t.layout.name, color } } : t.layout;
  const template = await card.loadTemplate(tpl);
  const c = card.renderCard({ name: 'س', token: 'A'.repeat(22), layout, template, tpl });
  const m = card.measureCard({ name: 'س', layout, tpl });
  const unit = (m.qr.w * t.scale) / 41, x0 = m.qr.x * t.scale, y0 = m.qr.y * t.scale;
  const px = (x, y) => [...c.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data.slice(0, 3)];
  // the finder square's corner module (always dark), and the quiet zone beside it (the card itself)
  return { ink: px(x0 + 4.5 * unit, y0 + 4.5 * unit), paper: px(x0 + 0.5 * unit, y0 + 0.5 * unit) };
}"""


def lum(rgb):
    c = [v / 255 for v in rgb]
    c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def contrast(a, b):
    hi, lo = sorted([lum(a), lum(b)], reverse=True)
    return (hi + 0.05) / (lo + 0.05)


@pytest.mark.parametrize("tpl", ["classic", "entry"])
@pytest.mark.parametrize("name_color", [None, "#CA908E"])  # the default name colour, and a light one
def test_code_ink_is_dark_and_warm(page, tpl, name_color):
    r = page.evaluate(INK_JS, [tpl, name_color])
    ink, paper = r["ink"], r["paper"]
    # before: classic 13.9:1 (#440301), entry 7.1:1 (#6E3A36)
    assert contrast(ink, paper) >= 15, (tpl, ink, paper, round(contrast(ink, paper), 2))
    assert ink[0] > ink[1] and ink[0] > ink[2], f"ink {ink} should stay in the card's burgundy family"
