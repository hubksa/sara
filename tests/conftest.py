import sys
from pathlib import Path
import pytest
sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
from playwright.sync_api import sync_playwright  # noqa: E402


@pytest.fixture(scope="session")
def pw():
    with sync_playwright() as p:
        yield p


@pytest.fixture(scope="session")
def browser(pw):
    b = pw.chromium.launch(headless=True)
    yield b
    b.close()
