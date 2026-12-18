"""Smoke: the app shell loads in Arabic RTL, shows the sign-in form, and logs no console errors."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from env import BASE_URL
from playwright.sync_api import sync_playwright


def main():
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        page = b.new_page()
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE_URL)
        page.wait_for_load_state("networkidle")
        assert page.get_attribute("html", "dir") == "rtl", "html must be dir=rtl"
        assert page.get_attribute("html", "lang") == "ar", "html must be lang=ar"
        assert page.locator("form#login-form").is_visible(), "sign-in form not visible"
        assert page.locator("#login-user").is_visible() and page.locator("#login-pass").is_visible()
        assert not errors, f"console errors: {errors}"
        b.close()
    print("smoke: PASS")


if __name__ == "__main__":
    main()
