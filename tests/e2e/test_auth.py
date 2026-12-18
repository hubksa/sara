"""Sign-in, role-based navigation, session persistence and sign-out."""
from conftest import open_app, login, login_admin, login_helper, tab_labels, DESKTOP
import sapi

ADMIN_TABS = ["الرئيسية", "الدعوات", "المسح", "البحث", "التنسيق", "المساعدون"]
HELPER_TABS = ["المسح", "البحث"]


def test_wrong_password_shows_arabic_error(browser):
    ctx, page = open_app(browser)
    page.fill("#login-user", sapi.ENV["SARA_ADMIN_EMAIL"])
    page.fill("#login-pass", "wrong-password-123")
    page.click("#login-form button[type=submit]")
    err = page.locator("#login-error")
    err.wait_for(state="visible")
    assert "غير صحيحة" in err.inner_text()
    assert page.locator("#app").is_hidden()
    ctx.close()


def test_admin_sees_all_sections(browser):
    ctx, page = open_app(browser, DESKTOP)
    login_admin(page)
    assert tab_labels(page) == ADMIN_TABS
    assert not page.errors, page.errors
    ctx.close()


def test_helper_sees_scan_and_search_only(browser):
    ctx, page = open_app(browser)
    login_helper(page)  # username without @ maps to the staff email
    assert tab_labels(page) == HELPER_TABS
    assert page.locator("#tabs .tab[aria-current=page]").inner_text().strip() == "المسح"
    assert not page.errors, page.errors
    ctx.close()


def test_session_persists_on_reload(browser):
    ctx, page = open_app(browser)
    login_helper(page)
    page.reload()
    page.wait_for_selector("#app:not([hidden])", timeout=15000)
    assert tab_labels(page) == HELPER_TABS
    ctx.close()


def test_logout_returns_to_login(browser):
    ctx, page = open_app(browser)
    login_helper(page)
    page.click("#logout")
    page.wait_for_selector("#login:not([hidden])")
    page.reload()
    page.wait_for_selector("#login-form")
    assert page.locator("#login").is_visible() and page.locator("#app").is_hidden()
    ctx.close()


def test_disabled_helper_sees_message(browser, admin_jwt):
    sapi.set_qa_active(admin_jwt, False)
    try:
        ctx, page = open_app(browser)
        page.fill("#login-user", sapi.QA_USER)
        page.fill("#login-pass", sapi.ENV["SARA_QA_HELPER_PASSWORD"])
        page.click("#login-form button[type=submit]")
        err = page.locator("#login-error")
        err.wait_for(state="visible")
        assert "معطّل" in err.inner_text()
        ctx.close()
    finally:
        sapi.set_qa_active(admin_jwt, True)
