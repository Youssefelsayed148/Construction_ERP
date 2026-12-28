// Real PostgreSQL + real app. An invoice's status, its allocations and the ledger tell the same story: the status moves
// only along the lifecycle, paid follows real payments (both ways), and an invoice with live money cannot be voided.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('invoice, allocation and ledger integrity (real PostgreSQL, real app)', () => {
  let server; let base; let db; let owner; let client; let project; let otherProject; let supplier;
  const tag = String(Date.now()).slice(-8);
  const TODAY = new Date().toISOString().slice(0, 10);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const invoice = async (amount = 1000, projectId = project) => {
    const r = await call('POST', '/api/invoices', { project_id: projectId, client_id: client, amount, issue_date: TODAY, due_date: '2099-01-01' });
    expect(r.status).toBe(201);
    return r.body.data.id;
  };
  // A receipt that names no invoice: it reaches invoices only through allocations.
  const receipt = async (amount, projectId = project) => {
    const r = await call('POST', '/api/payments', { project_id: projectId, client_id: client, amount, payment_date: TODAY });
    expect(r.status).toBe(201);
    return r.body.data.id;
  };
  const allocate = (paymentId, invoiceId, amount) => call('POST', `/api/finance-ledger/payments/${paymentId}/allocate`, { allocations: [{ target_type: 'client_invoice', invoice_id: invoiceId, amount }] });
  const put = (id, status) => call('PUT', `/api/invoices/${id}`, { status });
  const transition = (id, status) => call('POST', `/api/finance-ledger/invoices/${id}/transition`, { status });
  const statusOf = async (id) => (await one('SELECT status FROM invoices WHERE id = $1', [id])).status;
  const code = (r) => [r.status, r.body.error_code];

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    client = (await one('INSERT INTO clients (code, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`il-${tag}`])).id;
    supplier = (await one('INSERT INTO suppliers (code, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`ils-${tag}`])).id;
    const makeProject = async (n) => (await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $1, 'active') RETURNING id", [`IL${tag}${n}`])).id;
    project = await makeProject(1); otherProject = await makeProject(2);
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ('il-owner', $1, 'x', 'owner') RETURNING id, token_version", [`il-${tag}@test.io`]);
    await db.query("INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = 'owner'", [row.id]);
    owner = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  });
  afterAll(async () => { await new Promise((resolve) => server.close(resolve)); await db.pool.end(); });

  test('paid and partially_paid come only from payments, on the edit route and on the lifecycle route', async () => {
    const id = await invoice(1000);
    for (const move of [put, transition]) {
      for (const status of ['paid', 'partially_paid']) expect(code(await move(id, status))).toEqual([409, 'invoice_status_from_payments']);
    }
    expect(await statusOf(id)).toBe('sent');
    const p = await receipt(1000);
    expect((await allocate(p, id, 400)).status).toBe(201);
    expect(await statusOf(id)).toBe('partially_paid');
    expect(code(await transition(id, 'paid'))).toEqual([409, 'invoice_status_from_payments']);
    expect((await allocate(p, id, 600)).status).toBe(201);
    expect(await statusOf(id)).toBe('paid');
  });

  test('an issued invoice cannot go back to draft and a void one never comes back', async () => {
    const id = await invoice(100);
    expect(code(await put(id, 'draft'))).toEqual([409, 'invalid_state']);
    expect((await put(id, 'void')).status).toBe(200);
    for (const status of ['sent', 'paid', 'overdue']) expect(code(await put(id, status))).toEqual([409, 'invalid_state']);
    for (const status of ['issued', 'cancelled', 'credited']) expect(code(await transition(id, status))).toEqual([409, 'invalid_state']);
    expect(await statusOf(id)).toBe('void');
  });

  test('a status change through the edit route leaves a lifecycle audit event; a plain edit does not touch the status', async () => {
    const id = await invoice(100);
    expect((await put(id, 'overdue')).status).toBe(200);
    expect((await one("SELECT count(*)::int n FROM audit_events WHERE entity_type = 'invoice' AND entity_id = $1 AND event_type = 'status_change'", [id])).n).toBe(1);
    expect((await call('PUT', `/api/invoices/${id}`, { description: 'corrected' })).body.data).toMatchObject({ description: 'corrected', status: 'overdue' });
    // Sending the current status along with an edit is not a transition.
    expect((await call('PUT', `/api/invoices/${id}`, { description: 'again', status: 'overdue' })).status).toBe(200);
  });

  test('voiding a payment takes paid away from every invoice it settled', async () => {
    const full = await invoice(300); const part = await invoice(500);
    const first = await receipt(500); const second = await receipt(300);
    expect((await allocate(first, full, 300)).status).toBe(201);
    expect((await allocate(first, part, 200)).status).toBe(201);
    expect((await allocate(second, part, 300)).status).toBe(201);
    expect([await statusOf(full), await statusOf(part)]).toEqual(['paid', 'paid']);
    expect((await call('DELETE', `/api/payments/${first}`, { reason: 'bounced' })).status).toBe(200);
    expect([await statusOf(full), await statusOf(part)]).toEqual(['issued', 'partially_paid']);
  });

  test('an invoice with live allocations is not voided or cancelled by any route; after the payment is voided it is', async () => {
    const id = await invoice(250);
    const p = await receipt(250);
    expect((await allocate(p, id, 100)).status).toBe(201);
    for (const attempt of [call('DELETE', `/api/invoices/${id}`, { reason: 'mistake' }), put(id, 'void'), transition(id, 'void'), transition(id, 'cancelled')]) {
      const r = await attempt;
      expect([...code(r), r.body.error_params.payment_count]).toEqual([400, 'invoice_has_live_payments', 1]);
    }
    expect(await statusOf(id)).toBe('partially_paid');
    expect((await one("SELECT count(*)::int n FROM journal_entries WHERE reference_type = 'client_invoice_void' AND reference_id = $1", [id])).n).toBe(0);
    expect((await call('DELETE', `/api/payments/${p}`, { reason: 'mistake' })).status).toBe(200);
    expect((await call('DELETE', `/api/invoices/${id}`, { reason: 'mistake' })).status).toBe(200);
  });

  test('an allocation needs an open balance on an issued invoice of the same project, paid by a client', async () => {
    const p = await receipt(5000);
    const open = await invoice(100);
    expect(code(await allocate(p, open, 100.01))).toEqual([400, 'amount_exceeds_limit']);

    const voided = await invoice(100);
    expect((await call('DELETE', `/api/invoices/${voided}`, { reason: 'x' })).status).toBe(200);
    expect(code(await allocate(p, voided, 50))).toEqual([409, 'invalid_state']);

    const draft = await call('POST', '/api/finance-ledger/valuations', { project_id: project, client_id: client, gross_current_work: 100 });
    expect(draft.status).toBe(201);
    expect(code(await allocate(p, draft.body.data.id, 50))).toEqual([409, 'invoice_not_issued']);
    expect(await statusOf(draft.body.data.id)).toBe('draft');

    expect(code(await allocate(p, await invoice(100, otherProject), 50))).toEqual([400, 'invalid_input']);
    const outgoing = await call('POST', '/api/payments', { project_id: project, direction: 'ap', supplier_id: supplier, amount: 50, payment_date: TODAY });
    expect(outgoing.status).toBe(201);
    expect(code(await allocate(outgoing.body.data.id, open, 50))).toEqual([400, 'invalid_input']);
    expect(await statusOf(open)).toBe('sent');
  });

  test('ten concurrent allocations never exceed the balance, and racing a void leaves one outcome', async () => {
    const id = await invoice(100);
    const p = await receipt(1000);
    const rs = await Promise.all(Array.from({ length: 10 }, () => allocate(p, id, 30)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(3);

    const raced = await invoice(100);
    const [a, v] = await Promise.all([allocate(p, raced, 50), call('DELETE', `/api/invoices/${raced}`, { reason: 'race' })]);
    expect([a.status === 201, v.status === 200].filter(Boolean)).toHaveLength(1);
  });
});
