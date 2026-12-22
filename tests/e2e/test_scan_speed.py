"""A queue at the door: real invitations scanned one after another through the site, start to finish.

For each guest: time from the card appearing in front of the camera to the code being read (detection),
then the server's time to check the invitation and to confirm it, each measured on its own.
Both templates alternate; card positions and light vary a little from guest to guest.
The table is written to test-output/scan-e2e-report.md.
"""
import base64, os, statistics
from pathlib import Path
import cv2, numpy as np
import camsim
from fakecam import show, hide
from test_scan_flow import harness, card_frame, open_scan, state, scanning  # noqa: F401 (fixture)
import sapi

N = int(os.environ.get("SARA_QUEUE_N", "20"))
REPORT = Path(__file__).resolve().parents[2] / "test-output" / "scan-e2e-report.md"
QR = {"classic": ((454 * 2, 562 * 2), 41 * 9), "entry": ((390, 988), 41 * 4)}


def data_url_to_img(url):
    return cv2.imdecode(np.frombuffer(base64.b64decode(url.split(",", 1)[1]), np.uint8), cv2.IMREAD_COLOR)


def camera_view(harness, inv, tpl, rng, cond):
    out = harness.evaluate("([n, t, p]) => cardTest.render(n, t, null, p)", [inv["name"], inv["token"], tpl])
    center, side = QR[tpl]
    return camsim.frame(data_url_to_img(out["jpeg"]), center, side, cond, rng)


def test_a_queue_of_guests_is_checked_in_one_after_another(browser, harness, admin_jwt):
    rng = np.random.default_rng(31)
    invs = [sapi.create_invite(admin_jwt, f"{sapi.TEST_PREFIX}طابور-{i:02d}") for i in range(N)]
    ctx, page = open_scan(browser)
    rows = []
    for i, inv in enumerate(invs):
        tpl = "entry" if i % 2 else "classic"
        cond = ["normal", "low-1", "screen", "whatsapp"][i % 4]
        show(page, camera_view(harness, inv, tpl, rng, cond))
        assert state(page) == "valid", f"guest {i}"
        assert page.inner_text("#result-name").strip() == inv["name"]
        page.click("#confirm-checkin")
        assert state(page) == "ok", f"guest {i}"
        m = page.evaluate("""() => {
            const d = performance.getEntriesByName('sara:detect').at(-1);
            const s = performance.getEntriesByName('sara:server').slice(-2);
            return { detect: d.detail.at - __shown, decode: d.detail.decodeMs, frames: d.detail.frames, engine: d.detail.engine,
                     lookup: s[0].duration, confirm: s[1].duration, calls: s.map((e) => e.detail.call) };
        }""".replace("__shown", "window.__cam.shownAt"))
        assert m["calls"] == ["lookup", "confirm"]
        rows.append((tpl, cond, m))
        scanning(page, timeout=3000)
        hide(page)
        page.wait_for_timeout(200)
    ctx.close()

    checked = [sapi.get_invite(admin_jwt, inv["id"])["checked_in_at"] for inv in invs]
    assert all(checked), "every guest is recorded"
    write_report(rows)
    det = [r[2]["detect"] for r in rows]
    assert statistics.median(det) < 1000, det


def write_report(rows):
    def stat(xs):
        xs = sorted(xs)
        return f"{statistics.median(xs):.0f} / {xs[int(0.95 * (len(xs) - 1))]:.0f} / {xs[-1]:.0f}"
    lines = [f"# {len(rows)} guests in a row (both templates alternating), times in ms: median / 95% / slowest", "",
             "| Step | Time |", "|---|---|",
             f"| Card appears → code read (detection) | {stat([r[2]['detect'] for r in rows])} |",
             f"| Decoding the frame that was read | {stat([r[2]['decode'] for r in rows])} |",
             f"| Server: check the invitation | {stat([r[2]['lookup'] for r in rows])} |",
             f"| Server: confirm attendance | {stat([r[2]['confirm'] for r in rows])} |",
             "", "| # | Template | Condition | Detection | Attempts | Check | Confirm |", "|---|---|---|---|---|---|---|"]
    for i, (tpl, cond, m) in enumerate(rows):
        lines.append(f"| {i + 1} | {tpl} | {cond} | {m['detect']:.0f} | {m['frames']} | {m['lookup']:.0f} | {m['confirm']:.0f} |")
    REPORT.parent.mkdir(exist_ok=True)
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(lines[:9]))
