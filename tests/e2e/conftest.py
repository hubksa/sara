import pytest
import sapi


@pytest.fixture(scope="session")
def admin_jwt():
    t = sapi.admin_token()
    sapi.cleanup(t)
    yield t
    sapi.cleanup(sapi.admin_token())
