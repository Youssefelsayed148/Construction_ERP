'use strict';

// The accountants' project list (owner approval of 2026-12-28): code and name only, for creating an invoice
// (accountant_ar) or an expense (accountant_ap), without projects:view.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('project list of the accountants (real PostgreSQL)', () => {
  let db; let server; let base; let project; let other; let client; const users = {};
  const tag = `${Date.now()}-${process.pid}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];

  const addUser = async (key, role, projectId = null) => {
    const user = await one('INSERT INTO users (name, email, password, role) VALUES ($1, $2, \'unused\', $3) RETURNING id, token_version',
      [`apl-${key}`, `apl-${key}-${tag}@test.invalid`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [user.id, projectId, role]);
    users[key] = tokens.signSession({ userId: user.id, tokenVersion: user.token_version });
  };
  const call = async (who, path, body) => {
    const response = await fetch(`${base}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${users[who]}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const listed = async (who, path) => {
    const result = await call(who, `${path}?limit=100000`);
    expect([path, result.status]).toEqual([path, 200]);
    for (const row of result.body.data) expect(Object.keys(row).sort()).toEqual(['code', 'id', 'name', 'name_ar', 'name_en']);
    return result.body.data.map((row) => row.id);
  };

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    client = await one("INSERT INTO clients (name_en, name_ar, code) VALUES ('apl', 'عميل', $1) RETURNING id", [`C${tag}`]);
    const addProject = (name, code) => one(`INSERT INTO projects (name, name_en, name_ar, code, status, client_id, budget, contract_value)
      VALUES ($1, $1, 'مشروع', $2, 'active', $3, 1000000, 2000000) RETURNING id`, [name, code, client.id]);
    project = await addProject('apl', `APL${tag}`);
    other = await addProject('apl-other', `APLO${tag}`);
    await addUser('ar', 'accountant_ar');
    await addUser('ap', 'accountant_ap');
    await addUser('boundAr', 'accountant_ar', project.id);
    await addUser('boundAp', 'accountant_ap', project.id);
    await addUser('engineer', 'site_engineer', project.id);
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('each accountant lists ids, codes and names, and only for the record the role creates', async () => {
    expect(await listed('ar', '/invoices/projects')).toEqual(expect.arrayContaining([project.id, other.id]));
    expect(await listed('ap', '/expenses/projects')).toEqual(expect.arrayContaining([project.id, other.id]));
    expect((await call('ar', '/expenses/projects')).status).toBe(403);
    expect((await call('ap', '/invoices/projects')).status).toBe(403);
    for (const path of ['/invoices/projects', '/expenses/projects']) expect((await call('engineer', path)).status).toBe(403);
  });

  test('the rest of the projects API stays closed to them', async () => {
    for (const who of ['ar', 'ap', 'boundAr', 'boundAp']) {
      for (const path of ['/projects', '/projects/portfolio', `/projects/${project.id}`, '/projects/templates', '/projects/assignable-people', `/projects/${project.id}/workspace`]) {
        expect([who, path, (await call(who, path)).status]).toEqual([who, path, 403]);
      }
    }
  });

  test('a seat on one project lists that project only', async () => {
    expect(await listed('boundAr', '/invoices/projects')).toEqual([project.id]);
    expect(await listed('boundAp', '/expenses/projects')).toEqual([project.id]);
    expect((await call('boundAr', `/invoices/projects?project_id=${other.id}`)).status).toBe(403);
    expect((await call('boundAp', `/expenses/projects?project_id=${other.id}`)).status).toBe(403);
  });

  test('accountant_ar picks the client by hand and creates the invoice on the chosen project', async () => {
    const clients = await call('ar', '/clients?limit=100000');
    expect(clients.body.data.map((row) => row.id)).toContain(client.id);
    const invoice = { project_id: project.id, client_id: client.id, amount: 100, issue_date: '2026-12-28' };
    for (const who of ['ar', 'boundAr']) {
      const created = await call(who, '/invoices', invoice);
      expect([who, created.status, created.body.data?.project_id]).toEqual([who, 201, project.id]);
    }
    expect((await call('boundAr', '/invoices', { ...invoice, project_id: other.id })).status).toBe(403);
    expect((await call('ap', '/invoices', invoice)).status).toBe(403);
  });

  test('accountant_ap creates the expense on the chosen project', async () => {
    const expense = { project_id: project.id, category: 'fuel', description: 'apl', amount: 50, date: '2026-12-28' };
    for (const who of ['ap', 'boundAp']) {
      const created = await call(who, '/expenses', expense);
      expect([who, created.status, created.body.data?.project_id]).toEqual([who, 201, project.id]);
    }
    expect((await call('boundAp', '/expenses', { ...expense, project_id: other.id })).status).toBe(403);
    expect((await call('ar', '/expenses', expense)).status).toBe(403);
  });
});
