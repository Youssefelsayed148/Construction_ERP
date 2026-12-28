// Real PostgreSQL + real app. The three-way match and the workflow rejection hold money back: an invoice with an open match
// exception is approved only by an override role with a written, audited reason, and a rejected one is neither approved nor paid.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');
const svc = require('../../services/procurementService');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('supplier invoice match and rejection (real PostgreSQL, real app)', () => {
  let server; let base; let db; let owner; let coo; let buyer; let project; let supplier; let material; let warehouse;
  const tag = String(Date.now()).slice(-8);
  const TODAY = new Date().toISOString().slice(0, 10);
  let seq = 0;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const tx = (fn) => db.transaction((client) => fn(client.query.bind(client)));
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const makeUser = async (role, grant = role) => {
    seq += 1;
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [`sim-${seq}`, `sim-${seq}-${tag}@test.io`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = $2', [row.id, grant]);
    return { id: row.id, role, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const order = () => tx(async (q) => {
    const po = await svc.createPurchaseOrder(q, { supplier_id: supplier, project_id: project, taxes: 0, freight: 0, approved_charges: 0, lines: [{ material_id: material, quantity: 10, unit: 'bag', unit_rate: 100 }], created_by: owner.id });
    await q("UPDATE purchase_orders SET status = 'issued' WHERE id = $1", [po.id]);
    return po;
  });
  const receive = async (po, quantity) => {
    const delivery = await tx((q) => svc.createDelivery(q, { purchase_order_id: po.id, warehouse_id: warehouse, lines: [{ purchase_order_line_id: po.lines[0].id, material_id: material, quantity }], received_by: owner.id }));
    const mir = await tx((q) => svc.createMir(q, { delivery_id: delivery.id, created_by: owner.id }));
    await tx((q) => svc.decideMir(q, mir.id, { id: owner.id }, 'accept'));
    await tx((q) => svc.createGrn(q, { mir_id: mir.id, created_by: owner.id, received_by: owner.id }));
  };
  const bill = async (po, quantity = 10, price = 100) => {
    seq += 1;
    const r = await call('POST', '/api/procurement/invoices', owner, {
      supplier_id: supplier, purchase_order_id: po.id, invoice_number: `SIM-${tag}-${seq}`, total_amount: quantity * price,
      lines: [{ purchase_order_line_id: po.lines[0].id, material_id: material, quantity, unit_price: price }],
    });
    expect(r.status).toBe(201);
    return r.body.data.invoice.id;
  };
  const matched = async () => { const po = await order(); await receive(po, 10); return bill(po); };
  const approve = (id, user, body) => call('POST', `/api/procurement/invoices/${id}/approve`, user, body);
  const flow = (id, verb, body) => call('POST', `/api/procurement/invoices/${id}/workflow/${verb}`, owner, body);
  const pay = async (id, amount) => {
    const p = await call('POST', '/api/payments', owner, { direction: 'ap', project_id: project, supplier_id: supplier, amount, payment_date: TODAY });
    expect(p.status).toBe(201);
    const r = await call('POST', `/api/finance-ledger/payments/${p.body.data.id}/allocate`, owner, { allocations: [{ target_type: 'supplier_invoice', supplier_invoice_id: id, amount }] });
    return { ...r, paymentId: p.body.data.id };
  };
  const statusOf = async (id) => (await one('SELECT status FROM supplier_invoices WHERE id = $1', [id])).status;
  const code = (r) => [r.status, r.body.error_code];

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = (await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $1, 'active') RETURNING id", [`SIM${tag}`])).id;
    supplier = (await one('INSERT INTO suppliers (code, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`sim-${tag}`])).id;
    material = (await one("INSERT INTO item_master (code, name_en, name_ar, unit, category) VALUES ($1, $1, $1, 'bag', 'test') RETURNING id", [`SIM-${tag}`])).id;
    warehouse = (await one('INSERT INTO warehouses (name, project_id) VALUES ($1, $2) RETURNING id', [`SIM ${tag}`, project])).id;
    owner = await makeUser('owner'); buyer = await makeUser('procurement_manager'); coo = await makeUser('staff', 'coo');
  });
  afterAll(async () => { await new Promise((resolve) => server.close(resolve)); await db.pool.end(); });

  test('a matched invoice is approved as before', async () => {
    const id = await matched();
    expect((await approve(id, buyer)).status).toBe(200);
    expect(await statusOf(id)).toBe('approved');
  });

  test('an open exception blocks the approval; only an override role with a written reason passes, and it is audited', async () => {
    const po = await order(); await receive(po, 5);
    const id = await bill(po, 10); // billed 10, accepted 5
    const plain = await approve(id, buyer);
    expect(code(plain)).toEqual([409, 'supplier_invoice_match_exception']);
    expect(plain.body.error_params.exceptions).toContain('quantity_variance');
    expect(code(await approve(id, owner))).toEqual([409, 'supplier_invoice_match_exception']); // the owner writes a reason too
    expect(code(await approve(id, owner, { override_reason: '  ' }))).toEqual([409, 'supplier_invoice_match_exception']);
    expect(code(await approve(id, buyer, { override_reason: 'supplier insists' }))).toEqual([403, 'supplier_invoice_override_forbidden']);
    expect(await statusOf(id)).toBe('received');
    expect((await one("SELECT count(*)::int n FROM audit_events WHERE entity = 'supplier_invoice' AND entity_id = $1 AND action = 'match_override'", [id])).n).toBe(0);

    expect((await approve(id, coo, { override_reason: 'balance arrives Sunday' })).status).toBe(200); // the role comes from the grant, not users.role
    expect(await statusOf(id)).toBe('approved');
    const audit = await one("SELECT user_id, project_id, \"after\" FROM audit_events WHERE entity = 'supplier_invoice' AND entity_id = $1 AND action = 'match_override'", [id]);
    expect(audit).toMatchObject({ user_id: coo.id, project_id: project, after: { reason: 'balance arrives Sunday' } });
    expect((await one("SELECT description FROM activity_log WHERE entity_type = 'supplier_invoice' AND entity_id = $1 AND action = 'approve'", [id])).description).toMatch(/quantity_variance.*balance arrives Sunday/);
  });

  test('an exception goes away when the goods arrive or when finance clears it in the AP review', async () => {
    const po = await order();
    const early = await bill(po);
    expect(code(await approve(early, buyer))).toEqual([409, 'supplier_invoice_match_exception']);
    await receive(po, 10);
    expect((await approve(early, buyer)).status).toBe(200);
    expect((await one('SELECT match_status FROM supplier_invoices WHERE id = $1', [early])).match_status).toBe('matched');

    const po2 = await order(); await receive(po2, 10);
    const dear = await bill(po2, 10, 120);
    const item = await one("INSERT INTO ap_review_queue (supplier_invoice_id, exception_type, status) VALUES ($1, 'price_variance', 'open') RETURNING id", [dear]);
    expect(code(await approve(dear, buyer))).toEqual([409, 'supplier_invoice_match_exception']);
    expect((await call('POST', `/api/finance-ledger/ap-review/${item.id}/resolve`, owner)).status).toBe(200);
    expect((await approve(dear, buyer)).status).toBe(200);
  });

  test('a rejected invoice is not approved or paid until it is resubmitted', async () => {
    const id = await matched();
    expect((await flow(id, 'start')).status).toBe(200);
    expect(code(await flow(id, 'start'))).toEqual([409, 'workflow_already_started']);
    expect((await flow(id, 'decide', { decision: 'reject', comment: 'not our order' })).status).toBe(200);
    expect(code(await approve(id, owner))).toEqual([409, 'supplier_invoice_rejected']);
    expect(code(await approve(id, owner, { override_reason: 'approve anyway' }))).toEqual([409, 'supplier_invoice_rejected']);
    expect(code(await pay(id, 100))).toEqual([409, 'supplier_invoice_not_payable']);
    expect(await statusOf(id)).toBe('received');

    const again = await flow(id, 'start');
    expect(again.status).toBe(200);
    expect(again.body.data.workflow).toMatchObject({ status: 'active' });
    expect((await approve(id, owner)).status).toBe(200);
  });

  test('an approved invoice rejected later in its workflow is not paid, directly or in a batch', async () => {
    const id = await matched();
    expect((await flow(id, 'start')).status).toBe(200);
    for (let i = 0; i < 3; i += 1) expect((await flow(id, 'decide', { decision: 'approve' })).status).toBe(200);
    expect(await statusOf(id)).toBe('approved');
    expect((await flow(id, 'decide', { decision: 'reject', comment: 'duplicate of a paid bill' })).status).toBe(200);
    expect(code(await pay(id, 100))).toEqual([409, 'supplier_invoice_rejected']);
    expect(code(await call('POST', '/api/finance-ledger/payment-batches', owner, { items: [{ supplier_invoice_id: id }] }))).toEqual([409, 'supplier_invoice_rejected']);
  });

  test('payment waits for the approval, and voiding it leaves the invoice approved and payable again', async () => {
    const id = await matched();
    expect(code(await pay(id, 1000))).toEqual([409, 'supplier_invoice_not_payable']);
    expect((await approve(id, buyer)).status).toBe(200);
    const paid = await pay(id, 1000);
    expect(paid.status).toBe(201);
    expect(await statusOf(id)).toBe('paid');
    expect((await call('DELETE', `/api/payments/${paid.paymentId}`, owner, { reason: 'bounced' })).status).toBe(200);
    expect(await statusOf(id)).toBe('approved');
    expect((await pay(id, 1000)).status).toBe(201);
  });
});
