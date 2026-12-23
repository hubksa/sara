"""Card layout editor: drag, sizes, color, save/restore, and new cards use the saved layout."""
import json
import pytest
import cv2, numpy as np
from helpers import open_app, login_admin, DESKTOP, IPHONE
from cardio import preview_bytes, locate
import sapi


@pytest.fixture
def keep_layout(admin_jwt):
    s, b = sapi.rest(admin_jwt, "GET", "card_layout?id=eq.1&select=settings")
    before = b[0]["settings"]
    yield
    sapi.rest(sapi.admin_token(), "PATCH", "card_layout?id=eq.1", {"settings": before})


def open_layout(browser, device=DESKTOP):
    ctx, page = open_app(browser, device)
    login_admin(page)
    page.click("#tabs .tab[data-tab=layout]")
    page.wait_for_selector("#layout-canvas[data-layout]")
    return ctx, page


def current(page):
    return json.loads(page.get_attribute("#layout-canvas", "data-layout"))


def set_range(page, sel, value):
    page.evaluate("([s, v]) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); }", [sel, str(value)])


def save(page):
    """Click save and wait for the confirmation: the button is disabled as soon as saving starts."""
    page.click("#layout-save")
    page.wait_for_function("document.querySelector('#toast')?.textContent.includes('تم حفظ التنسيق')")


def to_screen(page, x, y):
    box = page.locator("#layout-canvas").bounding_box()
    k = box["width"] / 1013
    return box["x"] + x * k, box["y"] + y * k, k


def drag(page, x, y, dx, dy):
    sx, sy, k = to_screen(page, x, y)
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move(sx + dx / 2, sy + dy / 2, steps=4)
    page.mouse.move(sx + dx, sy + dy, steps=4)
    page.mouse.up()
    return k


def test_drag_moves_qr_and_name(browser, keep_layout):
    ctx, page = open_layout(browser)
    a = current(page)
    k = drag(page, a["qr"]["x"], a["qr"]["y"], 40, -30)
    b = current(page)
    assert abs((b["qr"]["x"] - a["qr"]["x"]) - 40 / k) <= 2
    assert abs((b["qr"]["y"] - a["qr"]["y"]) - (-30 / k)) <= 2
    assert b["name"] == a["name"], "dragging the QR must not move the name"
    k = drag(page, a["name"]["x"], a["name"]["y"], -50, 10)
    c = current(page)
    assert abs((c["name"]["x"] - a["name"]["x"]) - (-50 / k)) <= 2
    assert page.is_enabled("#layout-save")
    ctx.close()


def test_drag_works_with_touch(browser, keep_layout):
    ctx, page = open_layout(browser, IPHONE)
    a = current(page)
    sx, sy, k = to_screen(page, a["qr"]["x"], a["qr"]["y"])
    page.evaluate("""([x, y, dx, dy]) => {
        const c = document.querySelector('#layout-canvas');
        const fire = (t, px, py) => c.dispatchEvent(new PointerEvent(t, {pointerId: 7, pointerType: 'touch', clientX: px, clientY: py, bubbles: true, isPrimary: true}));
        fire('pointerdown', x, y); fire('pointermove', x + dx / 2, y + dy / 2); fire('pointermove', x + dx, y + dy); fire('pointerup', x + dx, y + dy);
    }""", [sx, sy, 20, 20])
    b = current(page)
    assert b["qr"]["x"] > a["qr"]["x"] and b["qr"]["y"] > a["qr"]["y"]
    ctx.close()


def test_qr_cannot_leave_card_or_go_below_min(browser, keep_layout):
    ctx, page = open_layout(browser)
    assert page.get_attribute("#qr-size", "min") == "205" and page.get_attribute("#qr-size", "max") == "235"
    a = current(page)
    drag(page, a["qr"]["x"], a["qr"]["y"], 2000, 2000)
    b = current(page)
    half = b["qr"]["size"] / 2
    assert b["qr"]["x"] + half <= 1013 and b["qr"]["y"] + half <= 1552
    ctx.close()


