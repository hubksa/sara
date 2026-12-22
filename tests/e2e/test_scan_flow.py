"""Scanning speed paths with a camera the test controls: link and old codes, quick resume after a check-in,
the same card never read again while it stays in view, the native detector, and the recorded timings."""
import base64
import cv2, numpy as np
import pytest
from env import BASE_URL
from helpers import IPHONE, login_helper
from fakecam import FAKE_CAMERA, show, hide
from y4m import frame_from_card, qr_frame
import sapi

P = sapi.TEST_PREFIX


@pytest.fixture(scope="module")
def harness(browser):
    import os
    ctx = browser.new_context()
    pg = ctx.new_page()
    pg.goto(os.environ.get("SARA_HARNESS_URL", BASE_URL) + "tests/card/harness.html")
    pg.wait_for_function("window.cardTestReady === true")
    yield pg
    ctx.close()


def card_frame(harness, name, token, tpl="classic"):
    out = harness.evaluate("([n, t, p]) => cardTest.render(n, t, null, p)", [name, token, tpl])
    card = cv2.imdecode(np.frombuffer(base64.b64decode(out["jpeg"].split(",", 1)[1]), np.uint8), cv2.IMREAD_COLOR)
    if tpl == "entry":
        return frame_from_card(card, 390, 988, 380, 285)
    return frame_from_card(card, 454 * 2, 562 * 2, 760, 570)


def open_scan(browser, query="", init=""):
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **IPHONE)
    ctx.add_init_script(FAKE_CAMERA + init)
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.lookups, page.confirms = [], []
    page.on("request", lambda r: "/rpc/lookup_token" in r.url and page.lookups.append(r.url))
    page.on("request", lambda r: "/rpc/check_in_token" in r.url and page.confirms.append(r.url))
    page.goto(BASE_URL + query)
    login_helper(page)
    page.click("#tabs .tab[data-tab=scan]")
    page.wait_for_function("document.querySelector('#scan-video')?.readyState >= 2", timeout=15000)
    return ctx, page


def state(page, timeout=15000):
    page.wait_for_selector("#scan-result:not([hidden])[data-state]:not([data-state=loading])", timeout=timeout)
    return page.get_attribute("#scan-result", "data-state")


def scanning(page, timeout=5000):
    page.wait_for_selector("#scan-result[hidden]", state="attached", timeout=timeout)


@pytest.mark.parametrize("tpl", ["classic", "entry"])
def test_link_card_confirm_then_scanning_resumes_and_the_same_card_is_not_read_again(browser, harness, admin_jwt, tpl):
    inv = sapi.create_invite(admin_jwt, P + "استئناف-" + tpl)
    ctx, page = open_scan(browser)
    show(page, card_frame(harness, inv["name"], inv["token"], tpl))
    assert state(page) == "valid"
    assert page.inner_text("#result-name").strip() == inv["name"]
    page.click("#confirm-checkin")
    assert state(page) == "ok"
    scanning(page, timeout=3000)  # back to scanning on its own, no tap needed
    page.wait_for_timeout(4000)   # the card is still in front of the camera
    assert len(page.lookups) == 1 and len(page.confirms) == 1, (page.lookups, page.confirms)
    assert page.is_hidden("#scan-result")
    hide(page)                    # the guest walks on...
    page.wait_for_timeout(2000)
    show(page, card_frame(harness, inv["name"], inv["token"], tpl))  # ...and the card is shown again
    assert state(page) == "already"
    assert len(page.confirms) == 1
    assert page.errors == []
    ctx.close()


def test_next_guest_card_reads_straight_after_a_check_in(browser, harness, admin_jwt):
    a = sapi.create_invite(admin_jwt, P + "أولى")
    b = sapi.create_invite(admin_jwt, P + "ثانية")
    ctx, page = open_scan(browser)
    show(page, card_frame(harness, a["name"], a["token"]))
    assert state(page) == "valid"
    page.click("#confirm-checkin")
    assert state(page) == "ok"
    scanning(page, timeout=3000)
    show(page, card_frame(harness, b["name"], b["token"], "entry"))
    assert state(page) == "valid"
    assert page.inner_text("#result-name").strip() == b["name"]
    ctx.close()


def test_closing_a_result_does_not_reread_the_card_still_in_view(browser, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "إغلاق")
    sapi.rpc(admin_jwt, "check_in_id", {"p_id": inv["id"]})
    ctx, page = open_scan(browser)
    show(page, card_frame(harness, inv["name"], inv["token"]))
    assert state(page) == "already"
    page.wait_for_timeout(3000)
    assert page.is_visible("#scan-result"), "a card read as already-in stays until the helper closes it"
    page.click("#result-close")
    page.wait_for_timeout(3000)
    assert len(page.lookups) == 1 and page.is_hidden("#scan-result")
    ctx.close()


def test_old_sara_code_still_reads(browser, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "رمز-قديم")
    ctx, page = open_scan(browser)
    show(page, qr_frame("SARA:" + inv["token"]))
    assert state(page) == "valid"
    assert page.inner_text("#result-name").strip() == inv["name"]
    ctx.close()


def test_old_and_new_code_of_one_guest_check_in_once(browser, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "رمزان")
    ctx, page = open_scan(browser)
    show(page, qr_frame("SARA:" + inv["token"]))
    assert state(page) == "valid"
    page.click("#confirm-checkin")
    assert state(page) == "ok"
    scanning(page, timeout=3000)
    show(page, card_frame(harness, inv["name"], inv["token"], "entry"))
    assert state(page) == "already"
    assert len(page.confirms) == 1
    ctx.close()


