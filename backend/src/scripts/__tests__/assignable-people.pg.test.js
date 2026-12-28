'use strict';

process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('work-order assignable people lookup (real PostgreSQL)', () => {
  let db; let server; let base; let project; let other; const users = {};
  const tag = `${Date.now()}-${process.pid}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];

  const addUser = async (key, role, projectId) => {
    const user = await one('INSERT INTO users (name, email, password, role) VALUES ($1, $2, \'unused\', $3) RETURNING id, token_version',
      [`ap-${key}`, `ap-${key}-${tag}@test.invalid`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [user.id, projectId, role]);
    users[key] = { ...user, token: tokens.signSession({ userId: user.id, tokenVersion: user.token_version }) };
  };
  const lookup = async (who, projectId) => {
    const response = await fetch(`${base}/api/work-orders/project/${projectId}/assignable-people`, { headers: { Authorization: `Bearer ${users[who].token}` } });
    return { status: response.status, body: await response.json() };
  };

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = await one("INSERT INTO projects (name, code, status) VALUES ('ap', $1, 'active') RETURNING id", [`AP${tag}`]);
    other = await one("INSERT INTO projects (name, code, status) VALUES ('ap-other', $1, 'active') RETURNING id", [`APO${tag}`]);
    await addUser('pm', 'project_manager', project.id);
    await addUser('engineer', 'site_engineer', project.id);
    await addUser('elsewhere', 'site_engineer', other.id);
    await addUser('client', 'client_executive', project.id);
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('an editor sees internal people on the project, with id, name and role only', async () => {
    const result = await lookup('pm', project.id);
    expect(result.status).toBe(200);
    const ids = result.body.data.map((row) => row.id);
    expect(ids).toEqual(expect.arrayContaining([users.pm.id, users.engineer.id]));
    expect(ids).not.toContain(users.elsewhere.id);
    expect(ids).not.toContain(users.client.id);
    for (const row of result.body.data) expect(Object.keys(row).sort()).toEqual(['id', 'name', 'role']);
  });

  test('a view-only role and another project are refused; the user directory stays closed', async () => {
    expect((await lookup('engineer', project.id)).status).toBe(403);
    expect((await lookup('pm', other.id)).status).toBe(403);
    const directory = await fetch(`${base}/api/users`, { headers: { Authorization: `Bearer ${users.pm.token}` } });
    expect(directory.status).toBe(403);
  });
});
