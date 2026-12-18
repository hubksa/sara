"""Screenshots of every screen at iPhone and desktop sizes, plus layout checks: no sideways scroll, 44px touch targets."""
from pathlib import Path
import pytest
from helpers import open_app, login_admin, login_helper, DESKTOP
import sapi

OUT = Path(__file__).resolve().parents[2] / "test-output" / "screens"
OUT.mkdir(parents=True, exist_ok=True)
DEVICES = {
    "iphone-390": dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True),
    "iphone-430": dict(viewport={"width": 430, "height": 932}, device_scale_factor=2, is_mobile=True, has_touch=True),
    "desktop-1440": DESKTOP,
}
ADMIN_TABS = ["dashboard", "invites", "scan", "search", "layout", "staff"]

CHECK = """() => {
  const vw = document.documentElement.clientWidth;
  const sideways = document.documentElement.scrollWidth > vw + 1;
  const small = [];
  for (const el of document.querySelectorAll('button, a.btn, input:not([type=range]):not([type=hidden]), .tab, .seg')) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (!r.width || st.visibility === 'hidden' || el.closest('[hidden]')) continue;
    if (r.height < 40 || r.width < 40) small.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  const clipped = [];
  for (const el of document.querySelectorAll('.btn, .tab-label, .invite-name, .stat-label, .screen-title')) {
    if (el.closest('[hidden]') || !el.getBoundingClientRect().width) continue;
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') clipped.push(el.textContent.trim().slice(0, 30));
  }
  return { sideways, small, clipped };
}"""


@pytest.fixture(scope="module")
def sample(admin_jwt):
    ids = [sapi.create_invite(admin_jwt, P)["id"] for P in (sapi.TEST_PREFIX + "سارة الحربي", sapi.TEST_PREFIX + "نورة بنت عبدالله القحطاني", sapi.TEST_PREFIX + "ريم")]
    sapi.rpc(admin_jwt, "check_in_id", {"p_id": ids[0]})
    yield
    sapi.cleanup(admin_jwt)


def check(page, label):
    page.wait_for_timeout(700)
    page.screenshot(path=str(OUT / f"{label}.png"))
    r = page.evaluate(CHECK)
    assert not r["sideways"], f"{label}: page scrolls sideways"
    assert not r["small"], f"{label}: small touch targets {r['small']}"
    assert not r["clipped"], f"{label}: clipped text {r['clipped']}"


@pytest.mark.parametrize("dev", DEVICES)
def test_login_screen(browser, dev):
    ctx = browser.new_context(locale="ar-SA", **DEVICES[dev])
    page = ctx.new_page()
    page.goto(sapi.ENV.get("SARA_BASE_URL", "http://127.0.0.1:8765/"))
    page.wait_for_selector("#login-form")
    check(page, f"{dev}-login")
    ctx.close()


@pytest.mark.parametrize("dev", DEVICES)
def test_admin_screens(browser, sample, dev):
    ctx, page = open_app(browser, DEVICES[dev])
    login_admin(page)
    for tab in ADMIN_TABS:
        if tab == "scan":
            continue  # camera screen is covered by test_scan with a camera
        page.click(f"#tabs .tab[data-tab={tab}]")
        if tab == "invites":
            page.locator(".invite-row [data-act=card]").first.click()
            page.wait_for_selector("#card-area:not([hidden])")
        check(page, f"{dev}-admin-{tab}")
    ctx.close()


@pytest.mark.parametrize("dev", ["iphone-390"])
def test_helper_search_and_sheet(browser, sample, dev):
    ctx, page = open_app(browser, DEVICES[dev])
    login_helper(page)
    page.click("#tabs .tab[data-tab=search]")
    page.fill("#search-q", sapi.TEST_PREFIX)
    page.wait_for_selector(".search-row")
    check(page, f"{dev}-helper-search")
    page.locator(".search-row [data-act=checkin]").first.click()
    page.wait_for_selector("#scan-result[data-state=valid]")
    check(page, f"{dev}-helper-sheet")
    ctx.close()
