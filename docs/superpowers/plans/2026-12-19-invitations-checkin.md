# نظام دعوات وحضور لقاء مصممات الأزياء – خطة التنفيذ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** موقع ثابت على GitHub Pages يصدر بطاقات دعوة برمز QR فريد، ويسجل الحضور بالمسح أو البحث مع منع التكرار في قاعدة البيانات، ويزامن لحظياً بين الأجهزة.

**Architecture:** واجهة HTML/CSS/JS بوحدات ES بلا خطوة بناء، وتتحدث مع Supabase. الصلاحيات ومنع التكرار في Postgres (RLS + دوال SECURITY DEFINER). إدارة حسابات المساعدين في Edge Function واحدة تحمل مفتاح الخدمة. البطاقة تُرسم على Canvas في المتصفح.

**Tech Stack:** Supabase (Postgres, Auth, Realtime, Edge Functions/Deno). المكتبات محفوظة في `vendor/` بإصدارات مثبتة: supabase-js 2.120.1 (UMD) وqrcode-generator 2.0.4 وjsQR 1.4.0. الاختبارات: Node 22 (`node --test` + fetch، بلا تبعيات) وPython Playwright 1.66 وOpenCV للفك المستقل.

**Spec:** `docs/superpowers/specs/2026-12-19-invitations-checkin-design.md`

## Global Constraints

- واجهة عربية بالكامل: `<html lang="ar" dir="rtl">`.
- عرض التواريخ: `Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', {timeZone:'Asia/Riyadh'})`. ميلادي بأرقام لاتينية مثل القالب، وليس هجرياً.
- الألوان: خلفية `#F7E8E0`، نص `#440301`، وردي `#A25E5D`/`#CA908E`، وذهبي للخطوط الرفيعة. بلا تدرجات ولا ظلال زخرفية ولا حركات غير لازمة. مناطق اللمس 44px على الأقل.
- القالب `assets/invitation-template.png` (908×1280) لا يُعدَّل. `ss.jpg` و`_dev/` و`.env*` لا تُرفع إلى git.
- لا مفاتيح سرية في المستودع. `js/config.js` يحمل رابط المشروع وanon key فقط.
- لا أسماء ولا رموز حقيقية في المستودع أو الاختبارات. أسماء الاختبار تبدأ بـ `اختبار-` وتُحذف في teardown.
- محتوى رمز QR: `SARA:` + الرمز (22 حرف base64url)، بمستوى تصحيح Q.
- الوقت المعروض لأي تسجيل حضور هو `checked_in_at` من الخادم، لا وقت الجهاز.
- لا خصائص خارج المتطلبات: لا تصدير، ولا مدفوعات، ولا لقاءات متعددة، ولا حذف حسابات من الواجهة.
- كل مرحلة تنتهي باختباراتها ناجحة قبل الانتقال للتالية.

## Review Focus

1. **اسم طويل جداً** (أربعة مقاطع، 40 حرفاً أو أكثر): يُصغَّر الخط ليبقى داخل المساحة ولا يتداخل مع الرمز. اختبار في المهمة 2.
2. **انقطاع الشبكة أو انتهاء الجلسة أثناء التأكيد:** تظهر رسالة خطأ واضحة ولا تظهر "تم" أبداً، والبيانات لا تتغير. اختبار في المهمة 8.
3. **بقاء البطاقة أمام الكاميرا بعد القراءة:** لا تُقرأ مرة ثانية ولا تتراكم النوافذ. المسح يتوقف حتى إغلاق النتيجة. اختبار في المهمة 8.
4. **مساعد عُطِّل وجلسته مفتوحة:** كل دوال الحضور ترفضه فوراً. اختبار في المهمة 4.
5. **اسم مكرر أو بمسافات زائدة أو فارغ:** الاسم المكرر يأخذ رمزاً مختلفاً، والمسافات تُقص، والفارغ يُرفض في القاعدة والواجهة معاً. اختبار في المهمة 3.

---

## File Structure

