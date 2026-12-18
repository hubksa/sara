#!/usr/bin/env bash
# يجهّز مجلد الموقع المنشور: ملفات التطبيق فقط (لا وثائق ولا اختبارات ولا سجلات)،
# ويختم إصدار Service Worker برقم الحفظ في git حتى تصل كل نسخة جديدة للأجهزة تلقائياً.
# الاستخدام: scripts/build-site.sh <out-dir>   (GITHUB_SHA يحدده GitHub Actions)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:?usage: build-site.sh <out-dir>}"
SHA="${GITHUB_SHA:-$(git rev-parse HEAD)}"

rm -rf "$OUT"
mkdir -p "$OUT"/{css,js/views,vendor,fonts,assets/icons}
cp index.html manifest.webmanifest sw.js "$OUT"/
cp css/app.css "$OUT"/css/
cp js/*.js "$OUT"/js/
cp js/views/*.js "$OUT"/js/views/
cp vendor/*.js vendor/LICENSE-*.txt "$OUT"/vendor/
cp fonts/*.ttf fonts/OFL.txt "$OUT"/fonts/
cp assets/invitation-template.png assets/entry-pass-template.jpg "$OUT"/assets/
cp assets/icons/*.png "$OUT"/assets/icons/

sed -i "s/^const VERSION = '[^']*';/const VERSION = 'sara-${SHA:0:12}';/" "$OUT/sw.js"
grep -q "^const VERSION = 'sara-${SHA:0:12}';" "$OUT/sw.js" || { echo "VERSION stamp failed" >&2; exit 1; }

# كل ملف في قائمة التخزين يجب أن يكون موجوداً، وإلا يفشل تثبيت التطبيق على الأجهزة
for f in $(sed -n '/^const SHELL = \[/,/^\];/p' sw.js | grep -o "'[^']*'" | tr -d "'"); do
  [ "$f" = "./" ] || [ -f "$OUT/$f" ] || { echo "missing from site: $f" >&2; exit 1; }
done
echo "site ready: $OUT ($(find "$OUT" -type f | wc -l) files, VERSION sara-${SHA:0:12})"
