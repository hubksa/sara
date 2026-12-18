import sys
from pathlib import Path
import pytest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from env import BASE_URL  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402


@pytest.fixture(scope="session")
def page():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        pg = b.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(BASE_URL + "tests/card/harness.html")
        pg.wait_for_function("window.cardTestReady === true", timeout=10000)
        yield pg
        assert not errors, errors
        b.close()
