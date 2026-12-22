"""Scanner accuracy and decode time over dozens of random codes, both templates, at the door's conditions.

Frames are simulated phone-camera frames (tests/lib/camsim.py) decoded by the site's own scanner code
(js/scanner.js, jsQR path: the one iPhones use) and, for comparison, by the previous scanner's method.
Times are measured on this computer; a phone is slower by a similar factor for both.
The table is written to test-output/scan-report.md.
"""
import base64, os, statistics
from pathlib import Path
import cv2, numpy as np
import pytest
import camsim
from test_qr_robustness import data_url_to_img

N = int(os.environ.get("SARA_BENCH_N", "30"))          # random codes per template
FRAMES = int(os.environ.get("SARA_BENCH_FRAMES", "2"))  # camera frames per code
SEED = int(os.environ.get("SARA_BENCH_SEED", "2026"))
QR = {"classic": ((454 * 2, 562 * 2), 41 * 9), "entry": ((390, 988), 41 * 4)}  # centre, side in card px
# Share of single frames the new scanner must read; other conditions are reported, and must not be worse than before.
REQUIRED = {"normal": 0.97, "whatsapp": 0.97, "screen": 0.95, "low-1": 0.95, "low-2": 0.90, "low-3": 0.95, "far": 0.95}
REPORT = Path(__file__).resolve().parents[2] / "test-output" / "scan-report.md"


def token(rng):
    return base64.urlsafe_b64encode(rng.bytes(16)).decode().rstrip("=")


def jpeg_url(img):
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 95])
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()


@pytest.fixture(scope="module")
def results(page):
    rng = np.random.default_rng(SEED)
    res = {}
    for tpl, (center, side) in QR.items():
        for i in range(N):
            t = token(rng)
            want = page.evaluate("t => cardTest.api.qrText(t)", t)
            card = data_url_to_img(page.evaluate("([t, p]) => cardTest.render('نورة بنت عبدالله القحطاني', t, null, p)", [t, tpl])["jpeg"])
            for cond in camsim.CONDITIONS:
                urls = [jpeg_url(camsim.frame(card, center, side, cond, rng)) for _ in range(FRAMES)]
                for mode in ("new", "old"):
                    got = page.evaluate("([u, m]) => cardTest.decodeFrames(u, m)", [urls, mode])
                    r = res.setdefault((tpl, cond, mode), {"ok": 0, "frames": 0, "codes": 0, "first": 0, "ms": []})
                    hits = [text == want for text, _ in got]
                    r["ok"] += sum(hits); r["frames"] += len(hits); r["codes"] += 1; r["first"] += any(hits)
                    r["ms"] += [ms for _, ms in got]
    write_report(res)
    return res


def write_report(res):
    pct = lambda a, b: f"{100 * a / b:.0f}%"
    lines = [f"# Scanner over {N} random codes per template, {FRAMES} camera frames each (seed {SEED})", "",
             "| Template | Condition | New: frames read | New: code read within the frames | New: decode ms (median / 95%) | Before: frames read | Before: decode ms (median) |",
             "|---|---|---|---|---|---|---|"]
    for (tpl, cond, mode), r in res.items():
        if mode != "new":
            continue
        o = res[(tpl, cond, "old")]
        ms = sorted(r["ms"])
        lines.append(f"| {tpl} | {cond} | {pct(r['ok'], r['frames'])} | {pct(r['first'], r['codes'])} | "
                     f"{statistics.median(ms):.0f} / {ms[int(0.95 * (len(ms) - 1))]:.0f} | {pct(o['ok'], o['frames'])} | {statistics.median(o['ms']):.0f} |")
    REPORT.parent.mkdir(exist_ok=True)
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n" + "\n".join(lines))


@pytest.mark.parametrize("tpl", list(QR))
@pytest.mark.parametrize("cond", list(camsim.CONDITIONS))
def test_scanner_reads_at_the_door(results, tpl, cond):
    new, old = results[(tpl, cond, "new")], results[(tpl, cond, "old")]
    rate, before = new["ok"] / new["frames"], old["ok"] / old["frames"]
    if cond in REQUIRED:
        assert rate >= REQUIRED[cond], f"{tpl}/{cond}: read {rate:.0%} of frames, need {REQUIRED[cond]:.0%}"
    assert rate >= before - 0.03, f"{tpl}/{cond}: {rate:.0%} now against {before:.0%} before"