```
index.html                     الهيكل وتبويبات الواجهة
manifest.webmanifest, sw.js    PWA
css/app.css                    كل التنسيق
js/config.js                   SUPABASE_URL, SUPABASE_ANON_KEY (عامّان)
js/sb.js                       إنشاء عميل Supabase
js/api.js                      كل استدعاءات البيانات (لا يستدعي sb أي ملف آخر)
js/format.js                   تنسيق الوقت والنِّسب
js/card.js                     رسم البطاقة وتنسيقها الافتراضي وترميز وفك محتوى QR
js/scanner.js                  الكاميرا والقراءة
js/app.js                      الدخول والتوجيه حسب الدور وRealtime
js/views/{dashboard,invites,scan,search,layout,staff}.js
vendor/{supabase.js,qrcode.js,jsQR.js}
fonts/<arabic>.woff2 + OFL.txt
assets/invitation-template.png, assets/icons/*.png
supabase/schema.sql            جداول + RLS + دوال + Realtime (يُلصق في SQL Editor)
supabase/functions/manage-staff/index.ts
tests/db/*.test.mjs            اختبارات الخادم الحقيقي (node --test)
tests/card/*.py, tests/e2e/*.py  Playwright
tests/lib/env.mjs, tests/lib/env.py  قراءة _dev/.env
```

ملف `_dev/.env` (مُتجاهَل في git) يحمل: `SARA_ADMIN_EMAIL` و`SARA_ADMIN_PASSWORD` و`SARA_QA_HELPER_PASSWORD`.

---

### Task 1: الهيكل والمكتبات وأداة الاختبار

**Files:** Create `index.html`, `css/app.css`, `js/config.js` (قيم مؤقتة فارغة)، `js/sb.js`، `vendor/*`، `tests/e2e/smoke.py`، `tests/lib/env.py`، `tests/lib/env.mjs`.

**Interfaces:**
- Produces: `sb` من `js/sb.js` (عميل Supabase مع `persistSession:true` و`autoRefreshToken:true`)، ودالة `load_env()` في `tests/lib/env.py` و`loadEnv()` في `tests/lib/env.mjs` تعيدان القيم من `_dev/.env` ومن `js/config.js`.

- [ ] تنزيل المكتبات الثلاث من npm registry بالإصدارات أعلاه إلى `vendor/` وتسجيل SHA-256 لكل منها في `vendor/VERSIONS.txt`.
- [ ] اختبار `tests/e2e/smoke.py`: يفتح `http://localhost:8080/` ويتحقق من `dir=rtl` ومن ظهور نموذج الدخول ومن عدم وجود أخطاء في console. شغّله وتأكد أنه يفشل.
- [ ] كتابة هيكل `index.html` (نموذج الدخول فقط الآن) و`css/app.css` الأساسي.
- [ ] التشغيل: `python ~/.claude/skills/webapp-testing/scripts/with_server.py --server "python -m http.server 8080" --port 8080 -- python tests/e2e/smoke.py`. المتوقع PASS.
- [ ] Commit.

### Task 2: رسم البطاقة ومتانة رمز QR

**Files:** Create `js/card.js`، `fonts/*`، `tests/card/harness.html`، `tests/card/test_qr_robustness.py`، `tests/card/test_layout_fit.py`.

**Interfaces:**
- Produces (`js/card.js`):
  - `DEFAULT_LAYOUT = {name:{x:454,y:420,size:38,color:'#440301'}, qr:{x:454,y:548,size:200}}`: إحداثيات المركز بوحدات القالب 908×1280. حجم الرمز يشمل الهامش الهادئ.
  - `qrPayload(token: string): string` تعيد `'SARA:'+token`.
  - `parsePayload(text: string): string|null` تعيد الرمز إن طابق `^SARA:[A-Za-z0-9_-]{22}$`، وإلا null.
  - `loadTemplate(): Promise<HTMLImageElement>`
  - `renderCard({name, token, layout, template, scale=2}): HTMLCanvasElement`
  - `cardBlob(canvas): Promise<Blob>` بصيغة JPEG وجودة 0.92.
  - `fitNameSize(ctx, name, size, maxWidth): number`
- رسم الرمز: وحدات بلون `layout.name.color`، وهامش هادئ 4 وحدات بلون الخلفية، والبكسلات محاذاة لعدد صحيح عند scale=2.

