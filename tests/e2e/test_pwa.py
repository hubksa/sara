"""Installable app: manifest, icons, service worker, offline shell, and no private data in the cache."""
import json, urllib.request
from env import BASE_URL
from helpers import open_app, login_admin, IPHONE
import cv2, numpy as np


def get(path):
    with urllib.request.urlopen(BASE_URL + path, timeout=10) as r:
        return r.status, r.read()


def test_manifest_and_icons():
    s, raw = get("manifest.webmanifest")
    m = json.loads(raw)
    assert m["display"] == "standalone" and m["lang"] == "ar" and m["dir"] == "rtl"
    assert m["start_url"] == "./" and m["scope"] == "./"
    sizes = {}
    for icon in m["icons"]:
        s, data = get(icon["src"])
        img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
        w = int(icon["sizes"].split("x")[0])
        assert img.shape[0] == img.shape[1] == w, icon
        sizes[(w, icon.get("purpose", "any"))] = True
    assert (192, "any") in sizes and (512, "any") in sizes and (512, "maskable") in sizes


def test_ios_meta(browser):
    ctx, page = open_app(browser)
    assert page.locator("link[rel=manifest]").count() == 1
    href = page.get_attribute("link[rel=apple-touch-icon]", "href")
    s, data = get(href)
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
    assert img.shape[:2] == (180, 180)
    assert page.get_attribute("meta[name=apple-mobile-web-app-capable]", "content") == "yes"
    ctx.close()


def test_service_worker_offline_shell_and_clean_cache(browser):
    ctx, page = open_app(browser, IPHONE)
    page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true)")
    page.reload()
    page.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    login_admin(page)  # produce Supabase traffic while the worker is active
    page.click("#tabs .tab[data-tab=invites]")
    page.wait_for_selector("#invite-name")
    ctx.set_offline(True)
    page.reload()
    page.wait_for_selector("#app:not([hidden]), #login:not([hidden])", timeout=10000)
    assert page.evaluate("document.documentElement.dir") == "rtl"
    cached = page.evaluate("""async () => {
        const out = [];
        for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
        return out;
    }""")
    assert cached, "shell must be cached"
    leaked = [u for u in cached if ".supabase.co" in u]  # data from the project, not the bundled library file
    assert not leaked, leaked
    assert any(u.endswith("assets/entry-pass-template.png") for u in cached)
    assert not any("invitation-template" in u or u.endswith(".jpg") for u in cached), "the old template is no longer cached"
    ctx.set_offline(False)
    ctx.close()
