"""The scan screen: a large camera area that fills the free height, and a large square frame centred in it,
inside the part of the image the scanner reads and inside the arch. A card filling the frame is read."""
import base64
import cv2, numpy as np
import pytest
from env import BASE_URL
from helpers import IPHONE, DESKTOP, login_helper
from fakecam import fake_camera, show
import sapi

P = sapi.TEST_PREFIX
ANDROID = dict(viewport={"width": 360, "height": 740}, device_scale_factor=3, is_mobile=True, has_touch=True)
CHROME = 240  # all the screen that is not camera on a phone: top bar, hint, tab bar, margins (before: 367 on an iPhone)

GEOMETRY = """() => {
  const r = (s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && { x: b.x, y: b.y, w: b.width, h: b.height }; };
  const v = document.querySelector('#scan-video'), vp = document.querySelector('.scan-viewport');
  const tabs = document.querySelector('#tabs');
  return { vp: r('.scan-viewport'), frame: r('.scan-frame'), hint: r('.scan-hint'),
    tabs: getComputedStyle(tabs).position === 'fixed' ? r('#tabs') : null,
    radius: parseFloat(getComputedStyle(vp).borderTopLeftRadius),
    video: [v.videoWidth, v.videoHeight], inner: [innerWidth, innerHeight],
    scroll: document.scrollingElement.scrollHeight };
}"""


def open_scan(browser, device, cam):
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **device)
    ctx.add_init_script(fake_camera(*cam))
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.goto(BASE_URL)
    login_helper(page)
    page.click("#tabs .tab[data-tab=scan]")
    page.wait_for_function("document.querySelector('#scan-video')?.readyState >= 2", timeout=15000)
    return ctx, page


def read_square(g):
    """The square the scanner reads (the middle of the camera image), as shown on screen (object-fit: cover)."""
    vw, vh = g["video"]
    vp = g["vp"]
    s = max(vp["w"] / vw, vp["h"] / vh)
    side = min(vw, vh) * s
    cx, cy = vp["x"] + vp["w"] / 2, vp["y"] + vp["h"] / 2
    return cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2, s


CASES = {
    "iphone-upright-camera": (IPHONE, (720, 1280)),
    "iphone-wide-camera": (IPHONE, (1280, 720)),
    "android-360": (ANDROID, (720, 1280)),
    "desktop": (DESKTOP, (1280, 720)),
}


@pytest.mark.parametrize("case", list(CASES))
def test_camera_area_and_frame_are_large_centred_and_inside_what_is_read(browser, case):
    device, cam = CASES[case]
    ctx, page = open_scan(browser, device, cam)
    g = page.evaluate(GEOMETRY)
    vp, f = g["vp"], g["frame"]
    W, H = g["inner"]
    # a large square frame, centred in the camera area (before: 68% of the width, lower than the centre)
    assert abs(f["w"] - f["h"]) <= 2, f
    assert f["w"] >= 0.84 * vp["w"] - 1, (f["w"], vp["w"])
    assert abs((f["x"] + f["w"] / 2) - (vp["x"] + vp["w"] / 2)) <= 2
    assert abs((f["y"] + f["h"] / 2) - (vp["y"] + vp["h"] / 2)) <= 2
    # everything inside the frame is in the part of the image the scanner reads, and on screen
    x0, y0, x1, y1, _ = read_square(g)
    assert f["x"] >= max(x0, vp["x"]) - 1 and f["x"] + f["w"] <= min(x1, vp["x"] + vp["w"]) + 1, (f, (x0, x1), vp)
    assert f["y"] >= max(y0, vp["y"]) - 1 and f["y"] + f["h"] <= min(y1, vp["y"] + vp["h"]) + 1, (f, (y0, y1), vp)
    # the frame's top corners stay inside the camera area's arch
    r = min(g["radius"], vp["w"] / 2)
    k = 18 * (1 - 0.7071)  # the frame's own rounded corner
    for cx in (vp["x"] + r, vp["x"] + vp["w"] - r):
        px = f["x"] + k if cx < vp["x"] + vp["w"] / 2 else f["x"] + f["w"] - k
        py = f["y"] + k
        if py < vp["y"] + r and (px < vp["x"] + r or px > vp["x"] + vp["w"] - r):
            assert (px - cx) ** 2 + (py - (vp["y"] + r)) ** 2 <= r ** 2, f"frame corner outside the arch: {case}"
    # the camera fills the free height, and the hint stays in view without scrolling
    assert vp["h"] >= H - CHROME, (vp["h"], H)
    assert g["scroll"] <= H + 1, (g["scroll"], H)
    if g["tabs"]:
        assert g["hint"]["y"] + g["hint"]["h"] <= g["tabs"]["y"], (g["hint"], g["tabs"])
    assert page.errors == []
    ctx.close()


