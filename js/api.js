// كل التعامل مع Supabase يمر من هنا. كل دالة ترمي Error برسالة عربية جاهزة للعرض.
import { sb } from './sb.js';
import { TEMPLATES } from './card.js';

export const STAFF_EMAIL_DOMAIN = 'staff.sara.local';

const MSG = {
  network: 'تعذر الاتصال بالخادم. يُرجى المحاولة مجدداً.',
  badLogin: 'اسم المستخدم أو كلمة المرور غير صحيحة.',
  disabled: 'الحساب معطّل.',
  forbidden: 'لا توجد صلاحية لهذا الإجراء، أو الحساب معطّل.',
  generic: 'حدث خطأ غير متوقع. يُرجى المحاولة مجدداً.',
};

function fail(error) {
  const m = `${error?.message ?? ''} ${error?.code ?? ''}`;
  if (/forbidden|42501|permission denied|row-level security/i.test(m)) return new Error(MSG.forbidden);
  if (/fetch|network|Failed to fetch|Load failed|timeout|NetworkError/i.test(m) || !navigator.onLine) return new Error(MSG.network);
  return new Error(MSG.generic);
}

async function call(promise) {
  let res;
  try { res = await promise; } catch (e) { throw fail(e); }
  if (res.error) throw fail(res.error);
  return res.data;
}

// ---------- الحساب ----------
export const toEmail = (login) => {
  const v = login.trim().toLowerCase();
  return v.includes('@') ? v : `${v}@${STAFF_EMAIL_DOMAIN}`;
};

export async function signIn(login, password) {
  let res;
  try { res = await sb.auth.signInWithPassword({ email: toEmail(login), password }); } catch { throw new Error(MSG.network); }
  if (res.error) {
    const m = res.error.message ?? '';
    if (/banned/i.test(m)) throw new Error(MSG.disabled);
    if (/invalid login|invalid credentials|missing email|validation/i.test(m) || res.error.status === 400) throw new Error(MSG.badLogin);
    throw new Error(MSG.network);
  }
  const me = await getMe();
  if (!me || !me.active) {
    await sb.auth.signOut();
    throw new Error(MSG.disabled);
  }
  return me;
}

export async function signOut() {
  try { await sb.auth.signOut(); } catch { /* الجلسة تُحذف محلياً على أي حال */ }
}

export async function getMe() {
  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const rows = await call(sb.from('staff').select('username, role, active').eq('user_id', user.id).limit(1));
  if (!rows.length) return null;
  return { userId: user.id, username: rows[0].username, role: rows[0].role, active: rows[0].active };
}

// ---------- الحضور (أدمن ومساعدون) ----------
export const lookupToken = (token) => call(sb.rpc('lookup_token', { p_token: token }));
export const checkInToken = (token) => call(sb.rpc('check_in_token', { p_token: token }));
export const checkInId = (id) => call(sb.rpc('check_in_id', { p_id: id }));
export const searchInvitations = (q) => call(sb.rpc('search_invitations', { p_q: q }));
export const undoCheckIn = (id) => call(sb.rpc('undo_check_in', { p_id: id }));

// ---------- الدعوات (أدمن) ----------
const INV_COLS = 'id, name, token, created_at, checked_in_at';
export const listInvitations = () => call(sb.from('invitations').select(INV_COLS).order('created_at', { ascending: false }));
export const createInvitation = async (name) => (await call(sb.from('invitations').insert({ name }).select(INV_COLS)))[0];
export const renameInvitation = async (id, name) => (await call(sb.from('invitations').update({ name }).eq('id', id).select(INV_COLS)))[0];
export const deleteInvitation = (id) => call(sb.from('invitations').delete().eq('id', id));

// ---------- تنسيق البطاقة (أدمن) ----------
// إعدادات القالب الأول في أعلى settings كما كانت (name, qr)، وكل قالب آخر تحت مفتاحه (مثل entry).
const tplId = (tpl) => (Object.hasOwn(TEMPLATES, tpl) ? tpl : 'classic');

export function mergeLayout(saved, tpl = 'classic') {
  const t = TEMPLATES[tplId(tpl)];
  const s = (t.id === 'classic' ? saved : saved?.[t.id]) ?? {};
  return {
    name: { ...t.layout.name, ...(s.name ?? {}) },
    qr: { ...t.layout.qr, ...(s.qr ?? {}) },
  };
}
async function getSettings() {
  const rows = await call(sb.from('card_layout').select('settings').eq('id', 1));
  return rows[0]?.settings ?? {};
}
export async function getLayout(tpl = 'classic') {
  return mergeLayout(await getSettings(), tpl);
}
export async function saveLayout(layout, tpl = 'classic') {
  const id = tplId(tpl);
  const own = { name: layout.name, qr: layout.qr };
  const cur = await getSettings();
  const settings = id === 'classic' ? { ...cur, ...own } : { ...cur, [id]: own };
  return call(sb.from('card_layout').update({ settings }).eq('id', 1));
}

// ---------- المساعدون (أدمن) ----------
export const listStaff = () => call(sb.from('staff').select('user_id, username, role, active, created_at').eq('role', 'helper').order('created_at'));

const STAFF_ERR = {
  username_taken: 'اسم المستخدم مستخدم من قبل.',
  bad_username: 'اسم المستخدم من 3 إلى 30 حرفاً إنجليزياً صغيراً أو أرقاماً أو _ أو نقطة.',
  bad_password: 'كلمة المرور 8 أحرف على الأقل.',
};
async function manageStaff(body) {
  let res;
  try { res = await sb.functions.invoke('manage-staff', { body }); } catch { throw new Error(MSG.network); }
  if (res.error) {
    let code = '';
    try { code = (await res.error.context?.json())?.error ?? ''; } catch { /* ignore */ }
    if (STAFF_ERR[code]) throw new Error(STAFF_ERR[code]);
    if (/forbidden|unauthorized/.test(code)) throw new Error(MSG.forbidden);
    throw new Error(res.error.name === 'FunctionsFetchError' ? MSG.network : MSG.generic);
  }
  return res.data;
}
export const createHelper = (username, password) => manageStaff({ action: 'create', username, password });
export const setHelperActive = (userId, active) => manageStaff({ action: 'set_active', user_id: userId, active });

// ---------- المزامنة اللحظية ----------
let channelSeq = 0;
// onWatching يُستدعى كلما أكد الخادم أنه يراقب الجدول («Subscribed to PostgreSQL»)، عند أول اتصال وبعد كل
// انقطاع. التغييرات تصل أحداثاً من تلك اللحظة فقط، وما سبقها (بعد التحميل الأول أو أثناء الانقطاع) يُقرأ مرة
// واحدة عندها. ردّ الانضمام (SUBSCRIBED) يسبق هذا التأكيد، فالقراءة عنده تترك فجوة يضيع فيها التغيير. لا طلبات دورية.
export function subscribeInvitations(onChange, onWatching) {
  // اسم فريد لكل اشتراك: إزالة القناة السابقة غير متزامنة
  const ch = sb.channel(`invitations-live-${++channelSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'invitations' }, (p) => onChange(p))
    .on('system', {}, (p) => { if (p?.extension === 'postgres_changes' && onWatching) onWatching(); })
    .subscribe();
  return () => { sb.removeChannel(ch); };
}
