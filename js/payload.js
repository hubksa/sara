// محتوى رمز QR. الرمز رابط يفتح الموقع من كاميرا الجوال العادية، ومسح الموقع يقرأ الرابط والرموز القديمة (SARA:).
// الجزء الأول بأحرف كبيرة ليُرمَّز بنمط QR الحرفي الرقمي الأقل كثافة؛ النطاق والبروتوكول لا يتأثران بحالة الأحرف.
// المسار /sara بلا شرطة أخيرة ليبقى الرمز 33×33؛ GitHub Pages يحوّله إلى /sara/ ويبقى ما بعد # كما هو،
// وما بعد # لا يُرسل إلى أي خادم.

export const LINK_ORIGIN = 'HTTPS://HUBKSA.GITHUB.IO';
export const LINK_PATH = '/sara#';
const TOKEN = '[A-Za-z0-9_-]{22}';
const OLD_RE = new RegExp(`^SARA:(${TOKEN})$`);
const LINK_RE = new RegExp(`^https://hubksa\\.github\\.io/sara/?#(${TOKEN})$`, 'i');
const HASH_RE = new RegExp(`^#(${TOKEN})$`);

export const qrSegments = (token) => [[LINK_ORIGIN, 'Alphanumeric'], [LINK_PATH + token, 'Byte']];
export const qrText = (token) => LINK_ORIGIN + LINK_PATH + token;

// يعيد رمز الدعوة من نص مقروء، أو null لأي محتوى آخر (بلا طلب للخادم).
export function parsePayload(text) {
  const s = String(text ?? '').trim();
  const m = OLD_RE.exec(s) ?? LINK_RE.exec(s);
  return m ? m[1] : null;
}

// رمز الدعوة من عنوان صفحة فُتحت من الكاميرا (#الرمز). أسماء الأقسام (#scan …) لا تطابق.
export function tokenFromHash(hash) {
  const m = HASH_RE.exec(String(hash ?? ''));
  return m ? m[1] : null;
}