- [ ] **اختيار الخط:** رسم الجملة "هذا رمز الدخول الخاص بكِ" بأربعة خطوط OFL مرشحة (Tajawal وIBM Plex Sans Arabic وNoto Sans Arabic وReadex Pro) بجانب القالب، واختيار الأقرب بصرياً. يُحفظ ملف woff2 واحد مع OFL.txt.
- [ ] **كتابة الاختبار** `test_qr_robustness.py`:
  - يرسم بطاقات لأسماء: "سارة"، و"نورة بنت عبدالله بن محمد آل سعود القحطاني"، واسم بتشكيل.
  - لكل بطاقة يطبّق الضغطات: الأصل، و1600px/JPEG q80، و1280px/q70، و1024px/q60، و800px/q50.
  - يفك الرمز بـ `cv2.QRCodeDetector` وبـ jsQR (داخل الصفحة).
  - الشرط: `decoded == 'SARA:'+token` في كل الحالات حتى 1024/q60. حالة 800/q50 تُطبع نتيجتها.
  - شغّله وتأكد أنه يفشل.
- [ ] **كتابة الاختبار** `test_layout_fit.py`: الاسم الطويل يبقى عرضه ضمن 760px (بوحدات القالب)، وصندوقه لا يتقاطع مع صندوق الرمز، وبكسلات القالب خارج صندوقي الاسم والرمز تطابق القالب الأصلي.
- [ ] تنفيذ `js/card.js`.
- [ ] تشغيل الاختبارين. المتوقع PASS. إن فشل الضغط: تكبير الرمز الافتراضي، وإلا مربع فاتح خلفه حسب الوثيقة.
- [ ] حفظ بطاقة معاينة لصاحبة المشروع في `test-output/`.
- [ ] Commit.

### Task 3: قاعدة البيانات والصلاحيات (يتطلب مشروع Supabase)

**Files:** Create `supabase/schema.sql`، `tests/db/admin.test.mjs`، `tests/lib/api.mjs` (fetch خام لـ auth وrest وrpc).

**Interfaces:**
- Produces (SQL، كل الدوال SECURITY DEFINER مع `set search_path = public`، و`revoke execute … from public, anon` و`grant … to authenticated`):
  - `staff(user_id uuid pk references auth.users on delete cascade, username text unique not null, role text check in ('admin','helper'), active bool default true, created_at timestamptz default now())`
  - `invitations(id uuid pk default gen_random_uuid(), name text not null check (length(btrim(name)) between 1 and 100), token text unique not null default <16 random bytes base64url>, created_at, updated_at, checked_in_at timestamptz, checked_in_by uuid references auth.users on delete set null)`. Trigger يقص الاسم ويحدّث `updated_at`، ويمنع تغيير `token` بعد الإنشاء.
  - `card_layout(id int pk check (id=1), settings jsonb not null default '{}', updated_at)` مع صف أولي.
  - `is_active_staff() → bool`، `is_admin() → bool`.
  - `lookup_token(p_token text) → jsonb {status:'valid'|'already'|'invalid', id?, name?, checked_in_at?}`
  - `check_in_token(p_token text) → jsonb {status:'ok'|'already'|'invalid', id?, name?, checked_in_at?}`
  - `check_in_id(p_id uuid) → jsonb` بنفس الشكل.
  - `search_invitations(p_q text) → table(id uuid, name text, checked_in_at timestamptz)`: ILIKE، و50 نتيجة كحد أقصى، وترفض q أقل من حرف واحد.
  - `undo_check_in(p_id uuid) → jsonb {status:'ok'|'not_checked_in'|'invalid'}` للأدمن فقط.
  - كل الدوال ترفع `exception 'forbidden'` عند فشل `is_active_staff()` (أو `is_admin()` للتراجع).
  - RLS: `invitations` وcard_layout كل العمليات لـ `is_admin()`. `staff` قراءة `user_id = auth.uid() or is_admin()`، ولا كتابة.
  - `alter publication supabase_realtime add table invitations`.
- Produces (`tests/lib/api.mjs`): `signIn(email,pw) → {token, userId}`، `rpc(jwt, fn, args) → {status, body}`، `rest(jwt, method, path, body?) → {status, body}`.

