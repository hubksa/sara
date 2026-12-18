import { sb } from './sb.js';
import * as api from './api.js';
import { h, toast } from './ui.js';

const TABS = [
  { id: 'dashboard', label: 'الرئيسية', admin: true, load: () => import('./views/dashboard.js') },
  { id: 'invites', label: 'الدعوات', admin: true, load: () => import('./views/invites.js') },
  { id: 'scan', label: 'المسح', admin: false, load: () => import('./views/scan.js') },
  { id: 'search', label: 'البحث', admin: false, load: () => import('./views/search.js') },
  { id: 'layout', label: 'التنسيق', admin: true, load: () => import('./views/layout.js') },
  { id: 'staff', label: 'المساعدون', admin: true, load: () => import('./views/staff.js') },
];

const $ = (id) => document.getElementById(id);
let me = null;
let active = null; // { id, view }
let navToken = 0;

const allowedTabs = () => TABS.filter((t) => !t.admin || me?.role === 'admin');

function showLogin(message) {
  me = null;
  unmountCurrent();
  $('app').hidden = true;
  $('login').hidden = false;
  const err = $('login-error');
  err.textContent = message ?? '';
  err.hidden = !message;
}

function unmountCurrent() {
  if (active?.view?.unmount) active.view.unmount();
  active = null;
  $('view').replaceChildren();
}

async function navigate(id) {
  const tabs = allowedTabs();
  const tab = tabs.find((t) => t.id === id) ?? tabs[0];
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
  await mod.mount(root, { me, api, toast, signOutForced });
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
    h('button', { type: 'button', class: 'tab', 'data-tab': t.id, onclick: () => navigate(t.id), text: t.label })));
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
