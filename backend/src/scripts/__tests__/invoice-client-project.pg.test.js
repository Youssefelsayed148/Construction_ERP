// The client of an invoice belongs to its project, and the list and detail say whether the ledger holds the invoice.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
process.env.V1_RATE_LIMIT_PER_MIN = '100000';

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('invoice client and project (real PostgreSQL, real app)', () => {
  let db; let server; let base; let token; const clients = {}; const projects = {};
  const tag = `${Date.now()}`.slice(-9);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, body) => {
    const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const invoice = (project, client) => call('POST', '/api/invoices', { project_id: projects[project], client_id: clients[client], amount: 100, issue_date: '2026-12-01' });

  beforeAll(async () => {
    db = require('../../config/database');
    const user = await one("INSERT INTO users (name, email, password, role) VALUES ('invcl', $1, 'unused', 'owner') RETURNING id, token_version", [`${tag}@example.test`]);
    await db.query("INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = 'owner'", [user.id]);
    for (const key of ['own', 'contract', 'other']) {
      clients[key] = (await one("INSERT INTO clients (code, name_en, name_ar, client_type) VALUES ($1, $1, $1, 'test') RETURNING id", [`${key}-${tag}`.slice(0, 20)])).id;
    }
    for (const [key, client] of [['withClient', clients.own], ['without', null]]) {
      projects[key] = (await one("INSERT INTO projects (code, name, name_en, name_ar, client_id, status) VALUES ($1, $1, $1, $1, $2, 'active') RETURNING id", [`${key}-${tag}`.slice(0, 20), client])).id;
    }
    await db.query('INSERT INTO client_contracts (contract_number, project_id, client_id, original_value, revised_value) VALUES ($1, $2, $3, 1000, 1000)', [tag, projects.withClient, clients.contract]);
    token = require('../../services/tokens').signSession({ userId: user.id, tokenVersion: user.token_version });
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.pool?.end?.();
  });

  test('another client is refused, on create and on edit; nothing is written', async () => {
    const refused = await invoice('withClient', 'other');
    expect([refused.status, refused.body.error_code]).toEqual([400, 'invoice_client_mismatch']);
    expect((await one('SELECT count(*)::int AS n FROM invoices WHERE client_id = $1', [clients.other])).n).toBe(0);
    const made = await invoice('withClient', 'own');
    const edit = await call('PUT', `/api/invoices/${made.body.data.id}`, { client_id: clients.other });
    expect([edit.status, edit.body.error_code]).toEqual([400, 'invoice_client_mismatch']);
  });

  test("the project's client, a contract's client, and any client of a project without one are accepted", async () => {
    expect((await invoice('withClient', 'own')).status).toBe(201);
    expect((await invoice('withClient', 'contract')).status).toBe(201);
    expect((await invoice('without', 'other')).status).toBe(201);
  });

  test('a posted invoice says so', async () => {
    const { body } = await invoice('withClient', 'own');
    expect((await call('GET', `/api/invoices/${body.data.id}`)).body.data.is_posted).toBe(true);
    const list = await call('GET', `/api/invoices?project_id=${projects.withClient}`);
    expect(list.body.data.find((row) => row.id === body.data.id).is_posted).toBe(true);
    const changed = await call('PUT', `/api/invoices/${body.data.id}`, { amount: 200 });
    expect([changed.status, changed.body.error_code]).toEqual([409, 'invoice_posted']);
  });
});
