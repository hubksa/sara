"""Scanning a real card with the camera, confirming attendance, and every refusal path."""
import base64, os, time, urllib.parse
from pathlib import Path
import cv2, numpy as np
import pytest
from env import BASE_URL

# The card-drawing test page is not published; against the live site it comes from the local server.
HARNESS_URL = os.environ.get("SARA_HARNESS_URL", BASE_URL)
from helpers import IPHONE, login_helper, login_admin
from y4m import frame_from_card, qr_frame, write_y4m
import sapi

OUT = Path(__file__).resolve().parents[2] / "test-output" / "y4m"
OUT.mkdir(parents=True, exist_ok=True)
P = sapi.TEST_PREFIX


@pytest.fixture(scope="module")
def harness(browser):
    ctx = browser.new_context()
    pg = ctx.new_page()
    pg.goto(HARNESS_URL + "tests/card/harness.html")
    pg.wait_for_function("window.cardTestReady === true")
    yield pg
    ctx.close()


def card_video(harness, name, token, tag, tpl="classic"):
    out = harness.evaluate("([n, t, p]) => cardTest.render(n, t, null, p)", [name, token, tpl])
    raw = base64.b64decode(out["jpeg"].split(",", 1)[1])
    card = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    # the QR plus a margin, as a phone sees it
    if tpl == "entry":
        frame = frame_from_card(card, 390, 988, 380, 285)  # exported at 1x
    else:
        frame = frame_from_card(card, 454 * 2, 562 * 2, 760, 570)
    return str(write_y4m(frame, OUT / f"{tag}.y4m"))


def open_scanner(pw, video, login=login_helper, grant=True):
    args = ["--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={video}"]
    if grant:
        args.append("--use-fake-ui-for-media-stream")
    b = pw.chromium.launch(headless=True, args=args)
    ctx = b.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", permissions=["camera"] if grant else [], **IPHONE)
    page = ctx.new_page()
    page.lookups = []
    page.on("request", lambda r: "/rpc/lookup_token" in r.url and page.lookups.append(r.url))
    page.goto(BASE_URL + "#scan")
    login(page)
    page.click("#tabs .tab[data-tab=scan]")
    return b, ctx, page


def result_state(page, timeout=15000):
    page.wait_for_selector("#scan-result:not([hidden])[data-state]:not([data-state=loading])", timeout=timeout)
    return page.get_attribute("#scan-result", "data-state")


def checked(jwt, inv_id):
    return sapi.get_invite(jwt, inv_id)["checked_in_at"]


def test_scan_valid_then_confirm(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "مسح")
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "valid"))
    assert result_state(page) == "valid"
    assert page.inner_text("#result-name").strip() == inv["name"]
    assert checked(admin_jwt, inv["id"]) is None, "nothing is recorded before the button is pressed"
    page.click("#confirm-checkin")
    assert result_state(page) == "ok"
    assert checked(admin_jwt, inv["id"]) is not None
    b.close()


def test_scan_already_checked_in(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "سابقة")
    s, r = sapi.rpc(admin_jwt, "check_in_id", {"p_id": inv["id"]})
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "already"))
    assert result_state(page) == "already"
    assert page.inner_text("#result-name").strip() == inv["name"]
    assert page.locator("#result-time").inner_text().strip() != ""
    assert page.locator("#confirm-checkin").is_hidden()
    b.close()


def test_scan_deleted_invitation_invalid(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "ملغاة")
    sapi.rest(admin_jwt, "DELETE", f"invitations?id=eq.{inv['id']}")
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "deleted"))
    assert result_state(page) == "invalid"
    assert page.locator("#confirm-checkin").is_hidden()
    b.close()


def test_scan_foreign_qr_invalid_without_server_call(pw, admin_jwt):
    video = str(write_y4m(qr_frame("https://example.com/promo"), OUT / "foreign.y4m"))
    b, ctx, page = open_scanner(pw, video)
    assert result_state(page) == "invalid"
    assert page.lookups == []
    b.close()


