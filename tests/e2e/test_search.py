"""Manual check-in by name search, with the same duplicate rules as scanning."""
import secrets
from helpers import open_app, login_helper
import sapi

P = sapi.TEST_PREFIX


def open_search(browser):
    ctx, page = open_app(browser)
    login_helper(page)
    page.click("#tabs .tab[data-tab=search]")
    page.wait_for_selector("#search-q")
    return ctx, page


def search(page, q):
    page.fill("#search-q", q)
    page.wait_for_selector(f"#search-results[data-q='{q}']")


def row(page, name):
    return page.locator(".search-row", has=page.locator(".search-name", has_text=name)).filter(has_text=name)


def state(page):
    page.wait_for_selector("#scan-result:not([hidden])[data-state]:not([data-state=loading])")
    return page.get_attribute("#scan-result", "data-state")


def test_helper_searches_and_confirms(browser, admin_jwt):
    tag = P + secrets.token_hex(3) + "-"  # unique per run: other tests leave similar names
    a = sapi.create_invite(admin_jwt, tag + "ريما السبيعي")
    sapi.create_invite(admin_jwt, tag + "ريم الدوسري")
    ctx, page = open_search(browser)
    search(page, tag + "ري")
    assert page.locator(".search-row").count() == 2
    r = page.locator(".search-row", has_text="ريما السبيعي")
    r.locator("[data-act=checkin]").click()
    assert state(page) == "valid"
    assert sapi.get_invite(admin_jwt, a["id"])["checked_in_at"] is None
    page.click("#confirm-checkin")
    assert state(page) == "ok"
    assert sapi.get_invite(admin_jwt, a["id"])["checked_in_at"] is not None
    page.click("#result-close")
    r = page.locator(".search-row", has_text="ريما السبيعي")
    r.locator(".status-in").wait_for()
    assert r.locator("[data-act=checkin]").count() == 0
    assert not page.errors, page.errors
    ctx.close()


def test_checked_in_elsewhere_shows_already(browser, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "غادة")
    ctx, page = open_search(browser)
    search(page, P + "غادة")
    page.locator(".search-row [data-act=checkin]").click()
    assert state(page) == "valid"
    sapi.rpc(admin_jwt, "check_in_id", {"p_id": inv["id"]})  # another device got there first
    page.click("#confirm-checkin")
    assert state(page) == "already"
    assert page.inner_text("#result-time").strip() != ""
    ctx.close()


def test_no_results_message(browser, admin_jwt):
    ctx, page = open_search(browser)
    search(page, "لا يوجد اسم كهذا أبداً")
    assert "لا توجد نتائج" in page.inner_text("#search-results")
    ctx.close()


def test_lost_reply_then_retry_shows_done_not_already(browser, admin_jwt):
    from test_scan import lose_first_reply
    tag = P + secrets.token_hex(3) + "-"
    inv = sapi.create_invite(admin_jwt, tag + "رد-مفقود")
    ctx, page = open_search(browser)
    search(page, tag)
    row(page, "رد-مفقود").locator("[data-act=checkin]").click()
    assert state(page) == "valid"
    lose_first_reply(page, "check_in_id")
    page.click("#confirm-checkin")
    assert state(page) == "error"
    assert sapi.get_invite(admin_jwt, inv["id"])["checked_in_at"] is not None
    page.click("#result-retry")
    assert state(page) == "ok"
    ctx.close()
