// Real PostgreSQL + real app. What an outside party sees: a client only variations that reached their step (never the
// internal stages or cost fields), and a supplier only purchase orders that were issued to them.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('portal visibility of internal records (real PostgreSQL, real app)', () => {
  let app; let server; let base; let db; let project; let supplier;
  const tag = String(Date.now()).slice(-8);
  const users = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const makeUser = async (key, role, orgType, participant = {}) => {
    const org = (await one('INSERT INTO organizations (code, name_en, name_ar, org_type) VALUES ($1, $1, $1, $2) RETURNING id', [`pvis-${key}-${tag}`, orgType])).id;
    await db.query('INSERT INTO project_participants (project_id, organization_id, participant_type, portal_access_enabled, legacy_supplier_id) VALUES ($1, $2, $3, true, $4)', [project, org, orgType, participant.supplier || null]);
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [key, `pvis-${key}-${tag}@test.io`, role]);
    await db.query('INSERT INTO organization_users (user_id, organization_id, is_active) VALUES ($1, $2, true)', [row.id, org]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, project, role]);
    users[key] = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  let poSeq = 0;
  const makePo = async (status, extra = {}) => (await one(
    `INSERT INTO purchase_orders (order_number, project_id, supplier_id, quantity, unit_price, total_amount, status, notes, authority_ceiling, acknowledged_at)
     VALUES ($1, $2, $3, 1, 100, 100, $4, 'internal note', 5000, $5) RETURNING id`,
    [`PV${tag}-${poSeq += 1}`, project, supplier, status, extra.acknowledged ? new Date() : null])).id;

  beforeAll(async () => {
    ({ app } = require('../../../server'));
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = (await one("INSERT INTO projects (name, name_en, code, status) VALUES ('pvis', 'pvis', $1, 'active') RETURNING id", [`PV${tag}`])).id;
    supplier = (await one('INSERT INTO suppliers (code, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`pvis-${tag}`])).id;
    await makeUser('client', 'client', 'client');
    await makeUser('supplier', 'supplier_sales', 'supplier', { supplier });
  });

  afterAll(async () => {
    const ids = Object.values(users).map((u) => u.id);
    await db.query('DELETE FROM user_project_roles WHERE user_id = ANY($1::int[])', [ids]);
    await db.query('UPDATE users SET is_active = false WHERE id = ANY($1::int[])', [ids]);
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('client dashboard: only variations at the client step or incorporated, without internal fields', async () => {
    const statuses = ['change_event', 'estimate', 'internal_commercial_review', 'authority_approval', 'consultant_recommendation', 'client_approval_reject', 'incorporated', 'rejected'];
    for (const status of statuses) {
      await db.query("INSERT INTO variations (variation_number, project_id, title, variation_type, amount, recommended_amount, status) VALUES ($1, $2, $3, 'client', 1000, 777.77, $4)",
        [`PV-${tag}-${status}`.slice(0, 50), project, `V ${status}`, status]);
    }
    const { status, body } = await call('GET', '/api/client-portal/dashboard', users.client);
    expect(status).toBe(200);
    const { variations } = body.data;
    expect(variations.pending.map((v) => v.status)).toEqual(['client_approval_reject']);
    expect(variations.approved.map((v) => v.status)).toEqual(['incorporated']);
    expect([variations.pending_count, variations.approved_count]).toEqual([1, 1]);
    expect(Object.keys(variations.pending[0]).sort()).toEqual(['amount', 'created_at', 'decided_at', 'description', 'id', 'project_id', 'status', 'time_impact_days', 'title', 'variation_number']);
    const text = JSON.stringify(body.data);
    expect(text).not.toContain('777.77');
    for (const hidden of ['V estimate', 'V authority_approval', 'V internal_commercial_review', 'V change_event', 'V consultant_recommendation', 'V rejected']) expect(text).not.toContain(hidden);
  });

  test('client dashboard: a draft invoice is not billed, quality evidence is not a progress photo', async () => {
    const clientRow = await one('INSERT INTO clients (code, name_ar, name_en) VALUES ($1, $1, $1) RETURNING id', [`PV${tag}`]);
    for (const [status, amount] of [['draft', 900], ['sent', 100]]) {
      await db.query('INSERT INTO invoices (invoice_number, project_id, client_id, amount, status, issue_date, due_date) VALUES ($1, $2, $3, $4, $5, CURRENT_DATE, CURRENT_DATE)', [`PV-${tag}-${status}`, project, clientRow.id, amount, status]);
    }
    await db.query("INSERT INTO photos (project_id, linked_entity_type, caption, file_url) VALUES ($1, 'observation_before', 'defect evidence', '/uploads/a.jpg'), ($1, NULL, 'slab pour', '/uploads/b.jpg')", [project]);
    const { body } = await call('GET', '/api/client-portal/dashboard', users.client);
    expect(body.data.financials[0]).toMatchObject({ billed: 100, outstanding: 100 });
    expect(body.data.latest_photos.items.map((p) => p.caption)).toEqual(['slab pour']);
  });

  test('supplier dashboard and order endpoints: issued and later only', async () => {
    const hidden = ['draft', 'commercial_procurement_approval', 'financial_authority', 'rejected', 'cancelled'];
    const visible = ['issued', 'acknowledged', 'partially_fully_delivered', 'fully_delivered', 'closed'];
    const ids = {};
    for (const status of [...hidden, ...visible]) ids[status] = await makePo(status);
    const cancelledAfterIssue = await makePo('cancelled', { acknowledged: true });
    // Cancelled after its last approval step, never acknowledged: it had reached the supplier too.
    const cancelledIssued = await makePo('cancelled');
    const instance = await one("INSERT INTO workflow_instances (template_id, template_key, entity_type, entity_id, project_id, status) SELECT id, 'po', 'purchase_order', $1, $2, 'cancelled' FROM workflow_templates WHERE key = 'po' RETURNING id", [cancelledIssued, project]);
    await db.query("INSERT INTO workflow_step_instances (instance_id, step_key, name, status) VALUES ($1, 'financial_authority', 'Financial authority', 'done')", [instance.id]);
    await db.query('UPDATE purchase_orders SET workflow_instance_id = $1 WHERE id = $2', [instance.id, cancelledIssued]);
    const { status, body } = await call('GET', '/api/portal/supplier/dashboard', users.supplier);
    expect(status).toBe(200);
    expect(body.data.awarded_pos.items.map((p) => p.id).sort((a, b) => a - b)).toEqual([...visible.map((s) => ids[s]), cancelledAfterIssue, cancelledIssued].sort((a, b) => a - b));
    for (const s of hidden) {
      expect([s, (await call('GET', `/api/portal/supplier/purchase-orders/${ids[s]}`, users.supplier)).status]).toEqual([s, 404]);
      expect([s, (await call('POST', `/api/portal/supplier/purchase-orders/${ids[s]}/acknowledge`, users.supplier, {})).status]).toEqual([s, 404]);
    }
    expect((await call('GET', `/api/portal/supplier/purchase-orders/${ids.issued}`, users.supplier)).status).toBe(200);
    const ack = await call('POST', `/api/portal/supplier/purchase-orders/${ids.issued}/acknowledge`, users.supplier, {});
    expect(ack.status).toBe(200);
    expect(Object.keys(ack.body.data).sort()).toEqual(['acknowledged_at', 'id', 'order_number', 'project_id', 'status', 'total_amount']);
    expect(JSON.stringify(ack.body)).not.toContain('internal note');
  });
});
