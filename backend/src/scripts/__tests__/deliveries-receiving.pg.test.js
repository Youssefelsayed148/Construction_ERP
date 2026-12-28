// Real PostgreSQL + real app. The storekeeper's deliveries screen: open purchase orders and recent deliveries of the
// caller's projects without any price, and recording a receipt under procurement:receive.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
process.env.V1_RATE_LIMIT_PER_MIN = '100000';
const tokens = require('../../services/tokens');

const enabled = process.env.TEST_PG === '1';
const describePg = enabled ? describe : describe.skip;

const PRICE_KEY = /price|rate|amount|total|cost|value|tax|freight|charge|discount|net|ceiling|margin|terms/i;
const keysOf = (node) => (Array.isArray(node) ? node.flatMap(keysOf)
  : node && typeof node === 'object' ? Object.entries(node).flatMap(([key, child]) => [key, ...keysOf(child)]) : []);
const priceKeys = (body) => keysOf(body).filter((key) => PRICE_KEY.test(key));

describePg('receiving deliveries (real PostgreSQL, real app)', () => {
  let server; let base; let db; let procurement;
  const tag = String(Date.now()).slice(-7);
  const users = {};
  let pA; let pB; let whA; let whB; let whCentral; let supplier; let material;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, who, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${users[who].token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, total: res.headers.get('x-total-count'), body: await res.json().catch(() => null) };
  };
  const makeUser = async (key, role, projectId = null) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [`dr-${key}`, `dr-${key}-${tag}@test.io`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, projectId, role]);
    users[key] = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const makeProject = async (s) => (await one("INSERT INTO projects (name, name_en, code, status, budget) VALUES ($1, $1, $1, 'active', 100000) RETURNING id", [`DR${tag}${s}`])).id;
  const makeWarehouse = async (s, projectId) => (await one("INSERT INTO warehouses (name, name_en, type, project_id) VALUES ($1, $1, 'site', $2) RETURNING id", [`dr-wh-${s}-${tag}`, projectId])).id;
  const makePo = async (projectId, status = 'issued') => {
    const po = await db.transaction((client) => procurement.createPurchaseOrder(client.query.bind(client), {
      supplier_id: supplier, project_id: projectId, taxes: 7, freight: 3, approved_charges: 0,
      lines: [{ material_id: material, description: 'cement bags', quantity: 10, unit: 'bag', unit_rate: 123.45 }], created_by: users.owner.id }));
    await db.query('UPDATE purchase_orders SET status = $2 WHERE id = $1', [po.id, status]);
    return { id: po.id, line: (await one('SELECT id FROM purchase_order_lines WHERE purchase_order_id = $1', [po.id])).id };
  };
  const receive = (who, po, quantity, warehouse_id = whA) => call('POST', '/api/procurement/deliveries', who,
    { purchase_order_id: po.id, warehouse_id, lines: [{ purchase_order_line_id: po.line, quantity }] });
  const list = (who, query = '') => call('GET', `/api/procurement/deliveries/receiving${query}`, who);
  const deliveredOf = async (po) => Number((await one('SELECT delivered_quantity FROM purchase_order_lines WHERE id = $1', [po.line])).delivered_quantity);

  beforeAll(async () => {
    const { app } = require('../../../server');
    db = require('../../config/database');
    procurement = require('../../services/procurementService');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    pA = await makeProject('A'); pB = await makeProject('B');
    whA = await makeWarehouse('A', pA); whB = await makeWarehouse('B', pB); whCentral = await makeWarehouse('C', null);
    supplier = (await one('INSERT INTO suppliers (code, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`DR-S-${tag}`])).id;
    material = (await one("INSERT INTO item_master (code, category, unit, name_en, name_ar) VALUES ($1, 'raw_material', 'bag', $1, $1) RETURNING id", [`DR-M-${tag}`])).id;
    await makeUser('owner', 'owner');
    await makeUser('keeper', 'storekeeper');
    await makeUser('keeperA', 'storekeeper', pA);
    for (const role of ['engineer', 'site_supervisor', 'purchasing_mgr', 'procurement_officer', 'accountant_ap', 'finance_manager', 'site_engineer', 'viewer']) await makeUser(role, role);
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('a project storekeeper lists the open orders and records a receipt, without a price anywhere', async () => {
    const po = await makePo(pA); const draft = await makePo(pA, 'draft'); const done = await makePo(pA, 'fully_delivered'); const other = await makePo(pB);
    const before = await list('keeperA', `?project_id=${pA}`);
    expect(before.status).toBe(200);
    expect(priceKeys(before.body)).toEqual([]);
    const ids = before.body.data.purchase_orders.map((row) => row.id);
    expect(ids).toContain(po.id);
    for (const hidden of [draft, done, other]) expect(ids).not.toContain(hidden.id);
    const order = before.body.data.purchase_orders.find((row) => row.id === po.id);
    expect(order.supplier_name_en).toBe(`DR-S-${tag}`);
    expect(order.lines.map((l) => [l.id, l.description, l.unit, Number(l.ordered_quantity), Number(l.delivered_quantity), Number(l.remaining_quantity)]))
      .toEqual([[po.line, 'cement bags', 'bag', 10, 0, 10]]);
    const options = before.body.data.warehouses.map((w) => w.id);
    expect(options).toEqual(expect.arrayContaining([whA, whCentral]));
    expect(options).not.toContain(whB);

    const created = await receive('keeperA', po, 4);
    expect(created.status).toBe(201);
    expect(priceKeys(created.body)).toEqual([]);
    const after = (await list('keeperA', `?project_id=${pA}`)).body.data;
    const line = after.purchase_orders.find((row) => row.id === po.id).lines[0];
    expect([Number(line.delivered_quantity), Number(line.remaining_quantity)]).toEqual([4, 6]);
    expect(after.deliveries.find((row) => row.id === created.body.data.id)).toMatchObject({ order_id: po.id, status: 'received', warehouse_id: whA });
    // Received goods wait for the inspection: nothing is usable yet.
    const stock = await require('../../services/inventoryEngine').getBalances(db.query, whA, material);
    expect([stock.physical, stock.available]).toEqual([4, 0]);
    // The value of the receipt still reaches the ledger of stock movements.
    expect(Number((await one("SELECT unit_cost FROM stock_movements WHERE reference_type = 'delivery' AND reference_id = $1", [created.body.data.id])).unit_cost)).toBe(123.45);
    expect(await one("SELECT id FROM audit_events WHERE entity = 'delivery' AND entity_id = $1 AND user_id = $2", [String(created.body.data.id), users.keeperA.id])).toBeTruthy();
  });

  test('another project is closed for reading and for receiving, and so is its warehouse', async () => {
    const mine = await makePo(pA); const other = await makePo(pB);
    expect((await list('keeperA', `?project_id=${pB}`)).status).toBe(403);
    const all = (await list('keeperA')).body.data;
    expect(new Set(all.purchase_orders.map((row) => row.project_id))).toEqual(new Set([pA]));
    expect(all.warehouses.map((w) => w.id)).not.toContain(whB);
    const refused = await receive('keeperA', other, 1);
    expect([refused.status, refused.body.error_code]).toEqual([404, 'record_not_found']);
    expect((await call('POST', `/api/procurement/deliveries?project_id=${pA}`, 'keeperA',
      { purchase_order_id: other.id, warehouse_id: whA, lines: [{ purchase_order_line_id: other.line, quantity: 1 }] })).status).toBe(404);
    const wrongStore = await receive('keeperA', mine, 1, whB);
    expect([wrongStore.status, wrongStore.body.error_code]).toEqual([403, 'warehouse_out_of_scope']);
    expect([await deliveredOf(mine), await deliveredOf(other)]).toEqual([0, 0]);
    expect((await receive('keeperA', mine, 1, whCentral)).status).toBe(201);
    expect((await receive('keeper', other, 1, whB)).status).toBe(201);
  });

  test('the same rules hold on /api/v1', async () => {
    const other = await makePo(pB); const mine = await makePo(pA);
    const send = (po) => call('POST', '/api/v1/deliveries', 'keeperA', { purchase_order_id: po.id, warehouse_id: whA, lines: [{ purchase_order_line_id: po.line, quantity: 1 }] });
    expect((await send(other)).status).toBe(404);
    const ok = await send(mine);
    expect(ok.status).toBe(201);
    expect(priceKeys(ok.body.data)).toEqual([]);
  });

  test('a delivery cannot exceed the order beyond its tolerance', async () => {
    const po = await makePo(pA);
    const over = await receive('keeperA', po, 1000);
    expect([over.status, over.body.error_code]).toEqual([400, 'amount_exceeds_limit']);
    expect(await deliveredOf(po)).toBe(0);
  });

  test('orders are paged and an invalid project id is refused', async () => {
    await makePo(pA); await makePo(pA);
    const first = await list('keeperA', `?project_id=${pA}&limit=1`); const second = await list('keeperA', `?project_id=${pA}&limit=1&offset=1`);
    expect(first.body.data.purchase_orders).toHaveLength(1);
    expect(Number(first.total)).toBeGreaterThan(1);
    expect(second.body.data.purchase_orders[0].id).not.toBe(first.body.data.purchase_orders[0].id);
    expect((await list('keeperA', '?project_id=abc')).status).toBe(400);
  });

  test('the receive permission opens nothing else of procurement', async () => {
    const po = await makePo(pA);
    for (const path of [`/api/procurement/po/${po.id}`, `/api/procurement/project/${pA}`, '/api/procurement/invoices', `/api/procurement/documents/po/${po.id}`]) {
      expect([path, (await call('GET', path, 'keeperA')).status]).toEqual([path, 403]);
    }
  });

  test('roles that could record deliveries still can; finance and read-only roles cannot', async () => {
    for (const role of ['owner', 'keeper', 'engineer', 'site_supervisor', 'purchasing_mgr', 'procurement_officer']) {
      const po = await makePo(pA);
      expect([role, (await receive(role, po, 1)).status, (await list(role, `?project_id=${pA}`)).status]).toEqual([role, 201, 200]);
    }
    for (const role of ['accountant_ap', 'finance_manager', 'site_engineer', 'viewer']) {
      const po = await makePo(pA);
      expect([role, (await receive(role, po, 1)).status, (await list(role, `?project_id=${pA}`)).status]).toEqual([role, 403, 403]);
    }
    // Whoever holds inventory:create, custom roles included, holds receive too.
    const lost = (await db.query(`SELECT r.key FROM roles r JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.module = 'inventory' AND p.action = 'create' AND NOT EXISTS (SELECT 1 FROM role_permissions x JOIN permissions y ON y.id = x.permission_id
        WHERE x.role_id = r.id AND y.module = 'procurement' AND y.action = 'receive')`)).rows;
    expect(lost).toEqual([]);
  });
});