- [ ] **كتابة** `admin.test.mjs`:
  - `anon_cannot_read_or_rpc`: anon يقرأ `invitations` فيحصل على `[]`، و`lookup_token` تعيد 401/403.
  - `admin_create_unique_tokens`: إنشاء "اختبار-سارة" مرتين فيعطي رمزين مختلفين بطول 22.
  - `name_trimmed_and_empty_rejected`: `'  اختبار-ن  '` يُحفظ `'اختبار-ن'`، و`'   '` يُرفض.
  - `check_in_flow`: `lookup` يعيد valid، ثم `check_in_token` يعيد ok، ثم يعيد already بنفس `checked_in_at`، ثم `lookup` يعيد already.
  - `concurrent_20`: عشرون `check_in_token` متوازية تعطي `ok` مرة واحدة بالضبط و`already` تسع عشرة مرة.
  - `undo_reactivates`: `undo_check_in` ثم `check_in_token` يعيد ok.
  - `rename_keeps_token`: تعديل الاسم يبقي الرمز، و`lookup` يعيد الاسم الجديد.
  - `delete_invalidates`: بعد الحذف `lookup` و`check_in_token` تعيدان invalid.
  - `token_immutable`: PATCH للرمز يفشل.
  - `foreign_qr`: `lookup_token('abc')` تعيد invalid.
  - teardown يحذف كل `اختبار-%`.
- [ ] تشغيل الاختبار على المشروع قبل تنفيذ SQL. المتوقع FAIL.
- [ ] كتابة `schema.sql`، وتنفيذه من صاحبة المشروع في SQL Editor، ثم ترقية حساب الأدمن.
- [ ] `node --test tests/db/`. المتوقع PASS.
- [ ] Commit.

### Task 4: Edge Function للمساعدين وصلاحيات المساعد

**Files:** Create `supabase/functions/manage-staff/index.ts`، `tests/db/helper.test.mjs`.

**Interfaces:**
- Produces: `POST {SUPABASE_URL}/functions/v1/manage-staff` مع `Authorization: Bearer <admin jwt>`.
  - الجسم `{action:'create', username, password}` يعيد `{user_id, username}`.
  - الجسم `{action:'set_active', user_id, active}` يعيد `{ok:true}`.
  - الأخطاء: 401 لغير المسجل، و403 لغير الأدمن، و400 لمدخلات غير صالحة، و409 لاسم موجود.
  - `username` يطابق `^[a-z0-9_.]{3,30}$`، و`password` 8 أحرف على الأقل.
  - البريد الداخلي `<username>@staff.sara.local`. يُتحقق في الاختبار أن GoTrue يقبله، وإلا يُستبدل بنطاق مقبول ويُوثَّق.
  - التعطيل: `active=false` في `staff` + `ban_duration:'876000h'`، والتفعيل `'none'`.
  - لا يمكن تعطيل حساب أدمن.
  - CORS يقبل `https://hubksa.github.io` و`http://localhost:8080`.
- حساب الاختبار الثابت `qa_helper` بكلمة المرور من `_dev/.env`.

- [ ] **كتابة** `helper.test.mjs`:
  - `helper_cannot_create_staff` → 403.
  - `anon_cannot_call` → 401.
  - `helper_can_lookup_checkin_search`.
  - `helper_cannot_read_table_or_tokens`: select يعيد `[]`.
  - `helper_cannot_insert_update_delete` يُرفض.
  - `helper_cannot_undo` → forbidden.
  - `helper_cannot_write_layout_or_staff` يُرفض.
  - `disabled_helper_blocked_with_open_session`: جلسة مفتوحة، ثم الأدمن يعطّل، ثم `check_in_token` يعيد forbidden ويفشل تسجيل الدخول الجديد.
  - `reenable_restores`.
  - `admin_cannot_be_disabled` → 400.
- [ ] تشغيل الاختبار. المتوقع FAIL (الدالة غير منشورة).
- [ ] كتابة الدالة، ونشرها من صاحبة المشروع عبر لوحة Edge Functions.
- [ ] `node --test tests/db/`. المتوقع PASS للمهمتين 3 و4.
- [ ] Commit.

### Task 5: الدخول وهيكل التطبيق حسب الدور

**Files:** Create `js/app.js`، `js/api.js`، `js/format.js`. Modify `index.html`، `css/app.css`. Test `tests/e2e/test_auth.py`.

