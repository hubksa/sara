"""Dashboard figures, live sync across devices, undo check-in, and persistence after reopening."""
import json
from pathlib import Path
import pytest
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


class SlowSocket:
    """A realtime socket whose messages to the server wait until release(): the join reaches the server late,
    exactly as on a slow connection, and nothing is lost."""
    def __init__(self, ws):
        self.queue, self.released = [], False
        self.server = ws.connect_to_server()
        ws.on_message(self.to_server)
        self.server.on_message(lambda m: ws.send(m))

    def to_server(self, m):
        if self.released:
            self.server.send(m)
        else:
            self.queue.append(m)

    def connect_to_server(self):
        self.released = True
        for m in self.queue:
            self.server.send(m)
        self.queue.clear()


class LateWatchSocket:
    """The server answers the join at once, but confirms that it watches the table («Subscribed to PostgreSQL»,
    the system message) only on release(); a change made before that confirmation never comes as an event,
    as on the real server. Seen in the full run: the confirmation came late and a check-in was lost."""
    def __init__(self, ws):
        self.held, self.released = [], False
        server = ws.connect_to_server()
        ws.on_message(lambda m: server.send(m))
        server.on_message(lambda m: self.to_page(ws, m))
        self.ws = ws

    def to_page(self, ws, m):
        try:
            msg = json.loads(m)
            event = msg[3] if isinstance(msg, list) else msg.get("event")
        except Exception:
            event = None
        if not self.released and event == "system":
            self.held.append(m)
        elif not self.released and event == "postgres_changes":
            pass  # the server does not watch yet: no such event exists before the confirmation
        else:
            ws.send(m)

    def connect_to_server(self):  # release, same name as SlowSocket
        self.released = True
        for m in self.held:
            self.ws.send(m)


def open_with_live_channel_held(browser, tab, ready_selector, socket=None):
    """The page loads its figures, but its live channel connects only when the test says so: the gap a slow
    connection leaves between the first load and the subscription (the cause of the old flaky failure)."""
    held = []
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **DESKTOP)
    ctx.route_web_socket(lambda url: "/realtime/" in url, lambda ws: held.append((socket or SlowSocket)(ws)))
    page = ctx.new_page()
    page.errors = []
    page.on("pageerror", lambda e: page.errors.append(str(e)))
    page.goto(BASE_URL)
    login_admin(page)
    page.click(f"#tabs .tab[data-tab={tab}]")
    page.wait_for_selector(ready_selector)
    return ctx, page, held


def test_change_before_the_live_channel_connects_still_shows_on_the_dashboard(browser, admin_jwt):
    ctx, page, held = open_with_live_channel_held(browser, "dashboard", "#stat-total[data-value]")
    total = int(stats(page)["total"])
    assert held, "the live channel was not opened"
    sapi.create_invite(admin_jwt, P + "قبل-الاتصال")  # made while the channel is still connecting
    for ws in held:
        ws.connect_to_server()
    wait_stat(page, "total", total + 1)
    assert not page.errors, page.errors
    ctx.close()


@pytest.mark.parametrize("tab", ["dashboard", "invites"])
def test_change_before_the_server_confirms_watching_still_shows(browser, admin_jwt, tab):
    ready = "#stat-total[data-value]" if tab == "dashboard" else "#invite-count"
    ctx, page, held = open_with_live_channel_held(browser, tab, ready, LateWatchSocket)
    for _ in range(100):  # until the server's confirmation is being held (the join itself was answered)
        if held and held[0].held:
            break
        page.wait_for_timeout(50)
    assert held and held[0].held, "no confirmation from the server"
    page.wait_for_load_state("networkidle")
    name = P + "قبل-التأكيد-" + tab
    sapi.create_invite(admin_jwt, name)
    page.wait_for_timeout(500)
    held[0].connect_to_server()
    if tab == "dashboard":
        page.locator(".dash-row", has_text=name).wait_for(timeout=5000)
    else:
        page.locator("#invite-list li", has_text=name).wait_for(timeout=5000)
    assert not page.errors, page.errors
    ctx.close()


class DroppableSocket:
    """A normal realtime socket that the test can cut, as when a phone loses its network for a moment."""
    def __init__(self, ws):
        self.ws, self.server = ws, ws.connect_to_server()
        self.watching = False
        ws.on_message(lambda m: self.server.send(m))
        self.server.on_message(self.to_page)

    def to_page(self, m):
        if '"system"' in m and "Subscribed to PostgreSQL" in m:
            self.watching = True
        self.ws.send(m)

    def drop(self):
        self.ws.close(code=4000, reason="network lost")
        self.server.close()


def test_change_while_the_connection_is_down_shows_after_it_returns(browser, admin_jwt):
    ctx, page, held = open_with_live_channel_held(browser, "dashboard", "#stat-total[data-value]", DroppableSocket)
    for _ in range(100):
        if held and held[-1].watching:
            break
        page.wait_for_timeout(50)
    assert held and held[-1].watching
    total = int(stats(page)["total"])
    held[-1].drop()
    sapi.create_invite(admin_jwt, P + "أثناء-الانقطاع")  # made while the dashboard has no live connection
    page.wait_for_timeout(300)
    assert stats(page)["total"] == str(total)
    wait_stat(page, "total", total + 1, timeout=20000)  # the client reconnects by itself (1-2 s backoff)
    assert len(held) >= 2, "the dashboard did not reconnect"
    assert not page.errors, page.errors
    ctx.close()


def test_change_before_the_live_channel_connects_still_shows_in_the_invites_list(browser, admin_jwt):
    ctx, page, held = open_with_live_channel_held(browser, "invites", "#invite-count")
    page.wait_for_load_state("networkidle")
    assert held, "the live channel was not opened"
    sapi.create_invite(admin_jwt, P + "قبل-الاتصال-قائمة")
    for ws in held:
        ws.connect_to_server()
    page.locator("#invite-list li", has_text=P + "قبل-الاتصال-قائمة").wait_for(timeout=5000)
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
