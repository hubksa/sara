import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

// على شبكة ضعيفة قد لا يصل الرد أبداً: نقطع الطلب بعد مهلة ليظهر للمستخدم سبب واضح بدل الانتظار بلا نهاية
const TIMEOUT_MS = 15000;

function fetchWithTimeout(input, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), TIMEOUT_MS);
  const outer = init.signal;
  if (outer) {
    if (outer.aborted) ctrl.abort(outer.reason);
    else outer.addEventListener('abort', () => ctrl.abort(outer.reason), { once: true });
  }
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

// Classic <script defer> tags run before module scripts, so window.supabase is ready here.
export const sb = SUPABASE_URL
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      global: { fetch: fetchWithTimeout },
    })
  : null;
