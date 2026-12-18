// إدارة حسابات المساعدين — يعمل داخل Supabase فقط.
// مفتاح الخدمة يأتي من بيئة الدالة ولا يصل للمتصفح ولا للمستودع.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';

const ALLOWED_ORIGINS = new Set([
  'https://hubksa.github.io',
  'http://127.0.0.1:8765',
  'http://localhost:8765',
]);
export const STAFF_EMAIL_DOMAIN = 'staff.sara.local';
const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;
const BAN_FOREVER = '876000h';

// المفتاح الإداري من بيئة الدالة: الصيغة القديمة أو مفاتيح Secret الحديثة.
function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
  const key = keys.default ?? Object.values(keys)[0];
  if (!key) throw new Error('service key missing');
  return key as string;
}

function cors(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.has(origin) ? origin : 'https://hubksa.github.io',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get('Origin')), 'Content-Type': 'application/json' };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return reply(401, { error: 'unauthorized' });

  const service = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // من المستدعي؟ يجب أن يكون الأدمن الفعّال.
  const { data: who, error: whoErr } = await service.auth.getUser(jwt);
  if (whoErr || !who?.user) return reply(401, { error: 'unauthorized' });
  const { data: me } = await service.from('staff').select('role, active').eq('user_id', who.user.id).maybeSingle();
  if (!me || me.role !== 'admin' || !me.active) return reply(403, { error: 'forbidden' });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: 'bad_json' }); }

  if (body.action === 'create') {
    const username = String(body.username ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (!USERNAME_RE.test(username)) return reply(400, { error: 'bad_username' });
    if (password.length < 8 || new TextEncoder().encode(password).length > 72) return reply(400, { error: 'bad_password' });

    const { data: exists } = await service.from('staff').select('user_id').eq('username', username).maybeSingle();
    if (exists) return reply(409, { error: 'username_taken' });

    const { data: created, error } = await service.auth.admin.createUser({
      email: `${username}@${STAFF_EMAIL_DOMAIN}`, password, email_confirm: true,
      user_metadata: { username },
    });
    if (error || !created?.user) {
      const taken = /already|exists|registered/i.test(error?.message ?? '');
      return reply(taken ? 409 : 400, { error: taken ? 'username_taken' : 'create_failed', detail: error?.message });
    }
    const { error: insErr } = await service.from('staff').insert({ user_id: created.user.id, username, role: 'helper', active: true });
    if (insErr) {
      await service.auth.admin.deleteUser(created.user.id); // لا يبقى حساب بلا صف
      return reply(500, { error: 'create_failed', detail: insErr.message });
    }
    return reply(200, { user_id: created.user.id, username });
  }

  if (body.action === 'set_active') {
    const userId = String(body.user_id ?? '');
    const active = body.active === true;
    if (typeof body.active !== 'boolean' || !/^[0-9a-f-]{36}$/i.test(userId)) return reply(400, { error: 'bad_input' });
    const { data: target } = await service.from('staff').select('role').eq('user_id', userId).maybeSingle();
    if (!target) return reply(404, { error: 'not_found' });
    if (target.role === 'admin') return reply(400, { error: 'cannot_change_admin' });

    // الإيقاف في القاعدة أولاً: يمنع دوال الحضور فوراً حتى مع جلسة مفتوحة.
    const { error: upErr } = await service.from('staff').update({ active }).eq('user_id', userId);
    if (upErr) return reply(500, { error: 'update_failed', detail: upErr.message });
    const { error: banErr } = await service.auth.admin.updateUserById(userId, { ban_duration: active ? 'none' : BAN_FOREVER });
    if (banErr) return reply(500, { error: 'update_failed', detail: banErr.message });
    return reply(200, { ok: true });
  }

  return reply(400, { error: 'unknown_action' });
});
