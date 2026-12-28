// Real PostgreSQL + real app. Material demand carries the date of the schedule activity it is linked to, and the
// requirements endpoint answers the required date (that start less the supplier lead time).
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const enabled = process.env.TEST_PG === '1';
const describePg = enabled ? describe : describe.skip;

describePg('material demand dates (real PostgreSQL, real app)', () => {
  let server; let base; let db; let demand; let token; let project; let item; let floor1; let floor2; let alloc1; let alloc2; let material;
  const tag = String(Date.now()).slice(-7);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const dates = async (alloc) => one(
    `SELECT source_activity_date::text AS start FROM material_requirements WHERE source_type = 'location_allocation' AND source_id = $1`, [alloc]);
  const activity = async (fields) => {
    const all = { project_id: project, activity_code: `A${Math.random()}`.slice(0, 12), name: 'act', original_duration: 5, status: 'planned', ...fields };
    const keys = Object.keys(all);
    return (await one(`INSERT INTO schedule_activities (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(all))).id;
  };
  const refresh = () => demand.recomputeProject(db.query, project);

  beforeAll(async () => {
    const { app } = require('../../../server');
    db = require('../../config/database');
    demand = require('../../services/materialDemand');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const user = await one("INSERT INTO users (name, email, password, role) VALUES ('md', $1, 'x', 'owner') RETURNING id, token_version", [`md-${tag}@test.io`]);
    await db.query("INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = 'owner'", [user.id]);
    token = tokens.signSession({ userId: user.id, tokenVersion: user.token_version });
    project = (await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $1, 'active') RETURNING id", [`MD${tag}`])).id;
    material = (await one("INSERT INTO item_master (code, category, unit, name_en, name_ar, supplier_lead_time_days) VALUES ($1, 'raw_material', 'kg', $1, $1, 10) RETURNING id", [`MD-${tag}`])).id;
    item = (await one("INSERT INTO boq_items (project_id, code, description, unit, quantity) VALUES ($1, 'B1', 'slab', 'm3', 100) RETURNING id", [project])).id;
    const place = async (code) => (await one("INSERT INTO project_locations (project_id, code, name) VALUES ($1, $2, $2) RETURNING id", [project, code])).id;
    floor1 = await place('F1'); floor2 = await place('F2');
    const allocate = async (loc) => (await one('INSERT INTO boq_location_allocations (boq_item_id, project_location_id, planned_quantity) VALUES ($1, $2, 50) RETURNING id', [item, loc])).id;
    alloc1 = await allocate(floor1); alloc2 = await allocate(floor2);
    const recipe = (await one("INSERT INTO material_recipes (project_id, boq_item_id, name, is_active) VALUES ($1, $2, 'md', true) RETURNING id", [project, item])).id;
    await db.query("INSERT INTO recipe_lines (recipe_id, material_id, factor_per_unit, wastage_pct, unit) VALUES ($1, $2, 2, 0, 'kg')", [recipe, material]);
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('no linked activity: the date stays null', async () => {
    await refresh();
    expect((await dates(alloc1)).start).toBeNull();
    const rows = (await call('GET', `/api/materials/requirements?project_id=${project}`)).body.data;
    expect(rows.map((r) => [r.source_activity_date, r.required_date])).toEqual([[null, null], [null, null]]);
  });

  test('the closest link wins and other locations are not borrowed; completed work gives way to open work', async () => {
    await activity({ boq_item_id: item, project_location_id: floor1, planned_start: '2027-03-10' });
    await refresh();
    expect([(await dates(alloc1)).start, (await dates(alloc2)).start]).toEqual(['2027-03-10', null]);
    await activity({ boq_item_id: item, planned_start: '2027-05-01' });                                // the whole item
    await activity({ boq_item_id: item, planned_start: '2027-01-01', status: 'completed' });
    await activity({ boq_location_allocation_id: alloc1, planned_start: '2027-02-20' });               // the allocation itself
    await activity({ boq_location_allocation_id: alloc1, planned_start: null });
    await refresh();
    expect([(await dates(alloc1)).start, (await dates(alloc2)).start]).toEqual(['2027-02-20', '2027-05-01']);
  });

  test('the required date is the activity start less the supplier lead time', async () => {
    const day = (v) => { const d = new Date(v); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const rows = (await call('GET', `/api/materials/requirements?project_id=${project}&location_id=${floor1}`)).body.data;
    expect(rows.map((r) => [day(r.source_activity_date), day(r.required_date)])).toEqual([['2027-02-20', '2027-02-10']]);
  });

  test('moving a linked activity through the API refreshes the date when its event is handled', async () => {
    const { dispatchEvent } = require('../../services/eventDispatcher');
    const id = await activity({ boq_location_allocation_id: alloc2, planned_start: '2027-04-01' });
    expect((await call('PUT', `/api/schedule/activities/${id}`, { planned_start: '2027-04-15' })).status).toBe(200);
    const evt = await one("SELECT * FROM event_log WHERE event_type = 'schedule.activity.changed' AND entity_id = $1 ORDER BY id DESC LIMIT 1", [id]);
    await dispatchEvent(evt.event_type, { eventType: evt.event_type, entityType: evt.entity_type, entityId: evt.entity_id, payload: evt.payload }, { query: db.query });
    expect((await dates(alloc2)).start).toBe('2027-04-15');
  });
});
