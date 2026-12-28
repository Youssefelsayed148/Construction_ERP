// What a form sends is what it gets back: dates keep their day on a server east of UTC, optional amounts may be left
// empty, and a value that is offered is stored. Found by frontend/e2e/forms-live.spec.js.
process.env.TZ = 'Africa/Cairo';
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const db = require('../../config/database');
const tokens = require('../../services/tokens');
const { lookupDelegation } = require('../../services/delegationService');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('form round trips (real PostgreSQL)', () => {
  const tag = String(Date.now()).slice(-7);
  let server; let base; let token; let userId; let projectId;
  const row = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, body) => {
    const response = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };

  beforeAll(async () => {
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const user = await row("INSERT INTO users (name,email,password,role,is_active) VALUES ('Form owner',$1,'x','owner',true) RETURNING id,token_version", [`forms-${tag}@test.invalid`]);
    userId = user.id;
    await db.query("INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,NULL,id FROM roles WHERE key='owner'", [userId]);
    token = tokens.signSession({ userId, tokenVersion: user.token_version || 0 });
    projectId = (await row("INSERT INTO projects (name,name_en,code,status) VALUES ($1,$1,$1,'active') RETURNING id", [`FRT${tag}`])).id;
  });
  afterAll(async () => { await new Promise((resolve) => { server.close(resolve); }); await db.pool.end(); });

  test('a date comes back as the day that was typed, however often it is saved', async () => {
    const made = await call('POST', '/hr/employees', { name_ar: 'موظف', name_en: 'Dated', hire_date: '2027-03-12' });
    expect(made.status).toBe(201);
    expect(made.body.data.hire_date.slice(0, 10)).toBe('2027-03-12');
    const again = await call('PUT', `/hr/employees/${made.body.data.id}`, { hire_date: made.body.data.hire_date.slice(0, 10) });
    expect(again.body.data.hire_date.slice(0, 10)).toBe('2027-03-12');
    expect((await row('SELECT hire_date::text AS day FROM employees WHERE id = $1', [made.body.data.id])).day).toBe('2027-03-12');
  });

  test('an employee keeps the chosen status, and the salary may be empty on create and cleared on edit', async () => {
    const made = await call('POST', '/hr/employees', { name_ar: 'موظف', name_en: 'Leave', status: 'on_leave', salary: null });
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ status: 'on_leave', salary: '0.00' });
    await call('PUT', `/hr/employees/${made.body.data.id}`, { salary: 1500.75 });
    const cleared = await call('PUT', `/hr/employees/${made.body.data.id}`, { salary: null });
    expect(cleared.status).toBe(200);
    expect(Number(cleared.body.data.salary)).toBe(0);
    expect((await call('POST', '/hr/employees', { name_ar: 'س', salary: -1 })).status).toBe(400);
  });

  test('a labourer daily rate and equipment amounts may be cleared', async () => {
    const labourer = await call('POST', '/hr/laborers', { full_name: 'عامل', daily_rate: null });
    expect(labourer.status).toBe(201);
    await call('PUT', `/hr/laborers/${labourer.body.data.id}`, { daily_rate: 300 });
    const cleared = await call('PUT', `/hr/laborers/${labourer.body.data.id}`, { daily_rate: null });
    expect(cleared.status).toBe(200);
    expect(Number(cleared.body.data.daily_rate)).toBe(0);
    const asset = await row("INSERT INTO assets (code,name,name_en,asset_type,status,purchase_cost,hourly_rate) VALUES ($1,'a','a','equipment','active',10,20) RETURNING id", [`A${tag}`]);
    const updated = await call('PUT', `/assets/${asset.id}`, { purchase_cost: null, hourly_rate: null });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ purchase_cost: null, hourly_rate: null });
  });

  test('document numbering refuses a prefix that does not fit instead of failing', async () => {
    expect((await call('PUT', `/docs/numbering/${projectId}`, { rev_prefix: 'TOOLONG' })).status).toBe(400);
    expect((await call('PUT', `/docs/numbering/${projectId}`, { rev_prefix: 'REV', doc_prefix: 'P-1' })).status).toBe(200);
  });

  test('a maintenance interval that is not a whole number is refused, not a failure', async () => {
    const asset = await row("INSERT INTO assets (code,name,name_en,asset_type,status) VALUES ($1,'m','m','equipment','active') RETURNING id", [`M${tag}`]);
    const body = { asset_id: asset.id, project_id: projectId, title: 'Oil', scheduled_date: '2027-03-10' };
    const refused = await call('POST', '/maintenance', { ...body, interval_value: 1.5 });
    expect(refused.status).toBe(400);
    expect((await call('POST', '/maintenance', { ...body, interval_value: 2 })).status).toBe(201);
  });

  test('optional maintenance values may be emptied on an existing reminder', async () => {
    const asset = await row("INSERT INTO assets (code,name,name_en,asset_type,status) VALUES ($1,'c','c','equipment','active') RETURNING id", [`C${tag}`]);
    const made = await call('POST', '/maintenance', { asset_id: asset.id, project_id: projectId, title: 'Grease', scheduled_date: '2027-03-10', next_due_date: '2027-04-10', estimated_cost: 50, description: 'x' });
    const cleared = await call('PUT', `/maintenance/${made.body.data.id}`, { next_due_date: null, estimated_cost: null, estimated_hours: null, actual_cost: null, interval_value: null, description: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data).toMatchObject({ next_due_date: null, estimated_cost: null, description: '' });
  });

  test('a delegation covers its first and its last day', async () => {
    const other = await row("INSERT INTO users (name,email,password,role,is_active) VALUES ('Delegate',$1,'x','coo',true) RETURNING id", [`delegate-${tag}@test.invalid`]);
    await db.query("INSERT INTO delegations (delegate_from_user_id,delegate_user_id,module_scope,valid_from,valid_to,is_active) VALUES ($1,$2,'*','2027-03-10','2027-03-12',true)", [userId, other.id]);
    const { rowMatchesWindow } = require('../../services/delegationService');
    const stored = await lookupDelegation(db.query, other.id, userId, { now: '2027-03-12T09:00:00Z' });
    expect(stored).toBeTruthy();
    if (rowMatchesWindow) expect(['2027-03-09', '2027-03-10', '2027-03-12', '2027-03-13'].map((day) => rowMatchesWindow(stored, day))).toEqual([false, true, true, false]);
  });
});