def test_no_rescan_while_result_open(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "مرة")
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "once"))
    assert result_state(page) == "valid"
    page.wait_for_timeout(3000)
    assert len(page.lookups) == 1, page.lookups
    assert page.locator("#scan-result").count() == 1
    b.close()


def test_offline_confirm_shows_error_and_retry(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "انقطاع")
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "offline"))
    assert result_state(page) == "valid"
    ctx.set_offline(True)
    page.click("#confirm-checkin")
    assert result_state(page) == "error"
    assert "تعذر الاتصال" in page.inner_text("#scan-result")
    assert checked(admin_jwt, inv["id"]) is None
    ctx.set_offline(False)
    page.click("#result-retry")
    assert result_state(page) == "ok"
    assert checked(admin_jwt, inv["id"]) is not None
    b.close()


def test_two_devices_confirm_at_once(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "جهازان")
    video = card_video(harness, inv["name"], inv["token"], "two")
    b1, c1, p1 = open_scanner(pw, video, login_helper)
    b2, c2, p2 = open_scanner(pw, video, login_admin)
    assert result_state(p1) == "valid" and result_state(p2) == "valid"
    p1.evaluate("() => window.__go = () => document.querySelector('#confirm-checkin').click()")
    p2.evaluate("() => window.__go = () => document.querySelector('#confirm-checkin').click()")
    p1.evaluate("() => __go()")
    p2.evaluate("() => __go()")
    states = sorted([result_state(p1), result_state(p2)])
    assert states == ["already", "ok"], states
    b1.close(); b2.close()


def test_camera_denied_shows_help(pw, admin_jwt):
    video = str(write_y4m(qr_frame("x"), OUT / "denied.y4m"))
    b, ctx, page = open_scanner(pw, video, grant=False)
    page.wait_for_selector("#camera-error:not([hidden])", timeout=15000)
    assert "الكاميرا" in page.inner_text("#camera-error")
    b.close()


def test_fast_tab_switch_leaves_one_working_camera(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "تبديل-كاميرا")
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "switch"))
    for tab in ("search", "scan", "search", "scan"):
        page.click(f"#tabs .tab[data-tab={tab}]")
    assert result_state(page) == "valid"
    live = page.evaluate("() => document.querySelectorAll('video').length")
    assert live == 1
    assert page.evaluate("() => !!document.querySelector('#scan-video').srcObject"), "the visible video has the camera"
    b.close()


def lose_first_reply(page, rpc):
    """The request reaches the server and is recorded, but the reply never reaches the phone."""
    state = {"n": 0}

    def handler(route):
        state["n"] += 1
        if state["n"] == 1:
            route.fetch()
            route.abort("connectionreset")
        else:
            route.continue_()
    page.route(f"**/rpc/{rpc}*", handler)


def test_lost_reply_then_retry_shows_done_not_already(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "رد-مفقود")
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "lostreply"))
    assert result_state(page) == "valid"
    lose_first_reply(page, "check_in_token")
    page.click("#confirm-checkin")
    assert result_state(page) == "error"
    assert checked(admin_jwt, inv["id"]) is not None, "the server did record it"
    page.click("#result-retry")
    assert result_state(page) == "ok", "this device's own check-in must read as done"
    assert "وقت الدخول" in page.inner_text("#result-time")
    b.close()


def test_entry_card_checks_in_and_the_other_card_then_reads_already(pw, harness, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "بطاقتان")
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "entry", tpl="entry"))
    assert result_state(page) == "valid"
    assert page.inner_text("#result-name").strip() == inv["name"]
    page.click("#confirm-checkin")
    assert result_state(page) == "ok"
    first = checked(admin_jwt, inv["id"])
    assert first is not None
    b.close()
    # the same guest's classic invitation card carries the same code
    b, ctx, page = open_scanner(pw, card_video(harness, inv["name"], inv["token"], "entry-classic"))
    assert result_state(page) == "already"
    assert page.is_hidden("#confirm-checkin")
    assert checked(admin_jwt, inv["id"]) == first, "no second check-in"
    b.close()
