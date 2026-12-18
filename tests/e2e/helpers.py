"""Shared e2e helpers: devices, opening the app, signing in."""
from env import BASE_URL
import sapi

IPHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True,
              user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")
DESKTOP = dict(viewport={"width": 1440, "height": 900})


def open_app(browser, device=IPHONE, **kw):
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **device, **kw)
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    # JS errors only: the browser also logs expected HTTP refusals (e.g. 409) as "Failed to load resource"
    page.on("console", lambda m: m.type == "error" and not m.text.startswith("Failed to load resource") and page.errors.append(m.text))
    page.goto(BASE_URL)
    return ctx, page


def login(page, user, password):
    page.fill("#login-user", user)
    page.fill("#login-pass", password)
    page.click("#login-form button[type=submit]")
    try:
        page.wait_for_selector("#app:not([hidden])", timeout=25000)
    except Exception:
        err = page.locator("#login-error")
        raise AssertionError("login did not finish; message: " + (err.inner_text() if err.is_visible() else "none")) from None


def login_admin(page):
    login(page, sapi.ENV["SARA_ADMIN_EMAIL"], sapi.ENV["SARA_ADMIN_PASSWORD"])


def login_helper(page):
    login(page, sapi.QA_USER, sapi.ENV["SARA_QA_HELPER_PASSWORD"])


def tab_labels(page):
    return [t.strip() for t in page.locator("#tabs .tab").all_inner_texts()]
