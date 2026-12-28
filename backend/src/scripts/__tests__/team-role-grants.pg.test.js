// Real PostgreSQL + real app. Who may grant or remove project roles (services/teamService.js):
// privileged roles only by owner/admin/owner_ceo/coo, nobody else on their own seats, only on projects the
// actor is assigned to, and portal accounts stay inside their portal family. Also covers the project wizard.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('team role grants (real PostgreSQL, real app)', () => {
  let app; let server; let base; let db; let pA; let pB;
  const tag = String(Date.now()).slice(-8);
  const users = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const seat = async (userId, roleKey, projectId) => (await one(
    'INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3 RETURNING id',
    [userId, projectId, roleKey])).id;
  // projectId undefined = no seat at all; null = company-wide.
  const makeUser = async (key, role, projectId) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version",
      [`grant-${key}`, `grant-${key}-${tag}@test.io`, role]);
    if (projectId !== undefined) await seat(row.id, role, projectId);
    users[key] = { id: row.id, role, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const seatsOf = async (userId) => (await db.query(
    'SELECT r.key FROM user_project_roles upr JOIN roles r ON r.id = upr.role_id WHERE upr.user_id = $1 ORDER BY r.key', [userId]
  )).rows.map((r) => r.key);

  beforeAll(async () => {
    ({ app } = require('../../../server'));
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const makeProject = async (s) => (await one(
      "INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $2, 'active') RETURNING id", [`grant ${s}`, `GR${tag}${s}`])).id;
    pA = await makeProject('A');
    pB = await makeProject('B');
    await makeUser('owner', 'owner', null);
    await makeUser('coo', 'coo', null);
    await makeUser('pm', 'project_manager', pA);
    await makeUser('companyPm', 'project_manager', null);
    await makeUser('worker', 'staff');
    await makeUser('engineer', 'site_engineer');
    await makeUser('clientUser', 'client_executive');
  });

  afterAll(async () => {
    const ids = Object.values(users).map((u) => u.id);
    await db.query('DELETE FROM user_project_roles WHERE user_id = ANY($1::int[])', [ids]);
    await db.query('UPDATE users SET is_active = false WHERE id = ANY($1::int[])', [ids]);
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test.each(['/api/team', '/api/organizations/team'])('%s: a project manager cannot grant privileged or wildcard roles to anyone', async (path) => {
    for (const roleKey of ['owner', 'admin', 'owner_ceo', 'coo', 'projects_director', 'finance_manager', 'engineer', 'accountant', 'staff']) {
      const res = await call('POST', path, users.pm, { project_id: pA, user_id: users.worker.id, role_key: roleKey });
      expect([roleKey, res.status, res.body.error_code]).toEqual([roleKey, 403, 'team_role_privileged']);
    }
    expect(await seatsOf(users.worker.id)).toEqual([]);
  });

  test('a project manager cannot give themself any role, privileged or not', async () => {
    const owner = await call('POST', '/api/team', users.pm, { project_id: pA, user_id: users.pm.id, role_key: 'owner' });
    expect([owner.status, owner.body.error_code]).toEqual([403, 'team_role_privileged']);
    const plain = await call('POST', '/api/team', users.pm, { project_id: pA, user_id: users.pm.id, role_key: 'quantity_surveyor' });
    expect([plain.status, plain.body.error_code]).toEqual([403, 'team_self_assignment']);
    expect(await seatsOf(users.pm.id)).toEqual(['project_manager']);
  });

  test('a project manager still staffs their own project, and only that one', async () => {
    const own = await call('POST', '/api/team', users.pm, { project_id: pA, user_id: users.engineer.id, role_key: 'site_engineer' });
    expect(own.status).toBe(201);
    expect(own.body.data.user).toEqual({ id: users.engineer.id, name: 'grant-engineer', is_active: true });
    const foreign = await call('POST', '/api/team', users.pm, { project_id: pB, user_id: users.engineer.id, role_key: 'site_engineer' });
    expect(foreign.status).toBe(403);
    const audit = await one("SELECT count(*)::int AS n FROM audit_events WHERE entity = 'team_assignment' AND entity_id = $1 AND action = 'create'", [own.body.data.assignment.id]);
    expect(audit.n).toBe(1);
  });

  test('the top roles may grant and remove privileged roles, themselves included', async () => {
    for (const actor of ['owner', 'coo']) {
      const granted = await call('POST', '/api/team', users[actor], { project_id: pB, user_id: users.worker.id, role_key: 'projects_director' });
      expect([actor, granted.status]).toEqual([actor, 201]);
      // DELETE needs team.delete, which only wildcard roles hold today: the owner removes both.
      expect((await call('DELETE', `/api/team/${granted.body.data.assignment.id}`, users.owner)).status).toBe(200);
      const self = await call('POST', '/api/team', users[actor], { project_id: pB, user_id: users[actor].id, role_key: 'project_manager' });
      expect([actor, self.status]).toEqual([actor, 201]);
    }
  });

  test('removal follows the same rules', async () => {
    const team = require('../../services/teamService');
    const remove = (id, actor) => db.transaction((client) => team.removeTeamMember(client.query.bind(client), id, { removed_by: actor.id }));
    const privileged = await seat(users.worker.id, 'finance_manager', pA);
    await expect(remove(privileged, users.pm)).rejects.toMatchObject({ status: 403, error_code: 'team_role_privileged' });
    const ownSeat = (await one('SELECT id FROM user_project_roles WHERE user_id = $1', [users.pm.id])).id;
    await expect(remove(ownSeat, users.pm)).rejects.toMatchObject({ status: 403, error_code: 'team_self_assignment' });
    const foreign = await seat(users.engineer.id, 'site_engineer', pB);
    await expect(remove(foreign, users.pm)).rejects.toMatchObject({ status: 403, error_code: 'team_project_out_of_scope' });
    // A wildcard seat on project A carries team.delete there: the ordinary seat goes, the company-wide one does not.
    await seat(users.pm.id, 'engineer', pA);
    const companyWide = await seat(users.engineer.id, 'site_engineer', null);
    await expect(remove(companyWide, users.pm)).rejects.toMatchObject({ status: 403, error_code: 'team_project_out_of_scope' });
    const ordinary = (await one('SELECT id FROM user_project_roles WHERE user_id = $1 AND project_id = $2', [users.engineer.id, pA])).id;
    expect((await call('DELETE', `/api/team/${ordinary}`, users.pm)).status).toBe(200);
    expect(await one('SELECT id FROM user_project_roles WHERE id = $1', [ordinary])).toBeUndefined();
    await db.query("DELETE FROM user_project_roles WHERE user_id = $1 AND role_id = (SELECT id FROM roles WHERE key = 'engineer')", [users.pm.id]);
  });

  test('portal accounts take only roles of their own family; internal accounts take no portal role', async () => {
    const cases = [
      [users.clientUser.id, 'project_manager', 400], [users.clientUser.id, 'supplier_sales', 400],
      [users.worker.id, 'client_executive', 400], [users.clientUser.id, 'client_reviewer', 201], [users.clientUser.id, 'client', 201],
    ];
    for (const [userId, roleKey, status] of cases) {
      const res = await call('POST', '/api/team', users.owner, { project_id: pA, user_id: userId, role_key: roleKey });
      expect([roleKey, res.status]).toEqual([roleKey, status]);
      if (status === 400) expect(res.body.error_code).toBe('team_role_account_mismatch');
    }
  });

  test('the project wizard applies the same rules and rolls the project back', async () => {
    const employee = (await one("INSERT INTO employees (code, name, email) VALUES ($1, 'Grant Wiz', $2) RETURNING id", [`G${tag}`, `grant-wiz-${tag}@test.io`])).id;
    const create = (actor, name, userId, role) => call('POST', '/api/projects/wizard', actor, {
      name_ar: `${name} ${tag}`, name_en: `${name} ${tag}`, team: [{ employee_id: employee, user_id: userId, role }],
    });
    const projectCount = async () => (await one('SELECT count(*)::int AS n FROM projects WHERE name_en LIKE $1', [`%${tag}`])).n;
    const self = await create(users.companyPm, 'wiz self', users.companyPm.id, 'qs');
    expect([self.status, self.body.error_code]).toEqual([403, 'team_self_assignment']);
    const outsider = await create(users.owner, 'wiz client', users.clientUser.id, 'site_engineer');
    expect([outsider.status, outsider.body.error_code]).toEqual([400, 'team_role_account_mismatch']);
    expect(await projectCount()).toBe(0);
    // The creator may still name themself in the role their account already has, and staff others.
    expect((await create(users.companyPm, 'wiz pm', users.companyPm.id, 'project_manager')).status).toBe(201);
    expect((await create(users.companyPm, 'wiz staff', users.engineer.id, 'site_engineer')).status).toBe(201);
    expect(await projectCount()).toBe(2);
  });
});
