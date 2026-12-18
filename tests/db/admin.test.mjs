// Server-side rules for the admin, anonymous visitors, check-in and its race safety.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rpc, rest, adminSession, createInvite, cleanupTestInvites, TEST_PREFIX, enc } from '../lib/api.mjs';

let admin;
before(async () => { admin = await adminSession(); await cleanupTestInvites(admin.token); });
after(async () => { if (admin) await cleanupTestInvites(admin.token); });

test('anon_cannot_read_or_rpc', async () => {
  const r = await rest(null, 'GET', 'invitations?select=*');
  assert.ok(r.status === 401 || (r.status === 200 && r.body.length === 0), `got ${r.status} ${JSON.stringify(r.body)}`);
  for (const [fnName, args] of [['lookup_token', { p_token: 'x' }], ['check_in_token', { p_token: 'x' }], ['search_invitations', { p_q: 'ا' }]]) {
    const x = await rpc(null, fnName, args);
    assert.ok([401, 403, 404].includes(x.status), `${fnName}: ${x.status}`);
  }
  const ins = await rest(null, 'POST', 'invitations', { name: TEST_PREFIX + 'مجهول' });
  assert.ok(ins.status >= 400, `anon insert must fail, got ${ins.status}`);
});

test('admin_create_unique_tokens', async () => {
  const a = await createInvite(admin.token, TEST_PREFIX + 'سارة');
  const b = await createInvite(admin.token, TEST_PREFIX + 'سارة');
  assert.match(a.token, /^[A-Za-z0-9_-]{22}$/);
  assert.match(b.token, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(a.token, b.token);
  assert.equal(a.checked_in_at, null);
});

test('client_cannot_choose_token_or_checkin_on_insert', async () => {
  const r = await rest(admin.token, 'POST', 'invitations', { name: TEST_PREFIX + 'ت', token: 'A'.repeat(22) });
  assert.ok(r.status >= 400, `insert with token column must be refused, got ${r.status}`);
  const c = await rest(admin.token, 'POST', 'invitations', { name: TEST_PREFIX + 'ت', checked_in_at: new Date().toISOString() });
  assert.ok(c.status >= 400, `insert with checked_in_at must be refused, got ${c.status}`);
});

test('name_trimmed_and_empty_rejected', async () => {
  const a = await createInvite(admin.token, `   ${TEST_PREFIX}نورة    العتيبي  `);
  assert.equal(a.name, `${TEST_PREFIX}نورة العتيبي`);
  const e = await rest(admin.token, 'POST', 'invitations', { name: '    ' });
  assert.ok(e.status >= 400, `empty name must be rejected, got ${e.status}`);
  const long = await rest(admin.token, 'POST', 'invitations', { name: TEST_PREFIX + 'ا'.repeat(120) });
  assert.ok(long.status >= 400, `name over 100 chars must be rejected, got ${long.status}`);
});

test('check_in_flow', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'هند');
  const l1 = await rpc(admin.token, 'lookup_token', { p_token: inv.token });
  assert.equal(l1.body.status, 'valid');
  assert.equal(l1.body.name, inv.name);
  const c1 = await rpc(admin.token, 'check_in_token', { p_token: inv.token });
  assert.equal(c1.body.status, 'ok');
  assert.ok(c1.body.checked_in_at);
  const c2 = await rpc(admin.token, 'check_in_token', { p_token: inv.token });
  assert.equal(c2.body.status, 'already');
  assert.equal(c2.body.checked_in_at, c1.body.checked_in_at);
  const c3 = await rpc(admin.token, 'check_in_id', { p_id: inv.id });
  assert.equal(c3.body.status, 'already');
  const l2 = await rpc(admin.token, 'lookup_token', { p_token: inv.token });
  assert.equal(l2.body.status, 'already');
  assert.equal(l2.body.checked_in_at, c1.body.checked_in_at);
});

test('concurrent_20_only_one_succeeds', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'تزامن');
  const half = Array.from({ length: 10 }, () => rpc(admin.token, 'check_in_token', { p_token: inv.token }));
  const other = Array.from({ length: 10 }, () => rpc(admin.token, 'check_in_id', { p_id: inv.id }));
  const res = await Promise.all([...half, ...other]);
  const statuses = res.map((r) => r.body.status);
  assert.equal(statuses.filter((s) => s === 'ok').length, 1, JSON.stringify(statuses));
  assert.equal(statuses.filter((s) => s === 'already').length, 19, JSON.stringify(statuses));
  const times = new Set(res.map((r) => r.body.checked_in_at));
  assert.equal(times.size, 1, 'every response must report the same server time');
});