**Interfaces:**
- Produces (`js/api.js`، كلها async وترمي `Error(message عربي)` عند الفشل):
  - `signIn(login, password)`: login بلا `@` يصبح `<login>@staff.sara.local`.
  - `signOut()`، `getMe() → {userId, username, role, active}|null`.
  - `lookupToken(token)`، `checkInToken(token)`، `checkInId(id)`، `searchInvitations(q)`، `undoCheckIn(id)`.
  - `listInvitations() → [{id,name,token,created_at,checked_in_at}]`، `createInvitation(name)`، `renameInvitation(id, name)`، `deleteInvitation(id)`.
  - `getLayout() → layout` (يدمج مع `DEFAULT_LAYOUT`)، `saveLayout(layout)`.
  - `listStaff()`، `createHelper(username, password)`، `setHelperActive(userId, active)`.
  - `subscribeInvitations(onChange) → unsubscribe`.
- Produces (`js/format.js`): `fmtDateTime(iso) → string`، `pct(a, b) → '0%'..'100%'`.
- Produces (`js/app.js`): التبويبات للأدمن `dashboard|invites|scan|search|layout|staff`، وللمساعد `scan|search`. كل view يصدّر `mount(el, ctx)` و`unmount()`.

- [ ] **كتابة** `test_auth.py`:
  - كلمة مرور خاطئة تعطي رسالة عربية.
  - الأدمن يرى 6 تبويبات.
  - `qa_helper` يرى تبويبين فقط.
  - تحديث الصفحة يبقي الجلسة.
  - تسجيل الخروج يعيد نموذج الدخول.
  - المساعد المعطّل يرى رسالة "الحساب معطّل".
- [ ] تشغيله. المتوقع FAIL.
- [ ] تنفيذ الملفات.
- [ ] تشغيله. المتوقع PASS.
- [ ] Commit.

### Task 6: إدارة الدعوات وإصدار البطاقة

**Files:** Create `js/views/invites.js`. Test `tests/e2e/test_invites.py`.

**Interfaces:** يستهلك `api.*Invitation*` و`card.renderCard/cardBlob/loadTemplate` و`getLayout`.

- السلوك:
  - حقل اسم وزر "إنشاء الدعوة"، ثم معاينة البطاقة مع "حفظ الصورة" و"مشاركة".
  - المشاركة: `navigator.canShare({files})` ثم `navigator.share`، وإلا يُخفى الزر ويبقى الحفظ.
  - اسم ملف الحفظ: `دعوة-<الاسم>.jpg`.
  - القائمة: بحث محلي، وحالة الحضور، وتعديل الاسم (يعيد إصدار المعاينة بنفس الرمز)، وحذف بتأكيد صريح.

- [ ] **كتابة** `test_invites.py`:
  - إنشاء "اختبار-هند" يعرض معاينة يفك رمزها cv2 إلى `SARA:<token من القاعدة>`.
  - الحفظ ينزّل ملف JPEG.
  - التعديل إلى "اختبار-هند٢" يبقي الرمز المفكوك نفسه.
  - الحذف يتطلب تأكيداً ويزيل الصف، ويصبح `lookup` للرمز invalid.
  - زر الإنشاء معطّل مع اسم فارغ.
- [ ] FAIL، ثم التنفيذ، ثم PASS، ثم Commit.

### Task 7: التحكم في تنسيق البطاقة

**Files:** Create `js/views/layout.js`. Test `tests/e2e/test_layout.py`.

- السلوك:
  - معاينة حية للبطاقة باسم نموذجي "اسم المدعوة" غير محفوظ في القاعدة.
  - سحب الاسم والرمز بالإصبع أو الفأرة باستخدام Pointer Events.
  - منزلقات لحجم الخط وحجم الرمز، ومنتقي لون للخط.
  - "حفظ التنسيق" و"استعادة الافتراضي".
  - حد أدنى لحجم الرمز 160 بوحدات القالب. الحد مستنتج من اختبار المهمة 2: أصغر حجم نجح في 1024/q60، مقرّب للأعلى.
  - الرمز لا يخرج عن حدود الصورة.

- [ ] **كتابة** `test_layout.py`:
  - السحب يغيّر `layout.qr.x/y`.
  - الحفظ ثم إعادة التحميل يبقي القيم.
  - بطاقة جديدة تُرسم بالتنسيق المحفوظ.
  - المساعد لا يرى التبويب، و`saveLayout` منه يُرفض (من المهمة 4).
- [ ] FAIL، ثم التنفيذ، ثم PASS، ثم Commit.

### Task 8: المسح وتأكيد الحضور

**Files:** Create `js/scanner.js`، `js/views/scan.js`. Test `tests/e2e/test_scan.py`، `tests/lib/y4m.py`.

