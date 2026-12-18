// تنسيق الوقت بالتقويم الميلادي وأرقام لاتينية وتوقيت الرياض، مثل نص الدعوة.
const LOCALE = 'ar-SA-u-ca-gregory-nu-latn';
const TZ = 'Asia/Riyadh';

const dateTime = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const timeOnly = new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, hour: 'numeric', minute: '2-digit' });

export const fmtDateTime = (iso) => dateTime.format(new Date(iso));
export const fmtTime = (iso) => timeOnly.format(new Date(iso));

export function pct(part, total) {
  return total ? `${Math.round((part * 100) / total)}%` : '0%';
}

// نفس تطبيع البحث في قاعدة البيانات (normalize_ar).
export function normalizeAr(t) {
  return String(t ?? '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .toLowerCase().trim();
}
