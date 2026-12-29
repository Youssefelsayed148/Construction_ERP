// Leave requests, company profile, departments and bank accounts, and signing out everywhere, against the real app.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('HR leave requests and company records (real PostgreSQL, real app)', () => {
  let server; let base; let db;
  const tag = String(Date.now()).slice(-8);
  const users = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` }, body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
  const refused = (answer) => [answer.status, answer.body.error_code];
  const makeUser = async (key, role, projectId = null) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING *", [`co-${key}`, `co-${key}-${tag}@test.io`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, projectId, role]);
    users[key] = { id: row.id, email: row.email, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const employee = async (name, email = null) => (await one('INSERT INTO employees (code, name, name_ar, name_en, email) VALUES ($1, $2, $2, $2, $3) RETURNING id', [`CO-${name}-${tag}`, name, email])).id;
  const leave = (employeeId, extra = {}) => ({ employee_id: employeeId, leave_type: 'annual', start_date: '2031-03-01', end_date: '2031-03-04', ...extra });

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    server = app.listen(0);
    await new Promise((resolve) => { server.once('listening', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const project = await one("INSERT INTO projects (code, name) VALUES ($1, 'co project') RETURNING id", [`CO-${tag}`]);
    await makeUser('owner', 'owner'); await makeUser('hr', 'hr_manager'); await makeUser('coo', 'coo');
    await makeUser('finance', 'finance_manager'); await makeUser('payables', 'accountant_ap'); await makeUser('pm', 'project_manager');
    await makeUser('projectHr', 'hr_manager', project.id);
  });
  afterAll(async () => {
    await new Promise((resolve) => { server.close(resolve); });
    await db.query('DELETE FROM company_profiles');
  });

  test('leave: created, listed with names, decided once', async () => {
    const id = await employee('Sara');
    const created = await call('POST', '/hr/leaves', users.hr, leave(id, { leave_type: 'sick', reason: 'private matter' }));
    expect(created.status).toBe(201);
    const { rows: audit } = await db.query("SELECT * FROM audit_events WHERE entity = 'leave_request' AND entity_id = $1", [created.body.data.id]);
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain('private matter');

    const list = await call('GET', `/hr/leaves?employee_id=${id}&status=pending`, users.hr);
    expect(list.body.data).toEqual([expect.objectContaining({ name_en: 'Sara', employee_code: `CO-Sara-${tag}`, reason: 'private matter' })]);
    expect((await call('GET', '/hr/leaves', users.pm)).status).toBe(403);
    expect((await call('GET', '/hr/leaves?status=gone', users.hr)).status).toBe(400);

    const path = `/hr/leaves/${created.body.data.id}`;
    expect((await call('PUT', path, users.finance, { status: 'approved' })).status).toBe(403); // hr:view only
    const both = await Promise.all([call('PUT', path, users.hr, { status: 'approved' }), call('PUT', path, users.owner, { status: 'rejected' })]);
    expect(both.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(refused(await call('PUT', path, users.hr, { status: 'rejected' }))).toEqual([409, 'leave_already_decided']);
    expect(refused(await call('PUT', '/hr/leaves/999999999', users.hr, { status: 'approved' }))).toEqual([404, 'leave_request_not_found']);
    expect((await one("SELECT count(*)::int n FROM audit_events WHERE entity = 'leave_request' AND entity_id = $1", [created.body.data.id])).n).toBe(2);
  });

  test('leave: wrong dates, type and employee are refused; nobody decides their own', async () => {
    const id = await employee('Hoda', users.hr.email.toUpperCase());
    expect(refused(await call('POST', '/hr/leaves', users.hr, leave(id, { end_date: '2031-02-27' })))).toEqual([400, 'leave_dates_inverted']);
    expect(refused(await call('POST', '/hr/leaves', users.hr, leave(id, { leave_type: 'party' })))).toEqual([400, 'validation_error']);
    expect(refused(await call('POST', '/hr/leaves', users.hr, leave(999999999)))).toEqual([404, 'employee_not_found']);
    const own = (await call('POST', '/hr/leaves', users.hr, leave(id))).body.data;
    expect(refused(await call('PUT', `/hr/leaves/${own.id}`, users.hr, { status: 'approved' }))).toEqual([403, 'leave_own_request']);
    expect((await one('SELECT status FROM leave_requests WHERE id = $1', [own.id])).status).toBe('pending');
    expect((await call('PUT', `/hr/leaves/${own.id}`, users.owner, { status: 'approved' })).status).toBe(200);
  });

  test('leave: an HR seat on one project does not reach other employees', async () => {
    const id = await employee('Other');
    const row = (await call('POST', '/hr/leaves', users.hr, leave(id))).body.data;
    expect(refused(await call('POST', '/hr/leaves', users.projectHr, leave(id)))).toEqual([404, 'employee_not_found']);
    expect(refused(await call('PUT', `/hr/leaves/${row.id}`, users.projectHr, { status: 'approved' }))).toEqual([404, 'leave_request_not_found']);
  });

  test('company profile keeps what the form does not send, and accepts one language', async () => {
    await call('POST', '/organizations/company', users.owner, { legal_name_ar: 'شركة', legal_name_en: 'Co', fee_schedule: { tender: 5 }, phone: '100' });
    const saved = await call('POST', '/organizations/company', users.owner, { legal_name_ar: '', legal_name_en: 'Only English', phone: '' });
    expect(saved.status).toBe(201);
    expect(saved.body.data).toMatchObject({ legal_name_ar: 'Only English', fee_schedule: { tender: 5 }, phone: '' });
    expect((await call('POST', '/organizations/company', users.hr, { legal_name_en: 'x' })).status).toBe(403);
  });

  test('departments: one language is enough, no loops, a missing head is a typed error', async () => {
    const a = (await call('POST', '/organizations/departments', users.hr, { code: `A-${tag}`, name_en: 'Site' })).body.data;
    expect(a.name_ar).toBe('Site');
    const b = (await call('POST', '/organizations/departments', users.hr, { code: `B-${tag}`, name_en: 'Stores', parent_department_id: a.id })).body.data;
    const put = (id, body) => call('PUT', `/organizations/departments/${id}`, users.hr, body);
    expect(refused(await put(a.id, { parent_department_id: b.id }))).toEqual([400, 'department_parent_cycle']);
    expect(refused(await put(a.id, { parent_department_id: a.id }))).toEqual([400, 'department_parent_self']);
    expect(refused(await put(a.id, { parent_department_id: 999999999 }))).toEqual([404, 'department_not_found']);
    expect(refused(await put(a.id, { head_user_id: 999999999 }))).toEqual([400, 'department_ref_missing']);
    expect((await put(b.id, { parent_department_id: null, is_active: false })).body.data).toMatchObject({ parent_department_id: null, is_active: false });
  });

  test('CEO and COO decide leave but change nothing else in HR', async () => {
    const id = await employee('coodecides');
    const row = (await call('POST', '/hr/leaves', users.hr, leave(id))).body.data;
    expect((await call('PUT', `/hr/leaves/${row.id}`, users.finance, { status: 'approved' })).status).toBe(403);
    expect((await call('PUT', `/hr/leaves/${row.id}`, users.coo, { status: 'approved' })).body.data).toMatchObject({ status: 'approved', reviewed_by: users.coo.id });
    expect((await call('PUT', `/hr/employees/${id}`, users.coo, { name_en: 'x' })).status).toBe(403);
  });

  test('bank accounts: full numbers only for editors, masked in the audit trail, one primary', async () => {
    const org = (await call('POST', '/organizations', users.owner, { code: `ORG-${tag}`, org_type: 'supplier', name_en: 'Org' })).body.data.id;
    const account = { organization_id: org, bank_name: 'CIB', iban: 'EG380019000500000000263180002', currency: 'EGP' };
    const first = (await call('POST', '/organizations/bank-accounts', users.coo, account)).body.data;
    expect(refused(await call('POST', '/organizations/bank-accounts', users.coo, account))).toEqual([400, 'bank_account_duplicate']);
    const list = async (user) => (await call('GET', `/organizations/bank-accounts?organization_id=${org}`, user)).body.data;
    expect((await list(users.coo))[0].iban).toBe(account.iban);
    expect((await list(users.finance))[0].iban).toBe(account.iban);
    // They read the list; only the four last characters reach them. HR may edit departments, not bank accounts.
    // The payables accountant pays from them, so reads them in full, and still changes nothing.
    for (const [user, seen] of [[users.payables, account.iban], [users.pm, '•••• 0002'], [users.hr, '•••• 0002']]) {
      expect((await list(user))[0].iban).toBe(seen);
      expect((await call('PUT', `/organizations/bank-accounts/${first.id}`, user, { bank_name: 'X' })).status).toBe(403);
    }
    expect((await call('GET', '/organizations', users.payables)).status).toBe(403);
    expect((await call('PUT', `/organizations/${org}`, users.finance, { name_en: 'x' })).status).toBe(403);
    expect((await call('PUT', `/organizations/bank-accounts/${first.id}`, users.finance, { bank_name: 'CIB Egypt' })).body.data.bank_name).toBe('CIB Egypt');

    const put = (body) => call('PUT', `/organizations/bank-accounts/${first.id}`, users.coo, body);
    expect(refused(await put({ iban: '' }))).toEqual([400, 'bank_account_ident_required']);
    expect((await put({ iban: '', account_no: '1000777712' })).body.data).toMatchObject({ iban: null, account_no: '1000777712' });
    const { rows: audit } = await db.query("SELECT before, after FROM audit_events WHERE entity = 'org_bank_account' AND entity_id = $1 ORDER BY id", [first.id]);
    expect(audit.at(-1)).toMatchObject({ before: { iban: '•••• 0002' }, after: { account_no: '•••• 7712' } });
    expect(JSON.stringify(audit)).not.toMatch(/EG3800|10007777/);

    const added = await Promise.all(['1', '2'].map((n) => call('POST', '/organizations/bank-accounts', users.coo, { organization_id: org, bank_name: 'QNB', account_no: `55550${n}`, is_primary: true })));
    expect(added.map((answer) => answer.status)).toEqual([201, 201]);
    expect((await call('POST', `/organizations/bank-accounts/${first.id}/make-primary`, users.coo, { organization_id: org })).status).toBe(200);
    expect((await list(users.coo)).filter((row) => row.is_primary).map((row) => row.id)).toEqual([first.id]);
  });

  test('signing out everywhere ends the session that asked too', async () => {
    await makeUser('leaver', 'site_engineer');
    expect((await call('POST', '/auth/logout-all', users.leaver, {})).status).toBe(200);
    expect((await call('GET', '/auth/me', users.leaver)).status).toBe(401);
  });
});