def test_save_persists_and_reset(browser, admin_jwt, keep_layout):
    ctx, page = open_layout(browser)
    set_range(page, "#name-size", 46)
    set_range(page, "#qr-size", 230)
    page.fill("#name-color", "#7a2e2c")
    save(page)
    s, b = sapi.rest(admin_jwt, "GET", "card_layout?id=eq.1&select=settings")
    saved = b[0]["settings"]["entry"]
    assert saved["name"]["size"] == 46 and saved["qr"]["size"] == 230 and saved["name"]["color"] == "#7a2e2c"
    page.reload()
    page.wait_for_selector("#app:not([hidden])")
    page.wait_for_selector("#layout-canvas[data-layout]")
    assert current(page)["qr"]["size"] == 230
    assert page.input_value("#name-size") == "46"
    page.click("#layout-reset")
    assert current(page)["qr"]["size"] == 205 and current(page)["name"]["size"] == 44
    assert current(page)["name"]["x"] == 431 and current(page)["qr"]["x"] == 494, "defaults are the measured places on the new image"
    ctx.close()


def test_new_card_uses_saved_layout(browser, admin_jwt, keep_layout):
    layout = {"entry": {"name": {"x": 431, "y": 874, "size": 40, "color": "#6E3A36"}, "qr": {"x": 500, "y": 1260, "size": 215}}}
    sapi.rest(admin_jwt, "PATCH", "card_layout?id=eq.1", {"settings": layout})
    ctx, page = open_app(browser)
    login_admin(page)
    page.click("#tabs .tab[data-tab=invites]")
    page.fill("#invite-name", sapi.TEST_PREFIX + "تنسيق")
    page.click("#invite-create")
    page.wait_for_selector("#card-preview[src^='blob:']")
    page.wait_for_function("document.querySelector('#card-save').download.endsWith('.png')")
    img = cv2.imdecode(np.frombuffer(preview_bytes(page), np.uint8), cv2.IMREAD_COLOR)
    text, pts = locate(img)
    assert text.startswith("HTTPS://HUBKSA.GITHUB.IO/sara#")
    cx, cy = pts[0][:, 0].mean(), pts[0][:, 1].mean()  # the card is exported at 1x
    assert abs(cx - 500) < 4 and abs(cy - 1260) < 4, (cx, cy)
    ctx.close()


def test_nudge_buttons_and_arrow_keys(browser, keep_layout):
    ctx, page = open_layout(browser, IPHONE)
    a = current(page)
    page.click("#move-qr")
    page.click("#nudge-up")
    assert current(page)["qr"]["y"] == a["qr"]["y"] - 4
    page.click("#move-name")
    page.click("#nudge-right")
    assert current(page)["name"]["x"] == a["name"]["x"] + 4
    page.focus("#layout-canvas")
    page.keyboard.press("ArrowDown")
    assert current(page)["name"]["y"] == a["name"]["y"] + 4
    ctx.close()


def test_unsaved_changes_prompt_before_leaving(browser, keep_layout):
    ctx, page = open_layout(browser)
    set_range(page, "#qr-size", 230)
    page.click("#tabs .tab[data-tab=dashboard]")
    page.wait_for_selector(".dialog")
    page.click(".dialog [data-cancel]")
    assert page.locator("#layout-canvas").count() == 1, "stays on the layout screen"
    assert current(page)["qr"]["size"] == 230
    page.click("#tabs .tab[data-tab=dashboard]")
    page.click(".dialog [data-ok]")
    page.wait_for_selector("#stat-total[data-value]")
    ctx.close()


def test_layout_screen_has_no_template_choice_and_shows_the_new_card(browser, keep_layout):
    ctx, page = open_layout(browser)
    assert page.locator("#layout-tpl, [data-tpl]").count() == 0
    e = current(page)
    assert e["qr"]["size"] == 205 and e["name"]["x"] == 431 and e["qr"]["y"] == 1253, "defaults fit the new image's frames"
    assert page.evaluate("[document.querySelector('#layout-canvas').width, document.querySelector('#layout-canvas').height]") == [1013, 1552]
    ctx.close()


def test_saving_leaves_everything_else_in_the_saved_settings_alone(browser, admin_jwt, keep_layout):
    old = {"name": {"x": 454, "y": 440, "size": 40, "color": "#440301"}, "qr": {"x": 454, "y": 570, "size": 210}}
    sapi.rest(admin_jwt, "PATCH", "card_layout?id=eq.1", {"settings": old})
    ctx, page = open_layout(browser)
    assert current(page)["name"]["x"] == 431, "settings saved for another artwork are not applied to this one"
    set_range(page, "#name-size", 40)
    save(page)
    s, b = sapi.rest(admin_jwt, "GET", "card_layout?id=eq.1&select=settings")
    saved = b[0]["settings"]
    assert saved["name"] == old["name"] and saved["qr"] == old["qr"], "earlier saved data was kept"
    assert saved["entry"]["name"]["size"] == 40
    ctx.close()
