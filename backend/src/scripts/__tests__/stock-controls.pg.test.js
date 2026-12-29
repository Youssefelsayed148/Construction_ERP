// Real PostgreSQL + real app. Phase 7 stock controls: no direct movement skips the adjustment permission or takes
// stock below zero / below reservations, returns never exceed the issue, transfers stay inside the caller's
// projects, and roles without cost visibility never receive a stock cost.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
process.env.V1_RATE_LIMIT_PER_MIN = '100000';
const tokens = require('../../services/tokens');

const enabled = process.env.TEST_PG === '1';
const describePg = enabled ? describe : describe.skip;

describePg('stock controls (real PostgreSQL, real app)', () => {
  let server; let base; let db; let engine;
  const tag = String(Date.now()).slice(-7);
  const users = {};
  let seq = 0; let pA; let pB; let whA; let whA2; let whB; let whC;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, who, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${users[who].token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const makeUser = async (key, role, projectId = null) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [`sc-${key}`, `sc-${key}-${tag}@test.io`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, projectId, role]);
    users[key] = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const makeProject = async (s) => (await one("INSERT INTO projects (name, name_en, code, status, budget) VALUES ($1, $1, $1, 'active', 100000) RETURNING id", [`SC${tag}${s}`])).id;
  const makeWarehouse = async (s, projectId) => (await one("INSERT INTO warehouses (name, name_en, type, project_id) VALUES ($1, $1, 'site', $2) RETURNING id", [`sc-wh-${s}-${tag}`, projectId])).id;
  const makeItem = async () => { seq += 1; return (await one("INSERT INTO item_master (code, category, unit, name_en, name_ar) VALUES ($1, 'raw_material', 'piece', $1, $1) RETURNING id", [`SC-${tag}-${seq}`])).id; };
  const stock = (warehouse_id, material_id, quantity) => engine.createMovement(db.query, { warehouse_id, material_id, movement_type: 'opening', quantity, unit_cost: 10 });
  const balances = (w, m) => engine.getBalances(db.query, w, m);
  const move = (who, w, body) => call('POST', `/api/warehouses/${w}/movements`, who, body);
  const result = (r) => [r.status, r.body.error_code];

  beforeAll(async () => {
    const { app } = require('../../../server');
    db = require('../../config/database');
    engine = require('../../services/inventoryEngine');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    pA = await makeProject('A'); pB = await makeProject('B');
    whA = await makeWarehouse('A', pA); whA2 = await makeWarehouse('A2', pA); whB = await makeWarehouse('B', pB); whC = await makeWarehouse('C', null);
    await makeUser('owner', 'owner');
    await makeUser('keeper', 'storekeeper');
    await makeUser('keeperA', 'storekeeper', pA);
    await makeUser('manager', 'construction_manager');
    await makeUser('buyer', 'procurement_manager');
    await makeUser('finance', 'finance_manager');
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  describe('direct movements', () => {
    test('a storekeeper still receives and issues, but corrections need the adjustment permission', async () => {
      const m = await makeItem();
      expect((await move('keeper', whA, { material_id: m, movement_type: 'grn', quantity: 10, mir_accepted: true })).status).toBe(201);
      const issued = await move('keeper', whA, { material_id: m, movement_type: 'issue', quantity: 1 });
      expect(issued.status).toBe(201);
      for (const movement_type of ['adjustment', 'return', 'waste', 'damage', 'supplier_return']) {
        expect([movement_type, ...result(await move('keeper', whA, { material_id: m, movement_type, quantity: 1, notes: 'count' }))])
          .toEqual([movement_type, 403, 'stock_correction_not_authorized']);
      }
      expect(result(await call('POST', `/api/warehouses/movements/${issued.body.data.movement.id}/reverse`, 'keeper', { reason: 'typo' })))
        .toEqual([403, 'stock_correction_not_authorized']);
      expect((await balances(whA, m)).physical).toBe(9);
    });

    test('a permitted correction needs a written reason and records it in the audit trail', async () => {
      const m = await makeItem(); await stock(whC, m, 5);
      expect(result(await move('owner', whC, { material_id: m, movement_type: 'adjustment', quantity: -1, notes: ' ' }))).toEqual([400, 'adjustment_reason_required']);
      const ok = await move('owner', whC, { material_id: m, movement_type: 'adjustment', quantity: -1, notes: 'cycle count' });
      expect(ok.status).toBe(201);
      const id = ok.body.data.movement.id;
      expect((await one("SELECT description FROM activity_log WHERE entity_type = 'stock_movement' AND entity_id = $1", [id])).description).toMatch(/cycle count/);
      expect(result(await call('POST', `/api/warehouses/movements/${id}/reverse`, 'owner', {}))).toEqual([400, 'adjustment_reason_required']);
      expect((await call('POST', `/api/warehouses/movements/${id}/reverse`, 'owner', { reason: 'miscount' })).status).toBe(201);
      expect((await balances(whC, m)).physical).toBe(5);
    });

    test('neither an adjustment, a reversal nor a void takes stock below zero or below the reservations', async () => {
      const m = await makeItem(); const receipt = await stock(whA, m, 10);
      expect((await call('POST', '/api/warehouses/reservations', 'owner', { material_id: m, warehouse_id: whA, project_id: pA, quantity: 6 })).status).toBe(201);
      expect(result(await move('owner', whA, { material_id: m, movement_type: 'adjustment', quantity: -5, notes: 'x' }))).toEqual([400, 'insufficient_stock']);
      expect((await move('owner', whA, { material_id: m, movement_type: 'adjustment', quantity: -4, notes: 'x' })).status).toBe(201);
      expect(result(await call('POST', `/api/warehouses/movements/${receipt.id}/reverse`, 'owner', { reason: 'x' }))).toEqual([400, 'insufficient_stock']);

      const n = await makeItem();
      const doc = await call('POST', '/api/inventory/adjustments', 'keeper', { warehouse_id: whA, reason: 'found', lines: [{ material_id: n, quantity: 3 }] });
      expect((await call('POST', `/api/inventory/adjustments/${doc.body.data.id}/post`, 'manager')).status).toBe(200);
      expect((await move('keeper', whA, { material_id: n, movement_type: 'issue', quantity: 2 })).status).toBe(201);
      const refused = await call('POST', `/api/inventory/adjustments/${doc.body.data.id}/void`, 'manager', { reason: 'recount' });
      expect(result(refused)).toEqual([409, 'insufficient_stock']);
      expect(refused.body.error_params).toEqual({ usable: 1, requested: 3, material_id: n }); // the screen names the item and what is left
      expect((await balances(whA, n)).physical).toBe(1);
    });

    test('concurrent write-offs of the last units: only one passes', async () => {
      const m = await makeItem(); await stock(whA, m, 5);
      const out = await Promise.all(Array.from({ length: 6 }, () => move('owner', whA, { material_id: m, movement_type: 'adjustment', quantity: -5, notes: 'x' })));
      expect(out.filter((r) => r.status === 201)).toHaveLength(1);
      expect((await balances(whA, m)).physical).toBe(0);
    });

    test('the movement of a posted document or of a delivery cannot be undone or released around it', async () => {
      const m = await makeItem(); await stock(whA, m, 10);
      const doc = await call('POST', '/api/inventory/issues', 'keeper', { warehouse_id: whA, project_id: pA, lines: [{ material_id: m, quantity: 4 }] });
      const posted = await call('POST', `/api/inventory/issues/${doc.body.data.id}/post`, 'keeper');
      expect(result(await call('POST', `/api/warehouses/movements/${posted.body.data.lines[0].movement_id}/reverse`, 'owner', { reason: 'x' })))
        .toEqual([409, 'movement_belongs_to_document']);
      const received = await engine.createMovement(db.query, { warehouse_id: whA, material_id: m, movement_type: 'quarantine', quantity: 2, reference_type: 'delivery', reference_id: 1 });
      expect(result(await call('POST', `/api/warehouses/movements/${received.id}/mir`, 'keeper', { result: 'accepted' })))
        .toEqual([409, 'movement_belongs_to_document']);
      expect(await balances(whA, m)).toMatchObject({ physical: 8, quarantined: 2 });
    });
  });

  describe('returns against an issue', () => {
    const issue = async (m, quantity) => {
      const doc = await call('POST', '/api/inventory/issues', 'keeper', { warehouse_id: whA, project_id: pA, lines: [{ material_id: m, quantity }] });
      return (await call('POST', `/api/inventory/issues/${doc.body.data.id}/post`, 'keeper')).body.data;
    };
    const draftReturn = async (m, issueLineId, quantities) => (await call('POST', '/api/inventory/returns', 'keeper', {
      warehouse_id: whA, project_id: pA, lines: quantities.map((quantity) => ({ material_id: m, quantity, issue_line_id: issueLineId })),
    })).body.data.id;
    const post = (id) => call('POST', `/api/inventory/returns/${id}/post`, 'keeper');

    test('two lines of one return cannot each take the full issued quantity', async () => {
      const m = await makeItem(); await stock(whA, m, 10);
      const issued = await issue(m, 10);
      const over = await post(await draftReturn(m, issued.lines[0].id, [6, 6]));
      expect(result(over)).toEqual([409, 'return_exceeds_issue']);
      expect(over.body.error_params).toMatchObject({ requested: 12, returnable: 10 });
      expect((await post(await draftReturn(m, issued.lines[0].id, [6, 4]))).status).toBe(200);
      expect((await balances(whA, m)).physical).toBe(10);
    });

    test('returns posted at the same time never exceed the issue', async () => {
      const m = await makeItem(); await stock(whA, m, 10);
      const issued = await issue(m, 10);
      const drafts = [];
      for (let i = 0; i < 6; i += 1) drafts.push(await draftReturn(m, issued.lines[0].id, [4]));
      const out = await Promise.all(drafts.map(post));
      expect(out.filter((r) => r.status === 200)).toHaveLength(2);
      expect(out.filter((r) => r.body.error_code === 'return_exceeds_issue')).toHaveLength(4);
      expect((await balances(whA, m)).physical).toBe(8);
    });

    test('a return drafted before the issue was voided cannot bring the stock back twice', async () => {
      const m = await makeItem(); await stock(whA, m, 10);
      const issued = await issue(m, 5);
      const id = await draftReturn(m, issued.lines[0].id, [5]);
      expect((await call('POST', `/api/inventory/issues/${issued.id}/void`, 'manager', { reason: 'wrong' })).status).toBe(200);
      expect(result(await post(id))).toEqual([409, 'issue_not_posted']);
      expect((await balances(whA, m)).physical).toBe(10);
    });
  });

  describe('transfers and warehouse scope', () => {
    const body = (from, to, m, quantity) => ({ from_warehouse_id: from, to_warehouse_id: to, items: [{ item_id: m, quantity }] });
    const create = (who, ...args) => call('POST', '/api/warehouses/transfers', who, body(...args));
    const complete = (who, id) => call('PUT', `/api/warehouses/transfers/${id}/complete`, who);

    test('both warehouses must be in the caller\'s projects on create, list and complete', async () => {
      const m = await makeItem(); for (const w of [whA, whB, whC]) await stock(w, m, 20);
      for (const [from, to] of [[whA, whB], [whB, whA], [whC, whA], [whA, whC]]) {
        expect(result(await create('keeperA', from, to, m, 1))).toEqual([403, 'warehouse_out_of_scope']);
        const id = (await create('owner', from, to, m, 1)).body.data.id;
        expect((await complete('keeperA', id)).status).toBe(403);
        expect((await one('SELECT status FROM inventory_transfers WHERE id = $1', [id])).status).toBe('draft');
      }
      expect(result(await create('owner', whA, 999999999, m, 1))).toEqual([404, 'warehouse_not_found']);
      const own = await create('keeperA', whA, whA2, m, 1);
      expect(own.status).toBe(201);
      const listed = (await call('GET', '/api/warehouses/transfers?limit=200', 'keeperA')).body.data;
      expect(listed.map((t) => t.id)).toEqual([own.body.data.id]);
      expect((await call('GET', '/api/warehouses/transfers?limit=200', 'owner')).body.data.length).toBeGreaterThanOrEqual(5);
      expect(listed[0].items).toEqual([expect.objectContaining({ item_id: m, quantity: 1 })]);
      expect((await complete('keeperA', own.body.data.id)).status).toBe(200);
      expect((await balances(whA2, m)).physical).toBe(1);
    });

    test('a transfer needs two different warehouses, and a shortage names the material', async () => {
      const m = await makeItem(); await stock(whA, m, 2);
      expect(result(await create('owner', whA, whA, m, 1))).toEqual([400, 'transfer_same_warehouse']);
      const short = await complete('owner', (await create('owner', whA, whA2, m, 5)).body.data.id);
      expect(result(short)).toEqual([400, 'insufficient_stock']);
      expect(short.body.error_params).toEqual({ usable: 2, requested: 5, material_id: m });
    });

    test('completing at the same time moves the stock once', async () => {
      const m = await makeItem(); await stock(whA, m, 10);
      const id = (await create('owner', whA, whA2, m, 4)).body.data.id;
      const out = await Promise.all(Array.from({ length: 5 }, () => complete('owner', id)));
      expect(out.filter((r) => r.status === 200)).toHaveLength(1);
      expect([(await balances(whA, m)).physical, (await balances(whA2, m)).physical]).toEqual([6, 4]);
    });

    describe('cancelling a draft', () => {
      const cancel = (who, id, reason = 'truck not available') => call('PUT', `/api/warehouses/transfers/${id}/cancel`, who, { reason });
      const draft = async (from, to, m) => (await create('owner', from, to, m, 2)).body.data.id;

      test('closes the record with its reason and audit row, moves no stock, and cannot be completed or cancelled again', async () => {
        const m = await makeItem(); await stock(whA, m, 5);
        const id = await draft(whA, whA2, m);
        expect((await cancel('keeperA', id)).status).toBe(200);
        expect(await one('SELECT status, cancel_reason, cancelled_by, cancelled_at IS NOT NULL AS dated FROM inventory_transfers WHERE id = $1', [id]))
          .toEqual({ status: 'cancelled', cancel_reason: 'truck not available', cancelled_by: users.keeperA.id, dated: true });
        expect(await one("SELECT description, user_id FROM activity_log WHERE entity_type = 'inventory_transfer' AND entity_id = $1 AND action = 'cancel'", [id]))
          .toEqual({ description: `Cancelled inventory transfer #${id}: truck not available`, user_id: users.keeperA.id });
        expect([(await balances(whA, m)).available, (await balances(whA2, m)).physical]).toEqual([5, 0]);
        expect(result(await cancel('keeperA', id))).toEqual([409, 'transfer_already_processed']);
        expect(result(await complete('keeperA', id))).toEqual([400, 'transfer_already_processed']);
        const listed = (await call('GET', '/api/warehouses/transfers?status=cancelled&limit=200', 'keeperA')).body.data;
        expect(listed).toEqual([expect.objectContaining({ id, cancel_reason: 'truck not available' })]);
      });

      test('needs a reason, the manage grant, both warehouses in scope and a draft', async () => {
        const m = await makeItem(); for (const w of [whA, whB, whC]) await stock(w, m, 20);
        const id = await draft(whA, whA2, m);
        expect(result(await cancel('keeperA', id, '  '))).toEqual([400, 'validation_error']);
        expect((await cancel('buyer', id)).status).toBe(403);
        for (const [from, to] of [[whA, whB], [whB, whA], [whC, whA], [whA, whC]]) expect((await cancel('keeperA', await draft(from, to, m))).status).toBe(403);
        expect((await one('SELECT status FROM inventory_transfers WHERE id = $1', [id])).status).toBe('draft');
        expect((await complete('keeperA', id)).status).toBe(200);
        expect(result(await cancel('keeperA', id))).toEqual([409, 'transfer_already_processed']);
        expect((await balances(whA2, m)).physical).toBe(2);
      });

      test('cancelling and completing at the same time: only one happens', async () => {
        const m = await makeItem(); await stock(whA, m, 5);
        const id = await draft(whA, whA2, m);
        const out = await Promise.all([cancel('owner', id), complete('owner', id), cancel('owner', id), complete('owner', id)]);
        expect(out.filter((r) => r.status === 200)).toHaveLength(1);
        const { status } = await one('SELECT status FROM inventory_transfers WHERE id = $1', [id]);
        expect((await balances(whA2, m)).physical).toBe(status === 'completed' ? 2 : 0);
      });
    });

    test('reserved stock cannot be transferred away, also when one item is listed twice', async () => {
      const m = await makeItem(); await stock(whA, m, 10);
      await engine.createReservation(db.query, { material_id: m, warehouse_id: whA, project_id: pA, quantity: 6 });
      expect(result(await complete('owner', (await create('owner', whA, whA2, m, 5)).body.data.id))).toEqual([400, 'insufficient_stock']);
      const twice = await call('POST', '/api/warehouses/transfers', 'owner', { from_warehouse_id: whA, to_warehouse_id: whA2, items: [{ item_id: m, quantity: 3 }, { item_id: m, quantity: 3 }] });
      expect(result(await complete('owner', twice.body.data.id))).toEqual([400, 'insufficient_stock']);
      expect([(await balances(whA, m)).physical, (await balances(whA2, m)).physical]).toEqual([10, 0]);
    });

    test('a project seat cannot reserve the stock of another project\'s warehouse', async () => {
      const m = await makeItem(); await stock(whB, m, 5); await stock(whA, m, 5);
      const reserve = (warehouse_id) => call('POST', '/api/warehouses/reservations', 'keeperA', { material_id: m, warehouse_id, project_id: pA, quantity: 1 });
      expect(result(await reserve(whB))).toEqual([403, 'warehouse_out_of_scope']);
      expect((await reserve(whA)).status).toBe(201);
    });
  });

  describe('cost visibility', () => {
    const costKeys = (value) => (JSON.stringify(value).match(/"[a-z_]*(?:cost|price|value)":/g) || []);

    test('a storekeeper never receives a stock cost, on the internal API or on v1; a buyer and finance still do', async () => {
      const m = await makeItem(); await stock(whA, m, 20);
      const receipt = await move('keeper', whA, { material_id: m, movement_type: 'quarantine', quantity: 2, unit_cost: 11 });
      const doc = await call('POST', '/api/inventory/issues', 'keeper', { warehouse_id: whA, project_id: pA, lines: [{ material_id: m, quantity: 2 }] });
      const id = doc.body.data.id;
      const answers = {
        receipt, doc,
        mir: await call('POST', `/api/warehouses/movements/${receipt.body.data.movement.id}/mir`, 'keeper', { result: 'accepted' }),
        edited: await call('PUT', `/api/inventory/issues/${id}`, 'keeper', { notes: 'n' }),
        posted: await call('POST', `/api/inventory/issues/${id}/post`, 'keeper'),
        reorder: await call('PUT', `/api/warehouses/${whA}/stock/${m}/reorder-level`, 'keeper', { reorder_level: 1 }),
      };
      const reads = [`/api/warehouses/${whA}`, `/api/warehouses/${whA}/movements?material_id=${m}`, `/api/inventory/issues/${id}`,
        `/api/v1/inventory/warehouses/${whA}`, `/api/v1/inventory/warehouses/${whA}/movements?material_id=${m}`, `/api/v1/inventory/issues/${id}`,
        '/api/warehouses', '/api/warehouses/reservations', '/api/warehouses/transfers', '/api/inventory/lots', '/api/inventory/lots/expiring',
        '/api/inventory/issues', '/api/materials/requirements', '/api/materials/recipes', '/api/materials/replenishment/alerts', '/api/materials/replenishment/open-requirements'];
      for (const path of reads) for (const who of ['keeper', 'keeperA']) {
        answers[`${who} ${path}`] = await call('GET', path, who);
      }
      for (const [name, r] of Object.entries(answers)) {
        expect([name, r.status < 300, costKeys(r.body)]).toEqual([name, true, []]);
      }
      for (const who of ['buyer', 'finance', 'owner']) {
        const lines = (await call('GET', `/api/inventory/issues/${id}`, who)).body.data.lines;
        expect([who, Number(lines[0].unit_cost) > 0]).toEqual([who, true]);
        const rows = (await call('GET', `/api/warehouses/${whA}`, who)).body.data.stock;
        expect([who, Number(rows.find((r) => r.item_id === m).avg_unit_cost) > 0]).toEqual([who, true]);
      }
    });

    test('previewing the storekeeper role hides the costs from the owner too', async () => {
      const m = await makeItem(); await stock(whA, m, 1);
      const token = tokens.signPreview({ user: { id: users.owner.id, token_version: 0 }, role: 'storekeeper', scopedProjectIds: [] });
      users.preview = { id: users.owner.id, token };
      const seen = await call('GET', `/api/warehouses/${whA}`, 'preview');
      expect([seen.status, costKeys(seen.body)]).toEqual([200, []]);
    });
  });
});
