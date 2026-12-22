import { sb } from './sb.js';
import * as api from './api.js';
import { h, toast } from './ui.js';
import { tokenFromHash } from './payload.js';

const TABS = [
  { id: 'dashboard', label: 'الرئيسية', admin: true, load: () => import('./views/dashboard.js') },
  { id: 'invites', label: 'الدعوات', admin: true, load: () => import('./views/invites.js') },
  { id: 'scan', label: 'المسح', admin: false, load: () => import('./views/scan.js') },
  { id: 'search', label: 'البحث', admin: false, load: () => import('./views/search.js') },
  { id: 'layout', label: 'التنسيق', admin: true, load: () => import('./views/layout.js') },
  { id: 'staff', label: 'المساعدون', admin: true, load: () => import('./views/staff.js') },
];

const ICONS = {
  dashboard: 'M3 20h18M6 16V10M11 16V5M16 16v-5',
  invites: 'M3 6h18v12H3zM3 7l9 6 9-6',
  scan: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 12h8',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  layout: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  staff: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.3 3.3 0 0 1 0 6.3M21.5 20c0-2.8-1.6-4.9-4-5.7',
};
const SVG_NS = 'http://www.w3.org/2000/svg';
function icon(id) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'tab-icon');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[id]);
  svg.append(path);
  return svg;
}

const $ = (id) => document.getElementById(id);
let me = null;
let active = null; // { id, view }
let navToken = 0;

// رابط البطاقة من كاميرا الجوال: /sara/#الرمز. يُحفظ في الذاكرة فقط ويُزال من شريط العنوان فوراً،
// ولا يُستخدم إلا بعد تسجيل دخول الموظف (الأدمن أو المساعد).
let linkToken = tokenFromHash(location.hash);
if (linkToken) history.replaceState(null, '', location.pathname + location.search);

const allowedTabs = () => TABS.filter((t) => !t.admin || me?.role === 'admin');

function showLogin(message) {
  me = null;
  unmountCurrent();
  $('app').hidden = true;
  $('login').hidden = false;
  const err = $('login-error');
  err.textContent = message ?? '';
  err.hidden = !message;
  // من فتح البطاقة ليس موظفاً غالباً: عبارة للمدعوة وزر لدخول الموظفين، دون أي بيانات عنها.
  const note = !!linkToken && !message;
  $('card-note').hidden = !note;
  $('login-sub').hidden = note;
  $('login-form').hidden = note;
}

$('staff-login').addEventListener('click', () => {
  $('card-note').hidden = true;
  $('login-sub').hidden = false;
  $('login-form').hidden = false;
  $('login-user').focus();
});

function unmountCurrent() {
  if (active?.view?.unmount) active.view.unmount();
  active = null;
  $('view').replaceChildren();
}

async function navigate(id, extra = {}) {
  const tabs = allowedTabs();
  const tab = tabs.find((t) => t.id === id) ?? tabs[0];
  if (active?.id === tab.id) return; // التبويب الحالي: لا إعادة تحميل
  if (active?.view?.beforeLeave && !(await active.view.beforeLeave())) return;
  const my = ++navToken;
  unmountCurrent();
  for (const b of $('tabs').children) {
    if (b.dataset.tab === tab.id) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (location.hash !== `#${tab.id}`) history.replaceState(null, '', `#${tab.id}`);
  const mod = await tab.load();
  if (my !== navToken) return;
  const root = h('div', { class: `screen screen-${tab.id}` });
  $('view').replaceChildren(root);
  active = { id: tab.id, view: mod };
  await mod.mount(root, { me, api, toast, signOutForced, ...extra });
}

async function signOutForced(message) {
  await api.signOut();
  showLogin(message);
}

function showApp() {
  $('login').hidden = true;
  $('app').hidden = false;
  $('me-name').textContent = me.role === 'admin' ? 'الأدمن' : me.username;
  $('tabs').replaceChildren(...allowedTabs().map((t) =>
    h('button', { type: 'button', class: 'tab', 'data-tab': t.id, onclick: () => navigate(t.id) },
      icon(t.id), h('span', { class: 'tab-label', text: t.label }))));
  const token = linkToken;
  linkToken = null;
  if (token) { navigate('scan', { token }); return; } // نتيجة الدعوة مباشرة، ثم المسح من الموقع
  const fromHash = location.hash.slice(1);
  navigate(fromHash || (me.role === 'admin' ? 'dashboard' : 'scan'));
}

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter ?? $('login-form').querySelector('button[type=submit]');
  const user = $('login-user').value;
  const pass = $('login-pass').value;
  const err = $('login-error');
  if (!user.trim() || !pass) { err.textContent = 'أدخل اسم المستخدم وكلمة المرور.'; err.hidden = false; return; }
  btn.disabled = true;
  err.hidden = true;
  try {
    me = await api.signIn(user, pass);
    $('login-pass').value = '';
    showApp();
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
});

$('logout').addEventListener('click', async () => {
  await api.signOut();
  history.replaceState(null, '', location.pathname);
  showLogin();
});

sb.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT' && me) showLogin();
});

(async function start() {
  try {
    me = await api.getMe();
  } catch (ex) {
    me = null;
    showLogin(ex.message);
    return;
  }
  if (me?.active) showApp();
  else {
    if (me) await api.signOut();
    showLogin(me ? 'الحساب معطّل.' : undefined);
  }
})();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
}
