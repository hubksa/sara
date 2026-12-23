"""The published site: only the files the app needs, and a service-worker version unique to each deploy."""
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def build(tmp_path, sha):
    out = tmp_path / "site"
    subprocess.run(["bash", str(ROOT / "scripts" / "build-site.sh"), str(out)], cwd=ROOT, check=True,
                   env={"GITHUB_SHA": sha, "PATH": __import__("os").environ["PATH"]})
    return out


def test_version_is_stamped_per_deploy(tmp_path):
    a = (build(tmp_path / "a", "1111111aaaaaaa") / "sw.js").read_text(encoding="utf-8")
    b = (build(tmp_path / "b", "2222222bbbbbbb") / "sw.js").read_text(encoding="utf-8")
    assert re.search(r"const VERSION = 'sara-1111111aaaaa';", a)
    assert re.search(r"const VERSION = 'sara-2222222bbbbb';", b)


def test_site_holds_every_cached_file_and_nothing_private(tmp_path):
    out = build(tmp_path, "3333333ccccccc")
    files = {p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()}
    shell = re.findall(r"'([^']+)'", re.search(r"const SHELL = \[(.*?)\];", (out / "sw.js").read_text(encoding="utf-8"), re.S).group(1))
    missing = [f for f in shell if f not in ("./",) and f not in files]
    assert not missing, missing
    uncached = sorted(f for f in files if f.endswith(".js") and f not in shell and f != "sw.js")
    assert not uncached, f"app files missing from the offline list in sw.js: {uncached}"
    for bad in ("docs/", "tests/", "supabase/", "_dev/", ".superpowers/", ".github/", "scripts/", "test-output/"):
        assert not any(f.startswith(bad) for f in files), bad
    assert not any(f.endswith((".md", ".py", ".pyc", ".mjs", ".sh", ".log", ".env")) for f in files), sorted(files)
    pics = sorted(f for f in files if f.lower().endswith((".jpg", ".jpeg", ".png")) and not f.startswith("assets/icons/"))
    assert pics == ["assets/entry-pass-template.png"], pics  # the only card image: the old template and the loose photos stay out
    assert "ss.jpg" not in files and "IMG_4774.JPG" not in files
    # the published template is the original file, byte for byte
    assert (out / "assets/entry-pass-template.png").read_bytes() == (ROOT / "assets/entry-pass-template.png").read_bytes()
    assert "fonts/OFL.txt" in files, "the font licence travels with the font"
