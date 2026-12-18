#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/.."
node --test tests/unit/*.test.mjs
python tests/e2e/smoke.py
python -m pytest tests/build tests/card tests/e2e -q "$@"
