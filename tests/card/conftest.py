import pytest
from env import BASE_URL


@pytest.fixture(scope="session")
def page(browser):
    ctx = browser.new_context()
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(BASE_URL + "tests/card/harness.html")
    pg.wait_for_function("window.cardTestReady === true", timeout=10000)
    yield pg
    assert not errors, errors
    ctx.close()
