"""Test configuration: public values from js/config.js, secrets from _dev/.env (never committed)."""
import os, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE_URL = os.environ.get("SARA_BASE_URL", "http://127.0.0.1:8765/")


def load_env() -> dict:
    env = {}
    cfg = (ROOT / "js" / "config.js").read_text(encoding="utf-8")
    for key in ("SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"):
        m = re.search(key + r"\s*=\s*['\"]([^'\"]*)['\"]", cfg)
        env[key] = m.group(1) if m else ""
    f = ROOT / "_dev" / ".env"
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    env.update({k: v for k, v in os.environ.items() if k.startswith("SARA_")})
    return env
