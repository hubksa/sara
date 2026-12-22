"""A card opened from the phone's ordinary camera: the link carries the code after #.

Signed out, the page shows only a note for the guest and a staff sign-in button, and asks the server
nothing. Signed in (or after signing in), staff land straight on that invitation's result.
"""
import pytest
from env import BASE_URL
from helpers import IPHONE, login_helper, login_admin
from fakecam import FAKE_CAMERA
import sapi

P = sapi.TEST_PREFIX
NOTE = "يرجى إبراز بطاقة الدخول لفريق الاستقبال"


def new_context(browser):
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **IPHONE)
    ctx.add_init_script(FAKE_CAMERA)
    return ctx


def watch(page):
    page.errors, page.data_calls = [], []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.on("request", lambda r: ("/rest/v1/" in r.url) and page.data_calls.append(r.url))


def state(page, timeout=15000):
    page.wait_for_selector("#scan-result:not([hidden])[data-state]:not([data-state=loading])", timeout=timeout)
    return page.get_attribute("#scan-result", "data-state")


def test_signed_out_visitor_sees_only_the_note_and_staff_button(browser, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "زائرة")
    ctx = new_context(browser)
    page = ctx.new_page()
    watch(page)
    page.goto(BASE_URL + "#" + inv["token"])
    page.wait_for_selector("#card-note:not([hidden])")
    assert page.inner_text("#card-note-text").strip() == NOTE
    assert page.is_visible("#staff-login") and page.inner_text("#staff-login").strip() == "دخول الموظفين"
    assert page.is_hidden("#login-form")
    page.wait_for_timeout(1500)
    assert inv["name"] not in page.inner_text("body")
    assert page.data_calls == [], "nothing is asked of the server before staff sign in"
    assert inv["token"] not in page.url, "the code is taken out of the address bar"
    assert page.errors == []
    ctx.close()


def test_staff_sign_in_from_the_link_goes_straight_to_that_invitation(browser, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "رابط-دخول")
    ctx = new_context(browser)
    page = ctx.new_page()
    watch(page)
    page.goto(BASE_URL + "#" + inv["token"])
    page.click("#staff-login")
    assert page.is_visible("#login-form") and page.is_hidden("#card-note")
    login_helper(page)
    assert state(page) == "valid"
    assert page.inner_text("#result-name").strip() == inv["name"]
    assert page.evaluate("__cam.calls.length") == 0, "no camera while the invitation is shown"
    page.click("#confirm-checkin")
    assert state(page) == "ok"
    assert sapi.get_invite(admin_jwt, inv["id"])["checked_in_at"] is not None
    page.wait_for_function("__cam.calls.length > 0", timeout=5000)  # then on to scanning in the site
    page.wait_for_selector("#scan-result[hidden]", state="attached")
    assert page.errors == []
    ctx.close()


@pytest.mark.parametrize("who", ["helper", "admin"])
def test_signed_in_staff_opening_a_link_see_the_invitation_at_once(browser, admin_jwt, who):
    inv = sapi.create_invite(admin_jwt, P + "رابط-" + who)
    ctx = new_context(browser)
    first = ctx.new_page()
    first.goto(BASE_URL)
    (login_helper if who == "helper" else login_admin)(first)
    page = ctx.new_page()  # the phone camera opens the link in a new tab
    watch(page)
    page.goto(BASE_URL + "#" + inv["token"])
    assert state(page) == "valid"
    assert page.inner_text("#result-name").strip() == inv["name"]
    assert page.is_hidden("#login")
    ctx.close()


def test_link_already_checked_in_reads_already(browser, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "رابط-سابقة")
    sapi.rpc(admin_jwt, "check_in_id", {"p_id": inv["id"]})
    ctx = new_context(browser)
    page = ctx.new_page()
    page.goto(BASE_URL + "#" + inv["token"])
    page.click("#staff-login")
    login_helper(page)
    assert state(page) == "already"
    assert page.is_hidden("#confirm-checkin")
    ctx.close()


def test_unknown_code_in_link_reads_invalid(browser, admin_jwt):
    ctx = new_context(browser)
    page = ctx.new_page()
    page.goto(BASE_URL + "#AbCdEfGhIjKlMnOpQrStUv")
    page.click("#staff-login")
    login_helper(page)
    assert state(page) == "invalid"
    ctx.close()


def test_plain_address_shows_the_normal_sign_in(browser):
    ctx = new_context(browser)
    page = ctx.new_page()
    page.goto(BASE_URL)
    page.wait_for_selector("#login-form")
    assert page.is_visible("#login-form") and page.is_hidden("#card-note")
    ctx.close()
