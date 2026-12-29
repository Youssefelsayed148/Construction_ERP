// Owner approvals of 2026-12-29 (migration 0100): what each role gained, and that it gained nothing beside it.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('owner approvals 0100', () => {
  let db; let server; let base; let project; let other; const wh = {}; let invoiceId;
  const tag = `H${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  async function person(role, projectId = null) {
    const user = await one("INSERT INTO users (name,email,password,role) VALUES ($1,$2,'unused',$1) RETURNING id,token_version", [role, `${tag}-${role}-${Math.random()}@test.invalid`]);
    await db.query('INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,$2,id FROM roles WHERE key=$3', [user.id, projectId, role]);
    const Authorization = `Bearer ${tokens.signSession({ userId: user.id, tokenVersion: user.token_version })}`;
    return async (method, path, body) => {
      const res = await fetch(`${base}/api${path}`, { method, headers: { Authorization, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    };
  }
  const account = (role) => ({ name: 'New', email: `${tag}-${Math.random()}@example.com`, password: 'A-long-password-9!x', role });

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    project = (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [tag])).id;
    other = (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [`${tag}o`])).id;
    for (const [key, id] of [['a', project], ['b', project], ['far', other]]) wh[key] = (await one("INSERT INTO warehouses (name,name_en,type,project_id) VALUES ($1,$1,'project',$2) RETURNING id", [`${tag}${key}`, id])).id;
    const supplier = (await one("INSERT INTO suppliers (code,name_en,name_ar) VALUES ($1,$1,$1) RETURNING id", [tag])).id;
    const po = (await one("INSERT INTO purchase_orders (order_number,project_id,supplier_id,status) VALUES ($1,$2,$3,'draft') RETURNING id", [tag, project, supplier])).id;
    invoiceId = (await one("INSERT INTO supplier_invoices (invoice_number,supplier_id,purchase_order_id,invoice_date,total_amount) VALUES ($1,$2,$3,CURRENT_DATE,777) RETURNING id", [tag, supplier, po])).id;
    await db.query('INSERT INTO cost_codes (code,name,name_en,name_ar) VALUES ($1,$1,$1,$1)', [tag.slice(-12)]);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 60000);
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test('CEO and COO create accounts; only the CEO an owner-level one; HR still cannot', async () => {
    const ceo = await person('owner_ceo'); const coo = await person('coo');
    expect((await ceo('POST', '/auth/register', account('accountant_ap'))).status).toBe(201);
    expect((await coo('POST', '/auth/register', account('site_engineer'))).status).toBe(201);
    const refused = await coo('POST', '/auth/register', account('owner'));
    expect([refused.status, refused.body.error_code]).toEqual([403, 'user_owner_level_required']);
    expect((await (await person('hr_manager'))('POST', '/auth/register', account('viewer'))).status).toBe(403);
  });

  test('a project manager manages warehouses of their project only, and still posts no movements', async () => {
    const pm = await person('project_manager', project);
    expect((await pm('POST', '/warehouses', { name: `${tag}n`, name_en: `${tag}n`, warehouse_type: 'project', project_id: project })).status).toBe(201);
    expect((await pm('POST', '/warehouses', { name: `${tag}c`, name_en: `${tag}c`, warehouse_type: 'central' })).status).toBe(403);
    expect((await pm('PUT', `/warehouses/${wh.far}`, { name_en: 'x' })).status).toBe(403);
    const transfer = (to) => pm('POST', '/warehouses/transfers', { from_warehouse_id: wh.a, to_warehouse_id: to, items: [{ item_id: 2147483000, quantity: 1 }] });
    expect((await transfer(wh.far)).status).toBe(403);
    expect((await transfer(wh.b)).status).not.toBe(403);
    expect((await pm('POST', `/warehouses/${wh.a}/movements`, {})).status).toBe(403);
    expect((await pm('POST', '/warehouses/reservations', {})).status).toBe(403);
    expect((await (await person('storekeeper', project))('POST', '/warehouses', { name: `${tag}s`, name_en: `${tag}s`, warehouse_type: 'project', project_id: project })).status).toBe(201);
    expect((await (await person('site_engineer', project))('POST', '/warehouses', {})).status).toBe(403);
  });

  test.each(['site_manager', 'site_engineer'])('%s adds locations but cannot change or delete them', async (role) => {
    const call = await person(role, project);
    const made = await call('POST', '/locations', { project_id: project, location_type_code: 'zone', code: `${role}-1`, name: 'Zone' });
    expect(made.status).toBe(201);
    expect((await call('PUT', `/locations/${made.body.data.id}`, { name: 'x' })).status).toBe(403);
    expect((await call('DELETE', `/locations/${made.body.data.id}`)).status).toBe(403);
    expect((await call('POST', '/locations', { project_id: other, location_type_code: 'zone', code: 'z', name: 'Zone' })).status).toBe(403);
  });

  test('managers reach withdraw and close; the quantity surveyor does not', async () => {
    const g = (await one("INSERT INTO guarantees (guarantee_number,project_id,guarantee_type,amount,expires_on) VALUES ($1,$2,'performance',10,CURRENT_DATE + 90) RETURNING id", [tag, project])).id;
    const body = { status: 'released', reason: 'returned to bank' };
    expect((await (await person('quantity_surveyor', project))('POST', `/commercial/guarantees/${g}/close`, body)).status).toBe(403);
    expect((await (await person('contracts_manager', other))('POST', `/commercial/guarantees/${g}/close`, body)).status).toBe(403);
    expect((await (await person('project_manager', project))('POST', `/commercial/guarantees/${g}/close`, body)).status).toBe(200);
  });

  test.each(['accountant_ap', 'accountant_ar'])('%s voids and cancels, but not retention releases or approvals', async (role) => {
    const call = await person(role);
    const credit = (await one("INSERT INTO credit_notes (credit_note_number,party_type,project_id,supplier_invoice_id,amount,reason,status) VALUES ($1,'supplier',$2,$3,5,'test','draft') RETURNING id", [`${tag}${role}`, project, invoiceId])).id;
    const batch = (await one("INSERT INTO payment_batches (batch_number,status) VALUES ($1,'draft') RETURNING id", [`${tag}${role}`])).id;
    expect((await call('POST', `/finance-ledger/credit-notes/${credit}/void`, { reason: 'mistake' })).status).toBe(200);
    expect((await call('POST', `/finance-ledger/payment-batches/${batch}/cancel`, { reason: 'mistake' })).status).toBe(200);
    for (const path of ['/finance-ledger/retention/releases/2147483000/void', '/finance-ledger/payment-batches/2147483000/approve']) expect((await call('POST', path, { reason: 'mistake' })).status).toBe(403);
  });

  test('names-only lists carry no money and open nothing else', async () => {
    const ar = await person('accountant_ar'); const contracts = await person('contracts_manager', project);
    const invoices = await ar('GET', `/finance-ledger/supplier-invoice-choices?project_id=${project}`);
    expect(invoices.body.data.map((row) => row.id)).toEqual([invoiceId]);
    expect(Object.keys(invoices.body.data[0]).sort()).toEqual(['id', 'invoice_number', 'status', 'supplier_name_ar', 'supplier_name_en']);
    expect((await ar('GET', `/procurement/invoices?project_id=${project}`)).status).toBe(403);
    const codes = await contracts('GET', '/commercial/cost-code-choices');
    expect(codes.status).toBe(200);
    expect(Object.keys(codes.body.data[0]).sort()).toEqual(['code', 'id', 'name', 'name_ar', 'name_en']);
    expect((await contracts('GET', '/costing/codes')).status).toBe(403);
    expect((await (await person('site_engineer', project))('GET', '/commercial/cost-code-choices')).status).toBe(403);
  });
});