def test_a_foreign_link_is_refused_without_a_server_call(browser, admin_jwt):
    ctx, page = open_scan(browser)
    show(page, qr_frame("https://hubksa.github.io.example.com/sara#AbCdEfGhIjKlMnOpQrStUv"))
    assert state(page) == "invalid"
    assert page.lookups == []
    ctx.close()


NATIVE = r"""
window.__native = { calls: 0, fail: false };
window.BarcodeDetector = class {
  static async getSupportedFormats() { return ['qr_code', 'ean_13']; }
  constructor(o) { if (!o?.formats?.includes('qr_code')) throw new TypeError('formats'); }
  async detect(src) {
    __native.calls++;
    if (__native.fail) throw new Error('detector broke');
    const w = src.videoWidth, h = src.videoHeight, c = new OffscreenCanvas(w, h), g = c.getContext('2d');
    g.drawImage(src, 0, 0); const d = g.getImageData(0, 0, w, h);
    const r = window.jsQR(d.data, w, h);
    return r ? [{ format: 'qr_code', rawValue: r.data }] : [];
  }
};
"""


def test_native_detector_is_used_when_the_browser_has_one(browser, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "كاشف")
    ctx, page = open_scan(browser, init=NATIVE)
    show(page, card_frame(harness, inv["name"], inv["token"]))
    assert state(page) == "valid"
    assert page.evaluate("__native.calls") > 0
    assert page.evaluate("performance.getEntriesByName('sara:detect').at(-1).detail.engine") == "native"
    ctx.close()


def test_scanning_falls_back_to_jsqr_if_the_native_detector_breaks(browser, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "كاشف-معطل")
    ctx, page = open_scan(browser, init=NATIVE + "window.__native.fail = true;")
    show(page, card_frame(harness, inv["name"], inv["token"]))
    assert state(page) == "valid"
    assert page.evaluate("performance.getEntriesByName('sara:detect').at(-1).detail.engine") == "jsqr"
    ctx.close()


def test_detection_and_server_times_are_recorded_separately(browser, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "قياس")
    ctx, page = open_scan(browser)
    show(page, card_frame(harness, inv["name"], inv["token"]))
    assert state(page) == "valid"
    page.click("#confirm-checkin")
    assert state(page) == "ok"
    d = page.evaluate("performance.getEntriesByName('sara:detect').map(e => e.detail)")
    s = page.evaluate("performance.getEntriesByName('sara:server').map(e => [e.detail.call, e.duration])")
    assert len(d) == 1 and 0 < d[0]["decodeMs"] < 2000 and d[0]["frames"] >= 1
    assert [c for c, _ in s] == ["lookup", "confirm"] and all(0 < ms < 15000 for _, ms in s)
    assert page.is_hidden("#scan-metrics"), "timings are not shown unless asked for"
    ctx.close()


def test_measure_mode_shows_the_timings(browser, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "قياس-ظاهر")
    ctx, page = open_scan(browser, query="?measure")
    show(page, card_frame(harness, inv["name"], inv["token"]))
    assert state(page) == "valid"
    page.wait_for_selector("#scan-metrics:not([hidden])")
    text = page.inner_text("#scan-metrics")
    assert "الاكتشاف" in text and "الخادم" in text
    ctx.close()


CAMERAS = r"""
// Two back cameras: the default one cannot focus continuously (a wide lens), the other can.
(() => {
  const devices = [
    { kind: 'videoinput', deviceId: 'wide', label: 'camera2 2, facing back', groupId: 'a' },
    { kind: 'videoinput', deviceId: 'main', label: 'camera2 0, facing back', groupId: 'b' },
    { kind: 'videoinput', deviceId: 'front', label: 'camera2 1, facing front', groupId: 'c' },
  ];
  navigator.mediaDevices.enumerateDevices = async () => devices.map((d) => ({ ...d, toJSON() { return d; } }));
  const real = navigator.mediaDevices.getUserMedia;
  window.__applied = [];
  navigator.mediaDevices.getUserMedia = async (c) => {
    const s = await real(c);
    const want = c.video?.deviceId?.exact;
    const id = want ?? 'wide';
    const t = s.getVideoTracks()[0];
    t.getSettings = () => ({ deviceId: id, facingMode: id === 'front' ? 'user' : 'environment', width: 640, height: 480 });
    t.getCapabilities = () => ({ deviceId: id, focusMode: id === 'main' ? ['continuous', 'manual'] : ['manual'],
                                 exposureMode: ['continuous', 'manual'] });
    t.applyConstraints = async (k) => { __applied.push([id, k]); };
    return s;
  };
})();
"""


def test_picks_the_back_camera_that_focuses_and_remembers_it(browser, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "كاميرا")
    ctx, page = open_scan(browser, init=CAMERAS)
    show(page, card_frame(harness, inv["name"], inv["token"]))
    assert state(page) == "valid", "scanning works on the chosen camera"
    assert page.evaluate("localStorage.getItem('sara.camera')") == "main"
    applied = page.evaluate("__applied")
    assert ["main", {"advanced": [{"focusMode": "continuous"}, {"exposureMode": "continuous"}]}] in applied, applied
    # next time the remembered camera opens first, without trying the others
    page.click("#tabs .tab[data-tab=search]")
    page.evaluate("__cam.calls = []")
    page.click("#tabs .tab[data-tab=scan]")
    page.wait_for_function("__cam.calls.length > 0")
    assert page.evaluate("__cam.calls")[0]["video"]["deviceId"] == {"exact": "main"}
    ctx.close()