**Interfaces:**
- Produces: `startScanner(videoEl, onText: (text)=>void) → Promise<stop()>`.
  - `facingMode:'environment'`، وتحليل الإطارات على canvas بعرض 640px تقريباً عبر `requestAnimationFrame`.
  - يتوقف عن الاستدعاء بعد أول قراءة حتى `resume()`.
  - يعيد كائناً `{stop, resume}`.
- Produces: `make_y4m(png_path, out_path, seconds=3)` لتحويل صورة البطاقة إلى فيديو كاميرا وهمي لـ Chromium (`--use-fake-device-for-media-stream --use-file-for-fake-video-capture`).
- السلوك:
  - `lookupToken` ثم نافذة النتيجة:
    - valid: الاسم + "تأكيد الحضور".
    - already: الاسم + "سجلت حضورها مسبقاً" + الوقت، بلا زر تأكيد.
    - invalid: "الدعوة غير صالحة".
  - التأكيد يستدعي `checkInToken`، فإن عاد already يُعرض تنبيه "سجلت مسبقاً" (حالة السباق).
  - أي خطأ شبكة يعرض "تعذر الاتصال، حاول مجدداً" دون تغيير الحالة.
  - رفض إذن الكاميرا يعرض شرحاً عربياً لتفعيلها.

- [ ] **كتابة** `test_scan.py` باستخدام الكاميرا الوهمية:
  - `scan_valid_then_confirm`: يظهر الاسم، ولا يُسجل شيء قبل الضغط (تحقق من القاعدة)، ثم الضغط يجعل القاعدة تحمل `checked_in_at`.
  - `scan_already`: يظهر التنبيه والوقت، ولا يوجد زر تأكيد.
  - `scan_deleted_invalid`.
  - `scan_foreign_qr_invalid`: QR بمحتوى `https://example.com`.
  - `no_rescan_while_open`: يبقى الفيديو 3 ثوانٍ وتظهر نافذة واحدة فقط وطلب `lookup_token` واحد.
  - `offline_confirm_shows_error`: `context.set_offline(True)` قبل التأكيد يعرض رسالة الخطأ، والقاعدة لم تتغير.
  - `two_devices_same_time`: سياقان يمسحان الرمز ويضغطان تأكيد معاً، فينجح واحد ويرى الآخر "سجلت مسبقاً".
- [ ] FAIL، ثم التنفيذ، ثم PASS، ثم Commit.

### Task 9: التسجيل اليدوي بالبحث

**Files:** Create `js/views/search.js`. Test `tests/e2e/test_search.py`.

- السلوك:
  - حقل بحث بتأخير 250ms يستدعي `searchInvitations`.
  - كل نتيجة تعرض الاسم والحالة، وزر "تأكيد الحضور" للمتبقيات فقط.
  - الضغط يفتح تأكيداً بالاسم ثم يستدعي `checkInId` بنفس رسائل المسح.

- [ ] **كتابة** `test_search.py`:
  - المساعد يبحث "اختبار-ري" ويؤكد، فتتحدث القاعدة.
  - إعادة التأكيد من جهاز آخر تعطي "سجلت مسبقاً".
  - نتيجة بلا مطابقات تعرض "لا توجد نتائج".
- [ ] FAIL، ثم التنفيذ، ثم PASS، ثم Commit.

### Task 10: لوحة التحكم والمزامنة اللحظية والتراجع

**Files:** Create `js/views/dashboard.js`. Test `tests/e2e/test_dashboard.py`.

- السلوك:
  - أربعة أرقام: الإجمالي، والحاضرات، والمتبقيات، والنسبة.
  - قائمة كل المدعوات: الحاضرات أولاً بالأحدث، ثم المتبقيات أبجدياً، مع الحالة ووقت الحضور.
  - تصفية: الكل / حاضرات / متبقيات.
  - زر "تراجع" للأدمن على كل حاضرة، مع تأكيد.
  - Realtime: `subscribeInvitations` تحدّث اللوحة، وعند `SUBSCRIBED` بعد انقطاع يُعاد الجلب كاملاً.

- [ ] **كتابة** `test_dashboard.py`:
  - `realtime_sync`: سياق أدمن على اللوحة وسياق مساعد يؤكد حضوراً، فتتغير اللوحة خلال 5 ثوانٍ دون تحديث، وتظهر النسبة الصحيحة.
  - `undo`: التراجع يعيد المدعوة إلى المتبقيات وتعمل بطاقتها مجدداً.
  - `persistence`: إغلاق المتصفح وفتحه يبقي الجلسة والبيانات.
