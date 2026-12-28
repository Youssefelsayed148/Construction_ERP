// Real PostgreSQL + real app. Payroll moves draft -> approved -> paid -> posted to finance, the preparer does not approve,
// and net pay is basic + allowances - deductions.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('payroll lifecycle (real PostgreSQL, real app)', () => {
  let server; let base; let db; let preparer; let approver; let owner; let employee;
  const tag = String(Date.now()).slice(-8);
  let year = 2300;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const makeUser = async (role) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $1) RETURNING id, token_version", [role, `pl-${role}-${tag}@test.io`]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = $2', [row.id, role]);
    return { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const create = async () => {
    year += 1;
    const r = await call('POST', '/api/payroll', preparer, { month: 1, year });
    expect(r.status).toBe(201);
    return r.body.data;
  };
  // Deciding outside the approval steps is the owner's, with a written reason.
  const put = (id, body, user = approver) => call('PUT', `/api/payroll/${id}`, user, ['approved', 'rejected'].includes(body.status) ? { comment: 'owner decision', ...body } : body);
  const code = (r) => [r.status, r.body.error_code];
  const row = (id) => one('SELECT status, posted_to_finance, total_basic_salary::text basic, total_net_salary::text net FROM payroll_periods WHERE id = $1', [id]);
  const entries = async (id) => (await db.query("SELECT total_amount::text a FROM journal_entries WHERE reference_type = 'payroll' AND reference_id = $1", [id])).rows;

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    preparer = await makeUser('finance_manager'); approver = await makeUser('admin'); owner = await makeUser('owner');
    employee = (await one("INSERT INTO employees (name, salary, status) VALUES ($1, 1000.10, 'active') RETURNING id", [`pl-${tag}`])).id;
  });
  afterAll(async () => {
    await db.query("UPDATE employees SET status = 'inactive' WHERE id = $1", [employee]);
    await new Promise((resolve) => server.close(resolve)); await db.pool.end();
  });

  test('the steps cannot be skipped or reversed, and only a paid period is posted, once', async () => {
    const { id, total_net_salary: net } = await create();
    expect(code(await put(id, { status: 'paid' }))).toEqual([409, 'payroll_transition_invalid']);
    expect(code(await put(id, { posted_to_finance: true }))).toEqual([409, 'payroll_not_paid']);
    expect((await put(id, { status: 'approved' })).status).toBe(200);
    for (const status of ['draft', 'rejected']) expect(code(await put(id, { status }))).toEqual([409, 'payroll_transition_invalid']);
    expect(code(await put(id, { posted_to_finance: true }))).toEqual([409, 'payroll_not_paid']);
    expect(await entries(id)).toHaveLength(0);
    expect((await put(id, { status: 'paid' })).status).toBe(200);
    expect((await put(id, { posted_to_finance: true })).status).toBe(200);
    expect((await put(id, { posted_to_finance: true })).status).toBe(200); // a retry changes nothing
    expect((await entries(id)).map((e) => Number(e.a))).toEqual([Number(net)]);
    expect(code(await put(id, { posted_to_finance: false }))).toEqual([409, 'payroll_already_posted']);
    expect(code(await put(id, { status: 'approved' }))).toEqual([409, 'payroll_transition_invalid']);
    expect(await row(id)).toMatchObject({ status: 'paid', posted_to_finance: true });
  });

  test('the preparer cannot approve the period', async () => {
    const { id } = await create();
    expect(code(await put(id, { status: 'approved' }, preparer))).toEqual([403, 'approval_chain_required']);
    await db.query('UPDATE payroll_periods SET created_by = $1 WHERE id = $2', [approver.id, id]);
    expect(code(await put(id, { status: 'approved' }))).toEqual([403, 'maker_checker_violation']);
    await db.query('UPDATE payroll_periods SET created_by = $1 WHERE id = $2', [preparer.id, id]);
    expect(await row(id)).toMatchObject({ status: 'draft' });
    expect((await put(id, { status: 'approved' })).status).toBe(200);
  });

  test('a rejected period goes back to draft and can then be approved', async () => {
    const { id } = await create();
    expect((await put(id, { status: 'rejected' })).status).toBe(200);
    expect(code(await put(id, { status: 'approved' }))).toEqual([409, 'payroll_transition_invalid']);
    expect((await put(id, { status: 'draft' }, preparer)).status).toBe(200);
    expect((await put(id, { status: 'approved' })).status).toBe(200);
  });

  test('net pay is basic + allowances - deductions, fixed at approval and posted to the ledger', async () => {
    const period = await create();
    const mine = () => one('SELECT basic_salary::text b, net_salary::text n FROM payroll_details WHERE payroll_id = $1 AND employee_id = $2', [period.id, employee]);
    expect(await mine()).toEqual({ b: '1000.10', n: '1000.10' });
    await db.query('UPDATE payroll_details SET allowances = 250.25, deductions = 100.05 WHERE payroll_id = $1 AND employee_id = $2', [period.id, employee]);
    expect((await put(period.id, { status: 'approved' })).status).toBe(200);
    expect(await mine()).toEqual({ b: '1000.10', n: '1150.30' });
    const after = await row(period.id);
    expect(Number(after.net)).toBeCloseTo(Number(period.total_net_salary) + 150.2, 2);
    expect(after.basic).toBe(period.total_basic_salary);
    expect((await put(period.id, { status: 'paid', posted_to_finance: true })).status).toBe(200);
    expect((await entries(period.id)).map((e) => Number(e.a))).toEqual([Number(after.net)]);
  });

  test('an approved or paid period cannot be deleted', async () => {
    const empty = await one("INSERT INTO payroll_periods (period_name, month, year, status) VALUES ($1, 2, 2399, 'approved') RETURNING id", [`pl-${tag}`]);
    expect(code(await call('DELETE', `/api/payroll/${empty.id}`, owner))).toEqual([409, 'payroll_period_locked']);
    await db.query("UPDATE payroll_periods SET status = 'draft' WHERE id = $1", [empty.id]);
    expect((await call('DELETE', `/api/payroll/${empty.id}`, owner)).status).toBe(200);
  });

  test('two approvals at once: one wins and one audit entry is written', async () => {
    const { id } = await create();
    const rs = await Promise.all([put(id, { status: 'approved' }), put(id, { status: 'approved' }), put(id, { status: 'rejected' })]);
    expect(rs.every((r) => [200, 409].includes(r.status))).toBe(true);
    expect((await one("SELECT count(*)::int n FROM activity_log WHERE module = 'payroll' AND entity_id = $1 AND new_status = 'approved' AND old_status = 'draft'", [id])).n)
      .toBe((await row(id)).status === 'approved' ? 1 : 0);
  });
});
