"""A device that already runs the previous published version receives this one.

The previous version is built from git (SARA_OLD_REF, default the restore-point tag) and served
on a local port; after it is installed, the same origin switches to the current build, like a deploy.
The admin's next opening of the app must end up on the new code only (never old shared files mixed
with new screens), and saving a layout there must keep the other template's settings.
"""
import functools, http.server, os, shutil, subprocess, tempfile, threading, urllib.parse
from pathlib import Path
import pytest
from env import ROOT
from helpers import IPHONE, login_admin
import sapi

OLD_REF = os.environ.get("SARA_OLD_REF", "v1-before-entry-template")
P = sapi.TEST_PREFIX


def _git(*args, cwd=ROOT):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)


def _build(src: Path, out: Path):
    r = subprocess.run(["bash", "scripts/build-site.sh", str(out)], cwd=src, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr


@pytest.fixture(scope="module")
def sites():
    if _git("rev-parse", "--verify", "-q", OLD_REF + "^{commit}").returncode != 0:
        pytest.skip(f"previous version {OLD_REF} not found")
    tmp = Path(tempfile.mkdtemp(prefix="sara-update-"))
    wt = tmp / "old-src"
    assert _git("worktree", "add", "--detach", str(wt), OLD_REF).returncode == 0
    try:
        _build(wt, tmp / "old")
        _build(ROOT, tmp / "new")
    finally:
        _git("worktree", "remove", "--force", str(wt))
    old_v = (tmp / "old/sw.js").read_text(encoding="utf-8").split("const VERSION = '")[1].split("'")[0]
    new_v = (tmp / "new/sw.js").read_text(encoding="utf-8").split("const VERSION = '")[1].split("'")[0]
    assert old_v != new_v
    yield {"old": tmp / "old", "new": tmp / "new", "old_v": old_v, "new_v": new_v}
    shutil.rmtree(tmp, ignore_errors=True)


class _Server:
    """Static server whose root can be switched, standing in for GitHub Pages during a deploy.

    Conditional requests are ignored: the stdlib server compares file times to the second, so a build
    made seconds after the previous one could be answered "304 Not Modified". GitHub Pages compares
    content (ETag), so a changed sw.js is always served in full.
    """

    def __init__(self, root):
        self.root = str(root)
        srv = self

        class H(http.server.SimpleHTTPRequestHandler):
            def translate_path(self, path):
                rel = urllib.parse.unquote(urllib.parse.urlsplit(path).path).lstrip("/")
                return os.path.join(srv.root, *[p for p in rel.split("/") if p not in ("", ".", "..")])

            def do_GET(self):
                del self.headers["If-Modified-Since"]
                del self.headers["If-None-Match"]
                super().do_GET()

            def log_message(self, *a):
                pass

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.httpd.server_port}/"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()


@pytest.fixture
def keep_layout(admin_jwt):
    s, b = sapi.rest(admin_jwt, "GET", "card_layout?id=eq.1&select=settings")
    before = b[0]["settings"]
    yield
    sapi.rest(sapi.admin_token(), "PATCH", "card_layout?id=eq.1", {"settings": before})


def _caches(page):
    return page.evaluate("caches.keys()")


def _wait_for_caches(page, want, timeout=30):
    for _ in range(timeout * 4):
        try:
            if _caches(page) == want:
                return
        except Exception:  # the page may be reloading
            pass
        page.wait_for_timeout(250)
    reg = page.evaluate("""navigator.serviceWorker.getRegistration().then(r => r && ({ installing: r.installing?.state,
        waiting: r.waiting?.state, active: r.active?.state, ctrl: !!navigator.serviceWorker.controller }))""")
    raise AssertionError(f"caches never became {want}: {_caches(page)}; registration {reg}")


def test_previous_version_device_moves_to_new_code_and_keeps_layouts(browser, sites, admin_jwt, keep_layout):
    classic = {"name": {"x": 454, "y": 440, "size": 40, "color": "#440301"}, "qr": {"x": 454, "y": 570, "size": 210}}
    sapi.rest(admin_jwt, "PATCH", "card_layout?id=eq.1", {"settings": classic})
    srv = _Server(sites["old"])
    ctx = browser.new_context(locale="ar-SA", timezone_id="Asia/Riyadh", **IPHONE)
    try:
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: m.type == "error" and not m.text.startswith("Failed to load resource") and errors.append(m.text))
        page.goto(srv.url)
        login_admin(page)
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=30000)
        assert _caches(page) == [sites["old_v"]]

        # Deploy: the same address now serves the new build. The admin opens the app again.
        srv.root = str(sites["new"])
        page.reload()
        page.wait_for_selector("#app:not([hidden])", timeout=25000)
        _wait_for_caches(page, [sites["new_v"]])
        page.wait_for_timeout(2000)  # whatever the new version does once it takes over happens here
        page.wait_for_selector("#app:not([hidden])", timeout=25000)

        # The screens changed by this version must work, with no error from mixed old/new files.
        page.click("#tabs .tab[data-tab=invites]")
        try:
            page.wait_for_selector("#invite-tpl .seg[data-tpl=entry]", timeout=10000)
        except Exception:
            raise AssertionError(f"new invites screen did not appear; errors={errors}") from None
        page.click("#invite-tpl .seg[data-tpl=entry]")
        page.fill("#invite-name", P + "تحديث")
        page.click("#invite-create")
        page.wait_for_selector("#card-preview[src^='blob:']", timeout=15000)
        size = page.eval_on_selector("#card-preview", "i => i.decode().then(() => [i.naturalWidth, i.naturalHeight])")
        assert size == [800, 1225]

        page.click("#tabs .tab[data-tab=layout]")
        page.wait_for_selector("#layout-tpl .seg[data-tpl=entry]", timeout=10000)
        page.click("#layout-tpl .seg[data-tpl=entry]")
        page.wait_for_selector("#layout-canvas[data-tpl=entry]")
        page.eval_on_selector("#name-size", "el => { el.value = 30; el.dispatchEvent(new Event('input', { bubbles: true })); }")
        page.click("#layout-save")
        page.wait_for_function("document.querySelector('#toast')?.textContent.includes('تم حفظ التنسيق')", timeout=15000)

        s, b = sapi.rest(admin_jwt, "GET", "card_layout?id=eq.1&select=settings")
        saved = b[0]["settings"]
        assert saved["name"] == classic["name"] and saved["qr"] == classic["qr"], "classic layout was overwritten"
        assert saved["entry"]["name"]["size"] == 30
        assert errors == []
    finally:
        ctx.close()
        srv.close()
