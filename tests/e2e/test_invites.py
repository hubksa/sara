"""Creating, previewing, saving, renaming and deleting invitations (admin)."""
import urllib.parse
import cv2, numpy as np
from helpers import open_app, login_admin, DESKTOP
from cardio import preview_bytes, decode_bytes
import sapi

P = sapi.TEST_PREFIX
LINK = "HTTPS://HUBKSA.GITHUB.IO/sara#"


def db_by_name(jwt, name):
    s, b = sapi.rest(jwt, "GET", "invitations?select=*&name=eq." + urllib.parse.quote(name))
    return b


def open_invites(browser, device=None):
    ctx, page = open_app(browser, device) if device else open_app(browser)
    login_admin(page)
    page.click("#tabs .tab[data-tab=invites]")
    page.wait_for_selector("#invite-name")
    return ctx, page


def create(page, name):
    page.fill("#invite-name", name)
    page.click("#invite-create")
    page.wait_for_selector("#card-preview[src^='blob:']", timeout=15000)


def test_create_button_disabled_for_empty_name(browser, admin_jwt):
    ctx, page = open_invites(browser)
    assert page.is_disabled("#invite-create")
    page.fill("#invite-name", "    ")
    assert page.is_disabled("#invite-create")
    page.fill("#invite-name", P + "س")
    assert page.is_enabled("#invite-create")
    ctx.close()


def test_create_shows_card_with_real_token(browser, admin_jwt):
    ctx, page = open_invites(browser)
    create(page, P + "هند")
    rows = db_by_name(admin_jwt, P + "هند")
    assert len(rows) == 1
    assert decode_bytes(preview_bytes(page)) == LINK + rows[0]["token"]
    assert page.locator(".invite-row", has_text=P + "هند").count() == 1
    assert page.input_value("#invite-name") == "", "name field clears after creating"
    assert not page.errors, page.errors
    ctx.close()


def test_save_downloads_jpeg(browser, admin_jwt):
    ctx, page = open_invites(browser, DESKTOP)
    create(page, P + "ريم")
    with page.expect_download() as d:
        page.click("#card-save")
    dl = d.value
    assert dl.suggested_filename == f"دعوة-{P}ريم.jpg"
    raw = open(dl.path(), "rb").read()
    assert raw[:3] == b"\xff\xd8\xff"
    assert decode_bytes(raw) == LINK + db_by_name(admin_jwt, P + "ريم")[0]["token"]
    ctx.close()


def test_rename_keeps_same_qr(browser, admin_jwt):
    ctx, page = open_invites(browser)
    create(page, P + "لمى")
    token = db_by_name(admin_jwt, P + "لمى")[0]["token"]
    row = page.locator(".invite-row", has_text=P + "لمى")
    row.locator("[data-act=rename]").click()
    page.fill("#prompt-input", P + "لمى العمري")
    page.click(".dialog [data-ok]")
    page.wait_for_selector(f".invite-row:has-text('{P}لمى العمري')")
    page.wait_for_function("n => document.querySelector('.card-preview-name').textContent.trim() === n", arg=P + "لمى العمري")
    assert decode_bytes(preview_bytes(page)) == LINK + token
    assert db_by_name(admin_jwt, P + "لمى العمري")[0]["token"] == token
    ctx.close()


def test_delete_needs_confirmation_and_invalidates(browser, admin_jwt):
    ctx, page = open_invites(browser)
    create(page, P + "دانة")
    inv = db_by_name(admin_jwt, P + "دانة")[0]
    row = page.locator(".invite-row", has_text=P + "دانة")
    row.locator("[data-act=delete]").click()
    page.click(".dialog [data-cancel]")
    assert len(db_by_name(admin_jwt, P + "دانة")) == 1
    row.locator("[data-act=delete]").click()
    page.click(".dialog [data-ok]")
    page.wait_for_selector(f".invite-row:has-text('{P}دانة')", state="detached")
    assert db_by_name(admin_jwt, P + "دانة") == []
    s, b = sapi.rpc(admin_jwt, "lookup_token", {"p_token": inv["token"]})
    assert b["status"] == "invalid"
    ctx.close()


def test_list_filter(browser, admin_jwt):
    sapi.create_invite(admin_jwt, P + "منيرة")
    sapi.create_invite(admin_jwt, P + "عبير")
    ctx, page = open_invites(browser)
    page.wait_for_selector(f".invite-row:has-text('{P}منيرة')")
    page.fill("#invite-filter", "منيرة")
    assert page.locator(".invite-row:visible", has_text=P + "عبير").count() == 0
    assert page.locator(".invite-row:visible", has_text=P + "منيرة").count() == 1
    ctx.close()


def preview_info(page):
    raw = preview_bytes(page)
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    kind = "png" if raw[:4] == b"\x89PNG" else "jpeg" if raw[:2] == b"\xff\xd8" else "?"
    return kind, (img.shape[1], img.shape[0]), decode_bytes(raw)


def test_template_choice_at_create_and_same_code_in_both(browser, admin_jwt):
    ctx, page = open_invites(browser)
    assert page.get_attribute("#invite-tpl [data-tpl=classic]", "aria-pressed") == "true", "first template stays the default"
    page.click("#invite-tpl [data-tpl=entry]")
    create(page, P + "دخول")
    token = db_by_name(admin_jwt, P + "دخول")[0]["token"]
    assert preview_info(page) == ("png", (800, 1225), LINK + token)
    assert page.get_attribute("#card-save", "download") == "بطاقة دخول-" + P + "دخول.png"
    # switching template re-issues the same invitation's card in the other design
    page.click("#invite-tpl [data-tpl=classic]")
    page.wait_for_function("document.querySelector('#card-save').download.endsWith('.jpg')")
    assert preview_info(page) == ("jpeg", (1816, 2560), LINK + token)
    assert page.get_attribute("#card-save", "download") == "دعوة-" + P + "دخول.jpg"
    # cards opened from the list use the selected template too
    page.click("#invite-tpl [data-tpl=entry]")
    page.wait_for_function("document.querySelector('#card-save').download.endsWith('.png')")
    page.locator(".invite-row", has_text=P + "دخول").locator("[data-act=card]").click()
    page.wait_for_function("document.querySelector('#card-save').download.endsWith('.png')")
    assert preview_info(page)[2] == LINK + token
    assert len(db_by_name(admin_jwt, P + "دخول")) == 1, "switching template never creates a second invitation"
    assert not page.errors, page.errors
    ctx.close()


def test_entry_card_can_be_shared_as_file(browser, admin_jwt):
    ctx, page = open_invites(browser)
    page.click("#invite-tpl [data-tpl=entry]")
    create(page, P + "مشاركة-دخول")
    ok = page.evaluate("""async () => {
        const b = await (await fetch(document.querySelector('#card-preview').src)).blob();
        const f = new File([b], document.querySelector('#card-save').download, { type: b.type });
        return { type: f.type, name: f.name, size: f.size };
    }""")
    assert ok["type"] == "image/png" and ok["name"].endswith(".png") and ok["size"] > 100000
    ctx.close()
