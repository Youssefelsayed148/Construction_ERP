// Real PostgreSQL + real app. Giving people access to projects: site and project staff start without every project,
// a portal account is linked to its organization and its portal opens, and limiting someone replaces "all projects".
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('project access (real PostgreSQL, real app)', () => {
  let app; let server; let base; let db; let pA; let pB;
  const tag = String(Date.now()).slice(-8);
  const made = []; const users = {}; const orgs = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const makeUser = async (key, role, projectId) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version",
      [`acc-${key}`, `acc-${key}-${tag}@test.io`, role]);
    if (projectId !== undefined) await one('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3 RETURNING id', [row.id, projectId, role]);
    made.push(row.id);
    users[key] = { id: row.id, role, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
    return users[key];
  };
  const seats = async (id) => (await db.query('SELECT project_id FROM user_project_roles WHERE user_id = $1 ORDER BY project_id NULLS FIRST', [id])).rows.map((r) => r.project_id);
  const register = async (role, extra = {}) => {
    const res = await call('POST', '/api/auth/register', users.owner, { name: role, email: `reg-${made.length}-${tag}@test.io`, password: 'a-long-password-1', role, ...extra });
    if (res.body.data) made.push(res.body.data.id);
    return res;
  };
  const grant = (actor, body) => call('POST', '/api/organizations/team', actor, body);

  beforeAll(async () => {
    ({ app } = require('../../../server'));
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const project = async (s) => (await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $2, 'active') RETURNING id", [`access ${s}`, `AC${tag}${s}`])).id;
    pA = await project('A'); pB = await project('B');
    for (const type of ['client', 'supplier', 'subcontractor', 'consultant']) {
      orgs[type] = (await one('INSERT INTO organizations (code, name_en, name_ar, org_type) VALUES ($1, $1, $1, $2) RETURNING id', [`${type.slice(0, 3)}${tag}`, type])).id;
    }
    await makeUser('owner', 'owner', null);
    await makeUser('ceo', 'owner_ceo', null);
    await makeUser('coo', 'coo', null);
    await makeUser('pm', 'project_manager', pA);
  });
  afterAll(async () => {
    await db.query('DELETE FROM user_project_roles WHERE user_id = ANY($1::int[])', [made]);
    await db.query('UPDATE users SET is_active = false WHERE id = ANY($1::int[])', [made]);
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('a new account: staff only on the named projects, head office everywhere, the choice wins', async () => {
    const bare = await register('site_engineer');
    expect([bare.status, await seats(bare.body.data.id)]).toEqual([201, []]);
    const named = await register('site_engineer', { project_ids: [pA, pB] });
    expect(await seats(named.body.data.id)).toEqual([pA, pB]);
    expect(await seats((await register('site_engineer', { all_projects: true })).body.data.id)).toEqual([null]);
    expect(await seats((await register('finance_manager')).body.data.id)).toEqual([null]);
    expect(await seats((await register('storekeeper', { project_ids: [pA] })).body.data.id)).toEqual([pA]);
    const unknown = await register('site_engineer', { project_ids: [2147483000] });
    expect(unknown.status).toBe(404);
    expect(await seats((await register('client_executive', { all_projects: true })).body.data.id)).toEqual([]);
  });

  test('limiting someone replaces their access to every project and can be undone', async () => {
    const eng = await makeUser('eng', 'site_engineer', null);
    const before = await call('GET', '/api/projects?limit=500', eng);
    expect(before.body.data.some((p) => p.id === pB)).toBe(true);
    const kept = await grant(users.coo, { project_id: pA, user_id: eng.id, role_key: 'site_engineer' });
    expect([kept.status, kept.body.data.narrowed, await seats(eng.id)]).toEqual([201, false, [null, pA]]);
    const pm = await grant(users.pm, { project_id: pA, user_id: eng.id, role_key: 'quantity_surveyor', limit_to_projects: true });
    expect([pm.status, pm.body.error_code]).toEqual([403, 'team_limit_forbidden']);
    const limited = await grant(users.coo, { project_id: pA, user_id: eng.id, role_key: 'quantity_surveyor', limit_to_projects: true });
    expect([limited.status, limited.body.data.narrowed, await seats(eng.id)]).toEqual([201, true, [pA, pA]]);
    const after = await call('GET', '/api/projects?limit=500', eng);
    expect(after.body.data.map((p) => p.id)).toEqual([pA]);
    const all = await grant(users.coo, { all_projects: true, user_id: eng.id, role_key: 'site_engineer' });
    expect([all.status, all.body.data.assignment.project_id]).toEqual([201, null]);
    expect((await grant(users.coo, { all_projects: true, user_id: eng.id, role_key: 'site_engineer' })).status).toBe(409);
    expect((await grant(users.pm, { all_projects: true, user_id: eng.id, role_key: 'site_manager' })).status).toBe(403);
  });

  test('a top account cannot be limited, nor lose its own or a higher account its access', async () => {
    const res = await grant(users.coo, { project_id: pA, user_id: users.ceo.id, role_key: 'project_manager', limit_to_projects: true });
    expect([res.status, res.body.error_code]).toEqual([400, 'team_limit_top_role']);
    const seatId = async (id) => (await one('SELECT id FROM user_project_roles WHERE user_id = $1 AND project_id IS NULL', [id])).id;
    for (const target of ['ceo', 'coo']) {
      const removal = await call('DELETE', `/api/organizations/team/${await seatId(users[target].id)}`, users.coo);
      expect([target, removal.status]).toEqual([target, 403]);
    }
  });

  test.each([['client_executive', 'client', '/api/client-portal/dashboard'], ['consultant_reviewer', 'consultant', '/api/consultant/projects'],
    ['subcontractor_manager', 'subcontractor', '/api/portal/subcontractor/dashboard'], ['supplier_sales', 'supplier', '/api/portal/supplier/dashboard']])(
    'a %s seat with its organization opens the portal of that project', async (role, type, portal) => {
      const person = await makeUser(role, role);
      const denied = await grant(users.pm, { project_id: pA, user_id: person.id, role_key: role, organization_id: orgs[type] });
      expect([denied.status, denied.body.error_code]).toEqual([403, 'team_organization_link_required']);
      const other = type === 'client' ? 'supplier' : 'client';
      const wrong = await grant(users.ceo, { project_id: pA, user_id: person.id, role_key: role, organization_id: orgs[other] });
      expect([wrong.status, wrong.body.error_code]).toEqual([400, 'team_organization_mismatch']);
      expect(await seats(person.id)).toEqual([]);

      const res = await grant(users.ceo, { project_id: pA, user_id: person.id, role_key: role, organization_id: orgs[type] });
      expect(res.status).toBe(201);
      const part = await one('SELECT * FROM project_participants WHERE project_id = $1 AND organization_id = $2 AND participant_type = $3', [pA, orgs[type], type]);
      expect(part.portal_access_enabled).toBe(true);
      const link = () => one('SELECT is_active FROM organization_users WHERE user_id = $1 AND organization_id = $2', [person.id, orgs[type]]);
      expect((await link()).is_active).toBe(true);
      expect((await call('GET', portal, person)).status).toBe(200);
      // The project manager may now add the same person's organization on their own project.
      const again = await grant(users.pm, { project_id: pA, user_id: person.id, role_key: type, organization_id: orgs[type] });
      expect(again.status).toBe(201);
      for (const id of [again.body.data.assignment.id, res.body.data.assignment.id]) expect((await call('DELETE', `/api/organizations/team/${id}`, users.ceo)).status).toBe(200);
      expect((await link()).is_active).toBe(false);
      expect((await call('GET', portal, person)).status).toBe(403);
    });

  test('the list and the people offered follow the project', async () => {
    const list = await call('GET', `/api/organizations/team?project_id=${pA}`, users.pm);
    expect(list.body.data.every((row) => row.project_id === pA)).toBe(true);
    expect((await call('GET', `/api/organizations/team?project_id=${pB}`, users.pm)).status).toBe(403);
    const mine = await call('GET', `/api/organizations/team?user_id=${users.pm.id}`, users.ceo);
    expect(mine.body.data).toEqual([expect.objectContaining({ user_id: users.pm.id, project_id: pA, role_key: 'project_manager', project_name_en: 'access A' })]);
    const people = await call('GET', `/api/organizations/team/candidates?project_id=${pA}`, users.pm);
    expect(people.status).toBe(200);
    expect(people.body.data.find((p) => p.id === users.ceo.id)).toEqual({ id: users.ceo.id, name: 'acc-ceo', role: 'owner_ceo', all_projects: true, organizations: [], portal: null, project_staff: false });
    const engineer = await makeUser('plain', 'site_engineer', pA);
    expect((await call('GET', `/api/organizations/team/candidates?project_id=${pA}`, engineer)).status).toBe(403);
  });

  test('someone limited to assigned projects reaches the project they create', async () => {
    const created = await call('POST', '/api/projects', users.pm, { name_en: `mine ${tag}`, name_ar: `mine ${tag}` });
    expect([created.status, created.body.error]).toEqual([201, undefined]);
    const id = created.body.data.project?.id || created.body.data.id;
    expect(await seats(users.pm.id)).toContain(id);
  });
});
