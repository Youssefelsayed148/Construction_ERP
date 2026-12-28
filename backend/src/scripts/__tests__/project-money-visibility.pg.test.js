// Real PostgreSQL, real app. Budgets, contract values and profit leave the API only for roles that run a project's
// money, and the internal steps of the RFI and submittal chains are open to internal roles.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'project-money-visibility-test-secret-0123456789ab';
process.env.APP_ENV = 'test';
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('project money visibility and internal replies (real PostgreSQL, real app)', () => {
  const tag = `pmv${Date.now()}`;
  let db, tokens, server, base, projectId;
  const users = {};

  const makeUser = async (role) => {
    const row = (await db.query("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $1) RETURNING id, token_version", [role, `${role}-${tag}@example.test`])).rows[0];
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, projectId, role]);
    users[role] = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const call = async (method, path, role, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${users[role].token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  beforeAll(async () => {
    db = require('../../config/database');
    tokens = require('../../services/tokens');
    projectId = (await db.query("INSERT INTO projects (code, name, name_ar, name_en, budget, contract_value, status) VALUES ($1, $1, $1, $1, 777000, 999000, 'active') RETURNING id", [tag])).rows[0].id;
    for (const role of ['storekeeper', 'hse_manager', 'procurement_manager', 'procurement_officer', 'site_engineer', 'technical_office_engineer', 'project_manager', 'finance_manager', 'quantity_surveyor']) await makeUser(role);
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test.each(['storekeeper', 'hse_manager', 'procurement_manager', 'procurement_officer', 'site_engineer'])('%s opens the project without its figures', async (role) => {
    for (const path of ['/api/projects', '/api/projects/portfolio', `/api/projects/${projectId}`]) {
      const res = await call('GET', path, role);
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).toContain(tag);
      expect(JSON.stringify(res.body)).not.toMatch(/budget|contract_value|777000|999000/);
    }
  });

  test.each(['hse_manager', 'procurement_manager'])('%s: the dashboards carry no profit, budget or collection', async (role) => {
    for (const path of ['/api/dashboard/portfolio', `/api/dashboard/project/${projectId}`, '/api/dashboard/overview']) {
      const res = await call('GET', path, role);
      expect([200, 403]).toContain(res.status);
      expect(JSON.stringify(res.body)).not.toMatch(/budget|contract_value|net_profit|forecast_|margin|revenue_collected|outstanding/);
    }
  });

  test.each(['project_manager', 'finance_manager', 'quantity_surveyor'])('%s still sees the figures', async (role) => {
    const res = await call('GET', `/api/projects/${projectId}`, role);
    if (res.status === 403) throw new Error(`${role} cannot open the project`);
    expect(Number(res.body.data.budget)).toBe(777000);
    expect(Number(res.body.data.contract_value)).toBe(999000);
  });

  test('internal roles take their own steps of a submittal and an RFI, and only those', async () => {
    const submittal = (await db.query("INSERT INTO project_submittals (project_id, submittal_number, title, status) VALUES ($1, $2, 'Tiles', 'submitted') RETURNING id", [projectId, `S-${tag}`])).rows[0];
    const reply = (role, stage) => call('POST', `/api/consultant/submittals/${submittal.id}/response`, role, { stage, comments: 'checked' });
    expect((await reply('storekeeper', 'internal_technical_review')).status).toBe(403);
    expect((await reply('technical_office_engineer', 'internal_technical_review')).status).toBe(201);
    const refused = await reply('technical_office_engineer', 'pm');
    expect(refused.status).toBe(403);
    expect(refused.body.error_code).toBe('approval_step_not_yours');
    expect((await reply('project_manager', 'pm')).status).toBe(201);
    expect((await reply('project_manager', 'consultant_coordinator')).status).toBe(403);

    const rfi = (await db.query("INSERT INTO project_rfis (project_id, rfi_number, subject, question, status, raised_by) VALUES ($1, $2, 'Level', 'Which?', 'open', $3) RETURNING id", [projectId, `R-${tag}`, users.site_engineer.id])).rows[0];
    const answered = await call('POST', `/api/consultant/rfis/${rfi.id}/response`, 'project_manager', { stage: 'coordinator', body: 'See A-101' });
    expect(answered.status).toBe(201);
    expect((await call('GET', `/api/consultant/rfis/${rfi.id}/responses`, 'site_engineer')).status).toBe(200);
  });
});
