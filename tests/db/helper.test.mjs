// Helper (assistant) permissions are enforced by the server, and admin account management works.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { env, signIn, rpc, rest, fn, adminSession, createInvite, cleanupTestInvites, TEST_PREFIX } from '../lib/api.mjs';

const QA = 'qa_helper';
const QA_EMAIL = `${QA}@staff.sara.local`;
let admin, helper, qaId;

async function ensureQaHelper() {
  const c = await fn(admin.token, 'manage-staff', { action: 'create', username: QA, password: env.SARA_QA_HELPER_PASSWORD });
  if (c.status === 200) return c.body.user_id;
  assert.equal(c.status, 409, `create qa_helper: ${c.status} ${JSON.stringify(c.body)}`);
  const s = await rest(admin.token, 'GET', `staff?username=eq.${QA}&select=user_id`);
  const id = s.body[0].user_id;
  const a = await fn(admin.token, 'manage-staff', { action: 'set_active', user_id: id, active: true });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  return id;
}

before(async () => {
  admin = await adminSession();
  qaId = await ensureQaHelper();
  helper = await signIn(QA_EMAIL, env.SARA_QA_HELPER_PASSWORD);
  assert.ok(helper.token, `qa_helper sign-in failed: ${JSON.stringify(helper.body)}`);
});
after(async () => {
  if (!admin) return;
  await cleanupTestInvites(admin.token);
  if (qaId) await fn(admin.token, 'manage-staff', { action: 'set_active', user_id: qaId, active: true });
});

test('anon_cannot_call_manage_staff', async () => {
  const r = await fn(null, 'manage-staff', { action: 'create', username: 'x_anon', password: 'abcdefgh1' });
  assert.equal(r.status, 401);
});

test('helper_cannot_create_staff', async () => {
  const r = await fn(helper.token, 'manage-staff', { action: 'create', username: 'x_by_helper', password: 'abcdefgh1' });
  assert.equal(r.status, 403);
});

test('manage_staff_validates_input', async () => {
  assert.equal((await fn(admin.token, 'manage-staff', { action: 'create', username: 'A B', password: 'abcdefgh1' })).status, 400);
  assert.equal((await fn(admin.token, 'manage-staff', { action: 'create', username: 'okname', password: 'short' })).status, 400);
  assert.equal((await fn(admin.token, 'manage-staff', { action: 'create', username: QA, password: 'abcdefgh1' })).status, 409);
});

test('admin_cannot_be_disabled', async () => {
  const r = await fn(admin.token, 'manage-staff', { action: 'set_active', user_id: admin.userId, active: false });
  assert.equal(r.status, 400);
});

test('helper_can_lookup_checkin_search', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'مساعدة');
  const l = await rpc(helper.token, 'lookup_token', { p_token: inv.token });
  assert.equal(l.body.status, 'valid');
  const s = await rpc(helper.token, 'search_invitations', { p_q: TEST_PREFIX + 'مساعدة' });
  assert.equal(s.body.length, 1);
  assert.equal(s.body[0].token, undefined, 'search must not expose tokens');
  const c = await rpc(helper.token, 'check_in_id', { p_id: inv.id });
  assert.equal(c.body.status, 'ok');
});

test('helper_cannot_read_table_or_tokens', async () => {
  await createInvite(admin.token, TEST_PREFIX + 'سرية');
  const r = await rest(helper.token, 'GET', 'invitations?select=*');
  assert.ok(r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `${r.status} ${JSON.stringify(r.body)}`);
});

test('helper_cannot_insert_update_delete', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'محمية');
  const ins = await rest(helper.token, 'POST', 'invitations', { name: TEST_PREFIX + 'من مساعد' });
  assert.ok(ins.status >= 400, `insert ${ins.status}`);
  const up = await rest(helper.token, 'PATCH', `invitations?id=eq.${inv.id}`, { name: TEST_PREFIX + 'معدلة' });
  assert.ok(up.status >= 400 || (Array.isArray(up.body) && up.body.length === 0), `update ${up.status}`);
  const del = await rest(helper.token, 'DELETE', `invitations?id=eq.${inv.id}`);
  assert.ok(del.status >= 400 || (Array.isArray(del.body) && del.body.length === 0), `delete ${del.status}`);
  const still = await rpc(admin.token, 'lookup_token', { p_token: inv.token });
  assert.equal(still.body.name, TEST_PREFIX + 'محمية');
});

test('helper_cannot_undo', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'تراجع-مساعد');
  await rpc(admin.token, 'check_in_id', { p_id: inv.id });
  const r = await rpc(helper.token, 'undo_check_in', { p_id: inv.id });
  assert.ok(r.status >= 400, `undo by helper ${r.status}`);
  assert.equal((await rpc(admin.token, 'lookup_token', { p_token: inv.token })).body.status, 'already');
});

test('helper_cannot_write_layout_or_staff', async () => {
  const l = await rest(helper.token, 'PATCH', 'card_layout?id=eq.1', { settings: { hacked: true } });
  assert.ok(l.status >= 400 || (Array.isArray(l.body) && l.body.length === 0), `layout ${l.status}`);
  const s = await rest(helper.token, 'PATCH', `staff?user_id=eq.${qaId}`, { role: 'admin' });
  assert.ok(s.status >= 400 || (Array.isArray(s.body) && s.body.length === 0), `staff ${s.status}`);
  const all = await rest(helper.token, 'GET', 'staff?select=username,role');
  assert.deepEqual(all.body.map((x) => x.username), [QA], 'helper sees only own staff row');
});

test('disabled_helper_blocked_with_open_session', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'معطلة');
  const open = await signIn(QA_EMAIL, env.SARA_QA_HELPER_PASSWORD);
  const off = await fn(admin.token, 'manage-staff', { action: 'set_active', user_id: qaId, active: false });
  assert.equal(off.status, 200, JSON.stringify(off.body));
  const c = await rpc(open.token, 'check_in_token', { p_token: inv.token });
  assert.ok(c.status >= 400, `disabled helper check-in must fail, got ${c.status} ${JSON.stringify(c.body)}`);
  const s = await rpc(open.token, 'search_invitations', { p_q: TEST_PREFIX });
  assert.ok(s.status >= 400, `disabled helper search must fail, got ${s.status}`);
  const again = await signIn(QA_EMAIL, env.SARA_QA_HELPER_PASSWORD);
  assert.ok(!again.token, 'disabled helper must not sign in');
  assert.equal((await rpc(admin.token, 'lookup_token', { p_token: inv.token })).body.status, 'valid');
});

test('reenable_restores', async () => {
  const on = await fn(admin.token, 'manage-staff', { action: 'set_active', user_id: qaId, active: true });
  assert.equal(on.status, 200);
  const s = await signIn(QA_EMAIL, env.SARA_QA_HELPER_PASSWORD);
  assert.ok(s.token, 're-enabled helper must sign in');
  const inv = await createInvite(admin.token, TEST_PREFIX + 'عادت');
  assert.equal((await rpc(s.token, 'check_in_token', { p_token: inv.token })).body.status, 'ok');
});