- [ ] FAIL، ثم التنفيذ، ثم PASS، ثم Commit.

### Task 11: إدارة المساعدين

**Files:** Create `js/views/staff.js`. Test `tests/e2e/test_staff.py`.

- السلوك:
  - نموذج: اسم مستخدم، وكلمة مرور مع زر توليد عشوائي.
  - قائمة المساعدين بالحالة، وزر تعطيل أو تفعيل.
  - رسائل عربية لأخطاء 400 و409.

- [ ] **كتابة** `test_staff.py`:
  - تعطيل `qa_helper` من الواجهة يجعل دخوله يفشل.
  - التفعيل يعيده.
  - اسم موجود يعرض "اسم المستخدم مستخدم".

  لا يُنشأ في الاختبار أي حساب غير `qa_helper`.
- [ ] FAIL، ثم التنفيذ، ثم PASS، ثم Commit.

### Task 12: PWA

**Files:** Create `manifest.webmanifest`، `sw.js`، `assets/icons/{192,512,maskable-512,apple-180}.png` (من الشريطة في القالب). Modify `index.html`. Test `tests/e2e/test_pwa.py`.

- المواصفات:
  - `start_url:"./"`، `scope:"./"`، `display:"standalone"`، `dir:"rtl"`، `lang:"ar"`، `theme_color:"#F7E8E0"`.
  - meta لـ iOS: `apple-mobile-web-app-capable` و`apple-touch-icon`.
  - `sw.js`: cache-first لملفات الواجهة بمفتاح `sara-v<N>`، ولا يعترض أي طلب لنطاق Supabase.
  - تحديث الإصدار يحذف ذاكرة التخزين القديمة.

- [ ] **كتابة** `test_pwa.py`:
  - الـ manifest صالح.
  - الـ SW مسجّل.
  - بعد `set_offline` تُحمَّل الواجهة.
  - لا يوجد في Cache Storage أي رابط supabase.
- [ ] FAIL، ثم التنفيذ، ثم PASS، ثم Commit.

### Task 13: المراجعة البصرية وجودة الواجهة

**Files:** Modify `css/app.css` والـ views حسب النتائج. Test `tests/e2e/screens.py`.

- [ ] `screens.py`: لقطات لكل تبويب وكل نافذة نتيجة بمقاسات 390×844 و430×932 و1440×900 إلى `test-output/screens/`.
- [ ] فحص اللقطات بصرياً: لا تمرير أفقي، ولا نص مقصوص، ومحاذاة RTL، ومناطق لمس ≥44px، وتباين ≥4.5:1.
- [ ] تشغيل مهارة web-design-guidelines على `index.html css/ js/`.
- [ ] إصلاح كل ملاحظة، ثم إعادة اللقطات وكل اختبارات e2e. المتوقع PASS.
- [ ] Commit.

### Task 14: النشر والتحقق النهائي والتنظيف

- [ ] فحص المستودع قبل الدفع:
  - `git ls-files` لا يحتوي `ss.jpg` ولا `_dev` ولا `.env` ولا `test-output`.
  - grep عن `service_role|SARA_ADMIN_PASSWORD|eyJ…` لا يجد إلا anon key في `js/config.js`.
- [ ] الدفع إلى `main`، وتفعيل GitHub Pages (فرع main، المجلد الجذري) من صاحبة المشروع.
- [ ] تشغيل `smoke.py` و`test_auth.py` و`test_scan.py` ضد `https://hubksa.github.io/sara/`.
- [ ] تشغيل كل الاختبارات مرة أخيرة.
- [ ] التنظيف:
  - حذف كل `اختبار-%` والتحقق أن `select count(*)` يساوي 0.
  - إرجاع `card_layout` إلى القيم المعتمدة.
  - تعطيل `qa_helper` وطلب حذفه من صاحبة المشروع عبر لوحة Authentication.
- [ ] تسليم قائمة الاختبار اليدوي على الآيفون: الكاميرا في Safari وفي التطبيق المثبت، والإضافة للشاشة الرئيسية، والمشاركة للواتساب ومسح البطاقة المستلمة، ومسح من جهازين.
