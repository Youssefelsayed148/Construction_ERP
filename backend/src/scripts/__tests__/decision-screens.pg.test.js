// Real PostgreSQL, real app. The approved chains as people walk them: HR prepares payroll, finance then the CEO approve it;
// a supplier invoice goes QS -> accounts payable -> finance; each approver gets the decision in My Actions.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('decisions from the screens (real PostgreSQL, real app)', () => {
  const tag = `ds${Date.now()}`;
  let server; let base; let db; let project; const u = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const makeUser = async (role) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $1) RETURNING id, token_version", [role, `${role}-${tag}@example.test`]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = $2', [row.id, role]);
    u[role] = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const waiting = async (role, path) => {
    const { body } = await call('GET', '/api/actions/my', u[role]);
    return Object.values(body.buckets).flat().find((item) => item.decision && item.decision.path === path);
  };
  const code = (r) => [r.status, r.body.error_code];

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    for (const role of ['owner', 'hr_manager', 'finance_manager', 'owner_ceo', 'coo', 'quantity_surveyor', 'accountant_ap', 'procurement_manager', 'procurement_officer']) await makeUser(role);
    project = (await one("INSERT INTO projects (code, name, name_ar, name_en, status) VALUES ($1, $1, $1, $1, 'active') RETURNING id", [tag])).id;
    await db.query("INSERT INTO employees (name, salary, status) VALUES ($1, 1000, 'active')", [tag]);
  });
  afterAll(async () => { await db.query("UPDATE employees SET status = 'inactive' WHERE name = $1", [tag]); await new Promise((r) => server.close(r)); await db.pool.end(); });

  test('payroll: HR prepares and sends, finance then the CEO approve, finance pays', async () => {
    const created = await call('POST', '/api/payroll', u.hr_manager, { month: 3, year: 2398 });
    expect(created.status).toBe(201);
    const { id } = created.body.data;
    expect(code(await call('PUT', `/api/payroll/${id}`, u.hr_manager, { status: 'approved', comment: 'myself' }))).toEqual([403, 'approval_chain_required']);
    const sent = await call('POST', '/api/approvals/request', u.hr_manager, { module_name: 'payroll', request_type: 'payroll', request_id: id });
    expect(sent.status).toBe(200);
    const path = `/approvals/${sent.body.request.id}`;
    expect(code(await call('PUT', `/api/payroll/${id}`, u.owner, { status: 'approved', comment: 'quicker' }))).toEqual([409, 'approval_in_progress']);
    expect(await waiting('hr_manager', path)).toBeUndefined();
    const task = await waiting('finance_manager', path);
    expect(task).toBeTruthy();
    expect(code(await call('POST', `/api/actions/${task.id}/complete`, u.finance_manager))).toEqual([409, 'action_needs_decision']);
    expect((await call('PUT', `/api${path}/approve`, u.finance_manager, {})).status).toBe(200);
    expect((await one('SELECT status FROM payroll_periods WHERE id = $1', [id])).status).toBe('draft');
    expect((await waiting('owner_ceo', path)).title).toMatch(/— Payroll #\d+$/);
    expect(await waiting('coo', path)).toBeTruthy(); // the final step reads "CEO or COO"
    expect((await call('PUT', `/api${path}/approve`, u.owner_ceo, {})).status).toBe(200);
    expect((await one('SELECT status FROM payroll_periods WHERE id = $1', [id])).status).toBe('approved');
    expect(code(await call('PUT', `/api/payroll/${id}`, u.hr_manager, { status: 'paid' }))).toEqual([403, 'payroll_finance_only']);
    expect((await call('PUT', `/api/payroll/${id}`, u.finance_manager, { status: 'paid' })).status).toBe(200);
    expect(code(await call('POST', '/api/approvals/request', u.hr_manager, { module_name: 'payroll', request_type: 'payroll', request_id: id }))).toEqual([409, 'approval_record_not_open']);
  });

  test('supplier invoice: QS, accounts payable, finance; the direct route is refused to everyone but the owner', async () => {
    const supplier = (await one('INSERT INTO suppliers (code, name_ar, name_en) VALUES ($1, $1, $1) RETURNING id', [tag])).id;
    const po = (await one("INSERT INTO purchase_orders (order_number, supplier_id, project_id, total_amount, status) VALUES ($1, $2, $3, 500, 'issued') RETURNING id", [tag, supplier, project])).id;
    const invoice = (await one("INSERT INTO supplier_invoices (supplier_id, purchase_order_id, invoice_number, invoice_date, total_amount, status) VALUES ($1, $2, $3, CURRENT_DATE, 500, 'received') RETURNING id", [supplier, po, tag])).id;
    const url = `/procurement/invoices/${invoice}`;
    expect(code(await call('POST', `/api${url}/approve`, u.procurement_manager, { override_reason: 'in a hurry' }))).toEqual([403, 'approval_chain_required']);
    expect(code(await call('POST', `/api${url}/approve`, u.owner_ceo, {}))).toEqual([400, 'approval_override_reason_required']);
    expect((await call('POST', `/api${url}/workflow/start`, u.procurement_officer)).status).toBe(200);
    expect(code(await call('POST', `/api${url}/approve`, u.owner_ceo, { comment: 'owner decision' }))).toEqual([409, 'approval_in_progress']);
    const decide = `${url}/workflow/decide`;
    for (const role of ['quantity_surveyor', 'accountant_ap', 'finance_manager']) {
      expect(await waiting(role, decide)).toBeTruthy();
      const r = await call('POST', `/api${decide}`, u[role], { decision: 'approve', ...(role === 'finance_manager' ? { override_reason: 'no lines on this order' } : {}) });
      expect([role, r.status, r.body.error_code]).toEqual([role, 200, undefined]);
      expect(await waiting(role, decide)).toBeUndefined();
    }
    expect((await one('SELECT status FROM supplier_invoices WHERE id = $1', [invoice])).status).toBe('approved');
    const list = await call('GET', `/api/procurement/invoices?project_id=${project}`, u.accountant_ap);
    expect(list.body.data[0]).toMatchObject({ id: invoice, status: 'approved' });
    expect(list.body.data[0].review_status).toBe('active');
    const paid = await call('POST', '/api/payments', u.owner, { direction: 'ap', project_id: project, supplier_id: supplier, amount: 500, payment_date: '2026-12-01' });
    expect((await call('POST', `/api/finance-ledger/payments/${paid.body.data.id}/allocate`, u.owner, { allocations: [{ target_type: 'supplier_invoice', supplier_invoice_id: invoice, amount: 500 }] })).status).toBe(201);
    expect(await one("SELECT w.status, (SELECT count(*)::int FROM action_items a WHERE a.workflow_instance_id = w.id AND a.status = 'open') AS open FROM workflow_instances w WHERE entity_type = 'supplier_invoice' AND entity_id = $1", [invoice])).toEqual({ status: 'approved', open: 0 });
  });

  test('an expense is approved through its steps, not by editing its status', async () => {
    const made = await call('POST', '/api/expenses', u.accountant_ap, { category: 'office', description: tag, amount: 50 });
    expect(made.status).toBe(201);
    const { id } = made.body.data;
    expect(code(await call('PUT', `/api/expenses/${id}`, u.accountant_ap, { status: 'approved' }))).toEqual([403, 'approval_chain_required']);
    expect((await call('PUT', `/api/expenses/${id}`, u.accountant_ap, { notes: 'receipt attached' })).status).toBe(200);
    const sent = await call('POST', '/api/approvals/request', u.accountant_ap, { module_name: 'expenses', request_type: 'expense', request_id: id });
    expect(await waiting('finance_manager', `/approvals/${sent.body.request.id}`)).toBeTruthy();
  });
});
