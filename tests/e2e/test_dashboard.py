"""Dashboard figures, live sync across devices, undo check-in, and persistence after reopening."""
from pathlib import Path
from helpers import open_app, login_admin, DESKTOP, IPHONE
from env import BASE_URL
import sapi

P = sapi.TEST_PREFIX


def open_dash(browser, device=DESKTOP):
    ctx, page = open_app(browser, device)
    login_admin(page)
    page.click("#tabs .tab[data-tab=dashboard]")
    page.wait_for_selector("#stat-total[data-value]")
    return ctx, page


def stats(page):
    return {k: page.get_attribute(f"#stat-{k}", "data-value") for k in ("total", "in", "out", "rate")}


def wait_stat(page, key, value, timeout=5000):
    page.wait_for_selector(f"#stat-{key}[data-value='{value}']", timeout=timeout)


def helper_jwt():
    t = sapi.sign_in(sapi.QA_USER + "@staff.sara.local", sapi.ENV["SARA_QA_HELPER_PASSWORD"])
    assert t
    return t


def test_figures_and_realtime_sync(browser, admin_jwt):
    ctx, page = open_dash(browser)
    before = stats(page)
    total, n_in = int(before["total"]), int(before["in"])
    inv = sapi.create_invite(admin_jwt, P + "لحظي")
    wait_stat(page, "total", total + 1)            # appears without reloading
    wait_stat(page, "out", total + 1 - n_in)
    s, r = sapi.rpc(helper_jwt(), "check_in_id", {"p_id": inv["id"]})  # a helper on another device
    assert r["status"] == "ok"
    wait_stat(page, "in", n_in + 1)
    expected = f"{round((n_in + 1) * 100 / (total + 1))}%"
    assert stats(page)["rate"] == expected
    row = page.locator(".dash-row", has_text=P + "لحظي")
    assert row.locator(".status-in").count() == 1
    assert not page.errors, page.errors
    ctx.close()


def test_filters(browser, admin_jwt):
    a = sapi.create_invite(admin_jwt, P + "فلتر-حاضرة")
    sapi.create_invite(admin_jwt, P + "فلتر-غائبة")
    sapi.rpc(admin_jwt, "check_in_id", {"p_id": a["id"]})
    ctx, page = open_dash(browser)
    page.click("#filter-in")
    assert page.locator(".dash-row:visible", has_text=P + "فلتر-حاضرة").count() == 1
    assert page.locator(".dash-row:visible", has_text=P + "فلتر-غائبة").count() == 0
    page.click("#filter-out")
    assert page.locator(".dash-row:visible", has_text=P + "فلتر-غائبة").count() == 1
    assert page.locator(".dash-row:visible", has_text=P + "فلتر-حاضرة").count() == 0
    ctx.close()


def test_undo_check_in(browser, admin_jwt):
    inv = sapi.create_invite(admin_jwt, P + "تراجع-لوحة")
    sapi.rpc(admin_jwt, "check_in_id", {"p_id": inv["id"]})
    ctx, page = open_dash(browser, IPHONE)
    row = page.locator(".dash-row", has_text=P + "تراجع-لوحة")
    row.locator("[data-act=undo]").click()
    page.click(".dialog [data-ok]")
    row.locator(".status-out").wait_for(timeout=5000)
    assert sapi.get_invite(admin_jwt, inv["id"])["checked_in_at"] is None
    s, r = sapi.rpc(admin_jwt, "lookup_token", {"p_token": inv["token"]})
    assert r["status"] == "valid", "the card works again after undo"
    ctx.close()


def test_persistence_after_reopen(browser, admin_jwt, tmp_path):
    inv = sapi.create_invite(admin_jwt, P + "بعد-الإغلاق")
    sapi.rpc(admin_jwt, "check_in_id", {"p_id": inv["id"]})
    ctx, page = open_dash(browser)
    state = str(tmp_path / "state.json")
    ctx.storage_state(path=state)
    ctx.close()
    ctx2 = browser.new_context(storage_state=state, **DESKTOP)
    page2 = ctx2.new_page()
    page2.goto(BASE_URL)
    page2.wait_for_selector("#app:not([hidden])", timeout=15000)
    page2.click("#tabs .tab[data-tab=dashboard]")
    row = page2.locator(".dash-row", has_text=P + "بعد-الإغلاق")
    row.locator(".status-in").wait_for(timeout=10000)
    ctx2.close()


def test_switching_tabs_keeps_live_sync(browser, admin_jwt):
    ctx, page = open_dash(browser)
    for tab in ("invites", "dashboard", "invites", "dashboard"):
        page.click(f"#tabs .tab[data-tab={tab}]")
    page.wait_for_selector("#stat-total[data-value]")
    total = int(stats(page)["total"])
    sapi.create_invite(admin_jwt, P + "تبديل")
    wait_stat(page, "total", total + 1)
    assert not page.errors, page.errors
    ctx.close()
