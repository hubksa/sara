// Raw HTTP helpers against the real Supabase project (no SDK, no dependencies).
import { loadEnv } from './env.mjs';

export const env = loadEnv();
const URL_ = env.SUPABASE_URL;
const KEY = env.SUPABASE_PUBLISHABLE_KEY;

const T = () => AbortSignal.timeout(20000);

function headers(jwt, extra = {}) {
  const h = { apikey: KEY, 'Content-Type': 'application/json', ...extra };
  if (jwt) h.Authorization = `Bearer ${jwt}`;
  return h;
}

async function parse(res) {
  const text = await res.text();
  try { return text ? JSON.parse(text) : null; } catch { return text; }
}

export async function signIn(email, password) {
  const res = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: headers(null), body: JSON.stringify({ email, password }), signal: T(),
  });
  const body = await parse(res);
  if (!res.ok) return { status: res.status, body };
  return { status: res.status, token: body.access_token, userId: body.user.id };
}

export async function rpc(jwt, fn, args = {}) {
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(args), signal: T() });
  return { status: res.status, body: await parse(res) };
}

export async function rest(jwt, method, path, body) {
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    method, headers: headers(jwt, { Prefer: 'return=representation' }),
    body: body === undefined ? undefined : JSON.stringify(body), signal: T(),
  });
  return { status: res.status, body: await parse(res) };
}

export async function fn(jwt, name, body) {
  const res = await fetch(`${URL_}/functions/v1/${name}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body), signal: T() });
  return { status: res.status, body: await parse(res) };
}

export const TEST_PREFIX = 'اختبار-';
export const enc = encodeURIComponent;

export async function adminSession() {
  const s = await signIn(env.SARA_ADMIN_EMAIL, env.SARA_ADMIN_PASSWORD);
  if (!s.token) throw new Error(`admin sign-in failed: ${s.status} ${JSON.stringify(s.body)}`);
  return s;
}

export async function createInvite(jwt, name) {
  const r = await rest(jwt, 'POST', 'invitations', { name });
  if (r.status !== 201) throw new Error(`create failed ${r.status} ${JSON.stringify(r.body)}`);
  return r.body[0];
}

export async function cleanupTestInvites(jwt) {
  await rest(jwt, 'DELETE', `invitations?name=like.${enc(TEST_PREFIX + '*')}`);
}