test('undo_reactivates', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'تراجع');
  assert.equal((await rpc(admin.token, 'check_in_id', { p_id: inv.id })).body.status, 'ok');
  assert.equal((await rpc(admin.token, 'undo_check_in', { p_id: inv.id })).body.status, 'ok');
  assert.equal((await rpc(admin.token, 'lookup_token', { p_token: inv.token })).body.status, 'valid');
  assert.equal((await rpc(admin.token, 'check_in_token', { p_token: inv.token })).body.status, 'ok');
  assert.equal((await rpc(admin.token, 'undo_check_in', { p_id: '00000000-0000-0000-0000-000000000000' })).body.status, 'invalid');
});

test('admin_cannot_set_checked_in_directly', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'مباشر');
  const r = await rest(admin.token, 'PATCH', `invitations?id=eq.${inv.id}`, { checked_in_at: new Date().toISOString() });
  assert.ok(r.status >= 400, `direct checked_in_at update must be refused, got ${r.status}`);
});

test('rename_keeps_token', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'قديم');
  const r = await rest(admin.token, 'PATCH', `invitations?id=eq.${inv.id}`, { name: TEST_PREFIX + 'جديد' });
  assert.equal(r.status, 200);
  assert.equal(r.body[0].token, inv.token);
  const l = await rpc(admin.token, 'lookup_token', { p_token: inv.token });
  assert.equal(l.body.name, TEST_PREFIX + 'جديد');
});

test('token_immutable', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'ثابت');
  const r = await rest(admin.token, 'PATCH', `invitations?id=eq.${inv.id}`, { token: 'B'.repeat(22) });
  assert.ok(r.status >= 400, `token update must be refused, got ${r.status}`);
});

test('delete_invalidates', async () => {
  const inv = await createInvite(admin.token, TEST_PREFIX + 'محذوفة');
  const d = await rest(admin.token, 'DELETE', `invitations?id=eq.${inv.id}`);
  assert.equal(d.status, 200);
  assert.equal((await rpc(admin.token, 'lookup_token', { p_token: inv.token })).body.status, 'invalid');
  assert.equal((await rpc(admin.token, 'check_in_token', { p_token: inv.token })).body.status, 'invalid');
});

test('foreign_qr_invalid', async () => {
  assert.equal((await rpc(admin.token, 'lookup_token', { p_token: 'abc' })).body.status, 'invalid');
  assert.equal((await rpc(admin.token, 'lookup_token', { p_token: "' or 1=1 --" })).body.status, 'invalid');
});

test('search_normalizes_arabic', async () => {
  await createInvite(admin.token, TEST_PREFIX + 'أسماء الزهراني');
  const r = await rpc(admin.token, 'search_invitations', { p_q: 'اسماء الزهراني' });
  assert.equal(r.status, 200);
  assert.ok(r.body.some((x) => x.name === TEST_PREFIX + 'أسماء الزهراني'), JSON.stringify(r.body));
  assert.deepEqual(Object.keys(r.body[0]).sort(), ['checked_in_at', 'id', 'name']);
  const empty = await rpc(admin.token, 'search_invitations', { p_q: '   ' });
  assert.deepEqual(empty.body, []);
  const wild = await rpc(admin.token, 'search_invitations', { p_q: '%' });
  assert.ok(!wild.body.some((x) => x.name.startsWith(TEST_PREFIX)), 'wildcards must be literal');
});

test('layout_admin_read_write', async () => {
  const g = await rest(admin.token, 'GET', 'card_layout?id=eq.1&select=settings');
  assert.equal(g.status, 200);
  const before_ = g.body[0].settings;
  const p = await rest(admin.token, 'PATCH', 'card_layout?id=eq.1', { settings: { test: 1 } });
  assert.equal(p.status, 200);
  assert.deepEqual(p.body[0].settings, { test: 1 });
  await rest(admin.token, 'PATCH', 'card_layout?id=eq.1', { settings: before_ });
});
