"""Helper accounts managed by the admin from the UI. Only the fixed qa_helper account is touched."""
from helpers import open_app, login_admin, DESKTOP
import sapi


def open_staff(browser):
    ctx, page = open_app(browser, DESKTOP)
    login_admin(page)
    page.click("#tabs .tab[data-tab=staff]")
    page.wait_for_selector(f".staff-row[data-username={sapi.QA_USER}]")
    return ctx, page


def qa_row(page):
    return page.locator(f".staff-row[data-username={sapi.QA_USER}]")


def can_sign_in():
    return sapi.sign_in(sapi.QA_USER + "@staff.sara.local", sapi.ENV["SARA_QA_HELPER_PASSWORD"]) is not None


def test_disable_and_enable_from_ui(browser, admin_jwt):
    ctx, page = open_staff(browser)
    try:
        qa_row(page).locator("[data-act=toggle]").click()
        page.click(".dialog [data-ok]")
        qa_row(page).locator(".status-off").wait_for(timeout=10000)
        assert not can_sign_in()
        qa_row(page).locator("[data-act=toggle]").click()
        qa_row(page).locator(".status-on").wait_for(timeout=10000)
        assert can_sign_in()
    finally:
        sapi.set_qa_active(admin_jwt, True)
    ctx.close()


def test_duplicate_and_invalid_username_messages(browser, admin_jwt):
    ctx, page = open_staff(browser)
    page.fill("#staff-username", sapi.QA_USER)
    page.click("#staff-gen")
    assert len(page.input_value("#staff-password")) >= 12
    page.click("#staff-create")
    page.wait_for_selector("#staff-error:not([hidden])")
    assert "مستخدم من قبل" in page.inner_text("#staff-error")
    page.fill("#staff-username", "Bad Name")
    page.click("#staff-create")
    page.wait_for_function("document.querySelector('#staff-error').textContent.includes('3 إلى 30')")
    assert page.locator(f".staff-row").count() >= 1
    assert not page.errors, page.errors
    ctx.close()


def test_too_long_arabic_password_gets_clear_message_without_request(browser, admin_jwt):
    """Passwords are limited to 72 bytes (bcrypt); 40 Arabic letters are 80 bytes."""
    ctx, page = open_staff(browser)
    calls = []
    page.on("request", lambda r: "manage-staff" in r.url and calls.append(r.url))
    page.fill("#staff-username", "never_created")
    page.fill("#staff-password", "س" * 40)
    page.click("#staff-create")
    page.wait_for_selector("#staff-error:not([hidden])")
    assert "طويلة" in page.inner_text("#staff-error")
    assert calls == []
    ctx.close()
