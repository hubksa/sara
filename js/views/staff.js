// حسابات المساعدين: إنشاء، تعطيل، تفعيل. التنفيذ في الخادم عبر Edge Function.
import { h, confirmDialog } from '../ui.js';

const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;
const BAD_USERNAME = 'اسم المستخدم من 3 إلى 30 حرفاً إنجليزياً صغيراً أو أرقاماً أو _ أو نقطة.';

let ctx, root, rows = [];

function randomPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

export async function mount(el, c) {
  ctx = c; root = el;
  const user = h('input', { id: 'staff-username', type: 'text', dir: 'ltr', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 30 });
  const pass = h('input', { id: 'staff-password', type: 'text', dir: 'ltr', autocomplete: 'new-password', spellcheck: 'false', maxlength: 72 });
  const err = h('p', { id: 'staff-error', class: 'form-error', role: 'alert', hidden: true });
  const created = h('div', { id: 'staff-created', class: 'notice', hidden: true, 'aria-live': 'polite' });
  const form = h('form', { class: 'form staff-form' },
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'اسم المستخدم' }), user),
    h('div', { class: 'field' },
      h('label', { class: 'field-label', for: 'staff-password', text: 'كلمة المرور' }),
      h('div', { class: 'input-row' }, pass,
        h('button', { id: 'staff-gen', type: 'button', class: 'btn', text: 'توليد', onclick: () => { pass.value = randomPassword(); } }))),
    err,
    h('button', { id: 'staff-create', type: 'submit', class: 'btn btn-primary', text: 'إنشاء الحساب' }),
    created);
  form.addEventListener('submit', (e) => { e.preventDefault(); onCreate(user, pass, err, created); });

  root.append(h('div', { class: 'staff' },
    h('section', { class: 'staff-new' },
      h('h1', { class: 'screen-title', text: 'حساب مساعد جديد' }),
      h('p', { class: 'hint', text: 'المساعد يستطيع المسح والبحث وتأكيد الحضور فقط.' }),
      form),
    h('section', { 'aria-labelledby': 'staff-title' },
      h('h2', { id: 'staff-title', class: 'list-title', text: 'المساعدون' }),
      h('ul', { id: 'staff-list', class: 'invite-list' }))));
  await reload();
}

export function unmount() { root = null; rows = []; }

async function reload() {
  try {
    rows = await ctx.api.listStaff();
    if (root) render();
  } catch (e) { ctx.toast(e.message, { error: true }); }
}

function render() {
  const list = root.querySelector('#staff-list');
  if (!rows.length) { list.replaceChildren(h('li', { class: 'empty', text: 'لا يوجد مساعدون بعد.' })); return; }
  list.replaceChildren(...rows.map((r) => h('li', { class: 'staff-row invite-row', 'data-username': r.username },
    h('div', { class: 'invite-info' },
      h('span', { class: 'invite-name', dir: 'ltr', translate: 'no', text: r.username }),
      r.active ? h('span', { class: 'status status-on status-in', text: 'فعّال' }) : h('span', { class: 'status status-off', text: 'معطّل' })),
    h('button', { type: 'button', class: `btn btn-small ${r.active ? 'btn-quiet btn-text-danger' : ''}`, 'data-act': 'toggle',
      text: r.active ? 'تعطيل' : 'تفعيل', onclick: (e) => toggle(r, e.currentTarget) }))));
}

async function onCreate(user, pass, err, created) {
  const username = user.value.trim().toLowerCase();
  const password = pass.value;
  err.hidden = true;
  created.hidden = true;
  if (!USERNAME_RE.test(username)) { err.textContent = BAD_USERNAME; err.hidden = false; return; }
  if (password.length < 8) { err.textContent = 'كلمة المرور 8 أحرف على الأقل.'; err.hidden = false; return; }
  // الحد الفعلي 72 بايت (الحرف العربي بايتان)
  if (new TextEncoder().encode(password).length > 72) { err.textContent = 'كلمة المرور طويلة جداً. اختر كلمة أقصر، أو استخدم زر التوليد.'; err.hidden = false; return; }
  const btn = root.querySelector('#staff-create');
  btn.disabled = true;
  try {
    await ctx.api.createHelper(username, password);
    created.replaceChildren(
      h('p', { text: 'تم إنشاء الحساب. بيانات الدخول تظهر هنا مرة واحدة:' }),
      h('p', { class: 'creds', dir: 'ltr', text: `${username}\n${password}` }));
    created.hidden = false;
    user.value = ''; pass.value = '';
    await reload();
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

async function toggle(r, btn) {
  if (r.active) {
    const ok = await confirmDialog({
      title: `تعطيل حساب ${r.username}؟`,
      body: 'لن يتمكن هذا الحساب من الدخول أو تأكيد الحضور حتى يُعاد تفعيله.',
      confirmText: 'تعطيل الحساب', danger: true,
    });
    if (!ok) return;
  }
  btn.disabled = true;
  try {
    await ctx.api.setHelperActive(r.user_id, !r.active);
    ctx.toast(r.active ? 'تم تعطيل الحساب.' : 'تم تفعيل الحساب.');
    await reload();
  } catch (e) {
    ctx.toast(e.message, { error: true });
    btn.disabled = false;
  }
}
