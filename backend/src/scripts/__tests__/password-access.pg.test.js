// Real PostgreSQL + real app. Passwords: every signed-in role may change its own password, an administrator may set a
// temporary one that must be changed at first sign-in, and the OAuth password grant honours the account lockout.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const passwords = require('../../services/passwords');
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('password self-service and reset (real PostgreSQL, real app)', () => {
  let app; let server; let base; let db; let hash;
  const tag = String(Date.now()).slice(-8);
  const password = 'fixture-password-1';
  const ids = [];
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, token, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  let seq = 0;
  const makeUser = async (role) => {
    const email = `pwd-${role}-${seq += 1}-${tag}@test.io`;
    const row = await one('INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4) RETURNING id, token_version', [`pwd ${role}`, email, hash, role]);
    ids.push(row.id);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = $2', [row.id, role]);
    return { id: row.id, email, role, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const login = (email, pass) => call('POST', '/api/auth/login', null, { email, password: pass });
  const oauth = (username, pass) => call('POST', '/api/v1/oauth/token', null, { grant_type: 'password', username, password: pass, scope: 'projects:read' });

  beforeAll(async () => {
    ({ app } = require('../../../server'));
    db = require('../../config/database');
    hash = await passwords.hashPassword(password);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await db.query("DELETE FROM auth_login_attempts WHERE email_key LIKE $1", [`pwd-%-${tag}@test.io`]);
    await db.query('DELETE FROM user_project_roles WHERE user_id = ANY($1::int[])', [ids]);
    await db.query('UPDATE users SET is_active = false WHERE id = ANY($1::int[])', [ids]);
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test.each(['storekeeper', 'site_engineer', 'accountant_ap', 'project_manager', 'client', 'client_executive', 'consultant_reviewer', 'supplier_sales', 'viewer'])(
    '%s changes their own password; the old session stops working and the change is audited', async (role) => {
      const user = await makeUser(role);
      const res = await call('POST', '/api/auth/change-password', user.token, { currentPassword: password, newPassword: 'another-password-2' });
      expect([res.status, res.body.error]).toEqual([200, undefined]);
      expect((await call('POST', '/api/auth/logout-all', user.token, {})).status).toBe(401);
      expect((await call('POST', '/api/auth/logout-all', res.body.data.token, {})).status).toBe(200);
      expect((await login(user.email, 'another-password-2')).status).toBe(200);
      expect((await one("SELECT count(*)::int AS n FROM activity_log WHERE user_id = $1 AND action = 'password_change'", [user.id])).n).toBe(1);
    });

  test('an account an administrator creates must replace its first password before anything else', async () => {
    const owner = await makeUser('owner');
    const email = `pwd-created-${tag}@test.io`;
    const created = await call('POST', '/api/auth/register', owner.token, { name: 'Created', email, password, role: 'storekeeper' });
    expect(created).toMatchObject({ status: 201, body: { data: { must_change_password: true } } });
    ids.push(created.body.data.id);

    const session = await login(email, password);
    expect(session.body.data.user.must_change_password).toBe(true);
    const items = (token) => call('GET', '/api/items', token);
    expect((await items(session.body.data.token)).status).toBe(403);
    expect((await call('POST', '/api/auth/change-password', session.body.data.token, { currentPassword: password, newPassword: password })).status).toBe(400);
    const changed = await call('POST', '/api/auth/change-password', session.body.data.token, { currentPassword: password, newPassword: 'my-own-password-4' });
    expect(changed.status).toBe(200);
    expect((await items(changed.body.data.token)).status).toBe(200);
  });

  test('the current password is required, the length policy holds, previews are refused', async () => {
    const user = await makeUser('storekeeper');
    const attempt = (body, token = user.token) => call('POST', '/api/auth/change-password', token, body);
    expect(await attempt({ currentPassword: 'not-the-password', newPassword: 'another-password-2' })).toMatchObject({ status: 400, body: { error_code: 'password_current_incorrect' } });
    expect(await attempt({ newPassword: 'another-password-2' })).toMatchObject({ status: 400, body: { error_code: 'password_too_short' } });
    expect(await attempt({ currentPassword: password, newPassword: 'short' })).toMatchObject({ status: 400, body: { error_code: 'password_too_short' } });
    expect(await attempt({ currentPassword: password, newPassword: Array(12).fill('a') })).toMatchObject({ status: 400, body: { error_code: 'password_too_short' } });
    const owner = await makeUser('owner');
    const preview = tokens.signPreview({ user: { ...owner, token_version: 0 }, role: 'storekeeper', scopedProjectIds: [] });
    expect((await attempt({ currentPassword: password, newPassword: 'another-password-2' }, preview)).status).toBe(403);
    expect((await call('POST', '/api/auth/change-password', null, { currentPassword: password, newPassword: 'another-password-2' })).status).toBe(401);
    expect((await login(user.email, password)).status).toBe(200);
  });

  test('admin reset: old sessions end, the temporary password only allows choosing a new one', async () => {
    const admin = await makeUser('admin');
    const user = await makeUser('project_manager');
    const temporary = 'temporary-pass-9';
    for (let i = 0; i < 5; i += 1) await login(user.email, 'wrong-password-x');
    expect((await login(user.email, password)).status).toBe(401); // locked
    const reset = await call('POST', `/api/users/${user.id}/reset-password`, admin.token, { temporary_password: temporary });
    expect([reset.status, reset.body.error]).toEqual([200, undefined]);
    expect(JSON.stringify(reset.body)).not.toContain(temporary);
    expect(JSON.stringify(reset.body)).not.toContain('scrypt');
    expect((await call('GET', '/api/projects', user.token)).status).toBe(401);
    expect((await login(user.email, password)).status).toBe(401);

    const session = await login(user.email, temporary);
    expect(session.status).toBe(200);
    expect(session.body.data.user.must_change_password).toBe(true);
    const token = session.body.data.token;
    expect(await call('GET', '/api/projects', token)).toMatchObject({ status: 403, body: { error_code: 'password_change_required' } });
    expect((await call('GET', '/api/v1/projects', token)).status).toBe(403);
    expect((await oauth(user.email, temporary)).status).toBe(403);
    expect(await call('POST', '/api/auth/change-password', token, { currentPassword: temporary, newPassword: temporary }))
      .toMatchObject({ status: 400, body: { error_code: 'password_unchanged' } });
    const changed = await call('POST', '/api/auth/change-password', token, { currentPassword: temporary, newPassword: 'my-own-password-3' });
    expect(changed.status).toBe(200);
    expect((await call('GET', '/api/projects', changed.body.data.token)).status).toBe(200);
    expect((await login(user.email, temporary)).status).toBe(401);
    expect((await login(user.email, 'my-own-password-3')).body.data.user.must_change_password).toBe(false);

    const audit = (await db.query("SELECT * FROM audit_events WHERE entity = 'user' AND action = 'password_reset' AND entity_id::text = $1", [String(user.id)])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].user_id).toBe(admin.id);
    expect(JSON.stringify(audit)).not.toMatch(/temporary-pass-9|scrypt/);
  });

  test('who may reset: owner, CEO, admin and COO, within their level, never themselves', async () => {
    const actors = {};
    for (const role of ['owner', 'owner_ceo', 'admin', 'coo', 'hr_manager', 'project_manager', 'client']) actors[role] = await makeUser(role);
    const reset = (actor, id, body = { temporary_password: 'temporary-pass-9' }) => call('POST', `/api/users/${id}/reset-password`, actor.token, body);
    for (const role of ['owner', 'owner_ceo', 'admin', 'coo']) expect([role, (await reset(actors[role], (await makeUser('storekeeper')).id)).status]).toEqual([role, 200]);
    for (const role of ['hr_manager', 'project_manager', 'client']) expect([role, (await reset(actors[role], (await makeUser('storekeeper')).id)).status]).toEqual([role, 403]);
    for (const role of ['admin', 'coo']) {
      expect(await reset(actors[role], actors.owner.id)).toMatchObject({ status: 403, body: { error_code: 'user_owner_level_required' } });
    }
    expect((await reset(actors.owner_ceo, (await makeUser('admin')).id)).status).toBe(200);
    expect(await reset(actors.owner, actors.owner.id)).toMatchObject({ status: 400, body: { error_code: 'user_self_password_reset' } });
    expect(await reset(actors.owner, 2147483000)).toMatchObject({ status: 404, body: { error_code: 'user_not_found' } });
    expect(await reset(actors.owner, 'abc')).toMatchObject({ status: 404, body: { error_code: 'user_not_found' } });
    expect(await reset(actors.owner, actors.client.id, { temporary_password: 'short' })).toMatchObject({ status: 400, body: { error_code: 'password_too_short' } });
  });

  test('OAuth password grant: failures lock the account like the normal login, and a lock from either side holds', async () => {
    const user = await makeUser('project_manager');
    expect((await oauth(user.email, password)).status).toBe(200);
    for (let i = 0; i < 5; i += 1) expect((await oauth(user.email, 'wrong-password-x')).status).toBe(401);
    expect((await oauth(user.email, password)).status).toBe(401);
    expect((await login(user.email, password)).status).toBe(401);

    const other = await makeUser('project_manager');
    for (let i = 0; i < 4; i += 1) await login(other.email, 'wrong-password-x');
    expect((await oauth(other.email, password)).status).toBe(200); // a success clears the counter
    expect(await one('SELECT 1 FROM auth_login_attempts WHERE email_key = $1', [other.email])).toBeUndefined();
    for (let i = 0; i < 5; i += 1) await login(other.email, 'wrong-password-x');
    expect((await oauth(other.email, password)).status).toBe(401);
  });
});
