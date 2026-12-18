import sys
from pathlib import Path
import pytest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from env import BASE_URL  # noqa: E402
import sapi  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

IPHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True,
              user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")
DESKTOP = dict(viewport={"width": 1440, "height": 900})


@pytest.fixture(scope="session")
def pw():
    with sync_playwright() as p:
        yield p


@pytest.fixture(scope="session")
def browser(pw):
    b = pw.chromium.launch(headless=True)
    yield b
    b.close()


@pytest.fixture(scope="session")
def admin_jwt():
    t = sapi.admin_token()
    sapi.cleanup(t)
    yield t
    sapi.cleanup(sapi.admin_token())


def open_app(browser, device=IPHONE, **kw):
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **device, **kw)
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and page.errors.append(m.text))
    page.goto(BASE_URL)
    return ctx, page


def login(page, user, password):
    page.fill("#login-user", user)
    page.fill("#login-pass", password)
    page.click("#login-form button[type=submit]")
    page.wait_for_selector("#app:not([hidden])", timeout=15000)


def login_admin(page):
    login(page, sapi.ENV["SARA_ADMIN_EMAIL"], sapi.ENV["SARA_ADMIN_PASSWORD"])


def login_helper(page):
    login(page, sapi.QA_USER, sapi.ENV["SARA_QA_HELPER_PASSWORD"])


def tab_labels(page):
    return [t.strip() for t in page.locator("#tabs .tab").all_inner_texts()]
