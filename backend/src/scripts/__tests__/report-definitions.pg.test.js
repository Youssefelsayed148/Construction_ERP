'use strict';

// Every catalog report must run against the migrated schema: a wrong column used to come back as an empty report.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const { REPORTS } = require('../../utils/reporting');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('report definitions (real PostgreSQL)', () => {
  let db; let server; let base; let token; let project; let request;
  const tag = `${Date.now()}-${process.pid}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const get = async (path) => {
    const response = await fetch(`${base}/api/reports/${path}`, { headers: { Authorization: `Bearer ${token}` } });
    const text = await response.text();
    return { status: response.status, body: response.headers.get('content-type').includes('json') ? JSON.parse(text) : text };
  };

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const owner = await one("INSERT INTO users (name, email, password, role) VALUES ('rd', $1, 'unused', 'owner') RETURNING id, token_version", [`rd-${tag}@test.invalid`]);
    await db.query("INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = 'owner'", [owner.id]);
    token = tokens.signSession({ userId: owner.id, tokenVersion: owner.token_version });
    project = await one("INSERT INTO projects (name, code, status) VALUES ('rd', $1, 'active') RETURNING id", [`RD${tag}`]);
    request = await one("INSERT INTO purchase_requests (request_number, project_id, status, amount) VALUES ($1, $2, 'draft', 10) RETURNING id", [`PR-RD-${tag}`, project.id]);
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test.each(Object.keys(REPORTS))('%s runs as data and CSV, unscoped and by project', async (key) => {
    const columns = REPORTS[key].columns.map(([column]) => column);
    const sorts = columns.map((column) => `data/${key}?sort=${column}`);
    const scoped = key === 'employees' ? [] : [`data/${key}?project_id=${project.id}`, `export/${key}?format=csv&project_id=${project.id}`];
    for (const path of [`data/${key}`, `export/${key}?format=csv`, ...sorts, ...scoped]) {
      const result = await get(path);
      expect({ path, status: result.status, error: result.body.error }).toEqual({ path, status: 200, error: undefined });
    }
  });

  test('rows come back under the stored column names', async () => {
    const result = await get(`data/purchase_requests?project_id=${project.id}`);
    expect(result.body.data.rows).toEqual([expect.objectContaining({ id: request.id, request_number: `PR-RD-${tag}` })]);
  });

  test('the automatic project report runs every section query', async () => {
    const result = await get(`project-report/${project.id}`);
    expect(result.status).toBe(200);
    expect(result.body.data.sections.length).toBeGreaterThanOrEqual(19);
  });

  test('a failing query is reported as an error, not as an empty report', async () => {
    const spec = REPORTS.ncrs;
    const columns = spec.columns;
    spec.columns = [...columns, ['no_such_column', 'Broken']];
    const silence = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const path of ['data/ncrs', 'export/ncrs?format=csv']) {
        expect(await get(path)).toMatchObject({ status: 500, body: { success: false, error_code: 'internal_error' } });
      }
    } finally {
      spec.columns = columns;
      silence.mockRestore();
    }
  });
});