DENIED = "navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); };"


@pytest.mark.parametrize("case", ["iphone", "android-360"])
def test_camera_help_and_retry_are_in_view_without_scrolling(browser, case):
    device = IPHONE if case == "iphone" else ANDROID
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **device)
    ctx.add_init_script(DENIED)
    page = ctx.new_page()
    page.goto(BASE_URL)
    login_helper(page)
    page.click("#tabs .tab[data-tab=scan]")
    page.wait_for_selector("#camera-error:not([hidden])", timeout=15000)
    page.wait_for_timeout(300)
    g = page.evaluate("""() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      return { box: r('#camera-error'), retry: r('#camera-retry'), tabs: r('#tabs'), scrollY, inner: innerHeight };
    }""")
    assert g["scrollY"] == 0
    assert g["box"]["top"] >= 0 and g["retry"]["bottom"] <= g["tabs"]["top"], g
    ctx.close()


@pytest.fixture(scope="module")
def harness(browser):
    import os
    ctx = browser.new_context()
    pg = ctx.new_page()
    pg.goto(os.environ.get("SARA_HARNESS_URL", BASE_URL) + "tests/card/harness.html")
    pg.wait_for_function("window.cardTestReady === true")
    yield pg
    ctx.close()


QR = {"classic": ((908, 1124), 41 * 9), "entry": ((390, 988), 41 * 4)}  # centre and side in card pixels


@pytest.mark.parametrize("tpl", list(QR))
def test_card_filling_the_frame_is_read(browser, harness, admin_jwt, tpl):
    inv = sapi.create_invite(admin_jwt, P + "إطار-" + tpl)
    ctx, page = open_scan(browser, IPHONE, (720, 1280))
    g = page.evaluate(GEOMETRY)
    *_, s = read_square(g)
    target = 0.92 * g["frame"]["w"] / s  # the code's side in camera pixels: nearly the whole frame
    out = harness.evaluate("([n, t, p]) => cardTest.render(n, t, null, p)", [inv["name"], inv["token"], tpl])
    card = cv2.imdecode(np.frombuffer(base64.b64decode(out["jpeg"].split(",", 1)[1]), np.uint8), cv2.IMREAD_COLOR)
    (cx, cy), side = QR[tpl]
    cw = side * 720 / target
    ch = cw * 1280 / 720
    pad = int(ch)
    card = cv2.copyMakeBorder(card, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    x0, y0 = int(cx + pad - cw / 2), int(cy + pad - ch / 2)
    frame = cv2.resize(card[y0:y0 + int(ch), x0:x0 + int(cw)], (720, 1280), interpolation=cv2.INTER_AREA)
    show(page, frame)
    page.wait_for_selector("#scan-result:not([hidden])[data-state]:not([data-state=loading])", timeout=15000)
    assert page.get_attribute("#scan-result", "data-state") == "valid"
    assert page.inner_text("#result-name").strip() == inv["name"]
    assert page.errors == []
    ctx.close()
