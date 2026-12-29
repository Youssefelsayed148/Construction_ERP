// Real PostgreSQL + real app: the project location tree and the review of measured quantities.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('locations and quantity review (real PostgreSQL, real app)', () => {
  let server; let base; let db; let pm; let engineer; let project; let other; let item; let seq = 0;
  const tag = String(Date.now()).slice(-7);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (who, method, path, body, headers = {}) => {
    const res = await fetch(`${base}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${who.token}`, ...headers }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  // A seat on one project only: these roles are project staff.
  const person = async (role, projectId) => {
    const row = await one('INSERT INTO users (name, email, password, role) VALUES ($1, $2, $3, $4) RETURNING id, token_version', [`${role}-${tag}`, `${role}-${tag}-${++seq}@test.io`, 'x', role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, projectId, role]);
    return { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const newProject = () => one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $1, 'active') RETURNING *", [`SL${tag}-${++seq}`]);
  const place = async (code, extra = {}, who = pm) => call(who, 'POST', '/locations', { project_id: project.id, location_type_code: 'building', code, name: code, ...extra });
  const code = (r) => [r.status, r.body.error_code];
  const measure = (over = {}) => one(
    `INSERT INTO quantity_measurements (project_id, project_location_id, boq_item_id, measured_date, quantity, source_type, measured_by)
     VALUES ($1, $2, $3, '2026-10-01', 5, $4, $5) RETURNING *`, [over.project || project.id, over.location || null, over.item || item.id, over.source || 'manual', over.by || engineer.id]);
  const review = (who, id, state) => call(who, 'POST', `/quantities/measurements/${id}/review`, { state });

  beforeAll(async () => {
    const { app } = require('../../../server');
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = await newProject(); other = await newProject();
    pm = await person('project_manager', project.id); engineer = await person('site_engineer', project.id);
    item = await one("INSERT INTO boq_items (project_id, code, description, unit, quantity, unit_rate) VALUES ($1, 'C1', 'Concrete', 'm3', 100, 10) RETURNING *", [project.id]);
  });
  afterAll(async () => {
    await db.query('DELETE FROM user_project_roles WHERE user_id = ANY($1)', [[pm.id, engineer.id]]);
    await db.query('UPDATE users SET is_active = false WHERE id = ANY($1)', [[pm.id, engineer.id]]);
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('a parent of another project, a loop and a repeated code are refused with their own codes', async () => {
    const foreign = await one("INSERT INTO project_locations (project_id, code, name) VALUES ($1, 'F', 'F') RETURNING id", [other.id]);
    expect(code(await place('A', { parent_id: foreign.id }))).toEqual([400, 'location_parent_invalid']);
    expect(code(await place('A', { parent_code: 'NOPE' }))).toEqual([400, 'location_parent_invalid']);
    const a = (await place('A')).body.data;
    expect(code(await place('a'))).toEqual([409, 'location_code_exists']);
    const b = (await place('B', { parent_id: a.id, location_type_code: 'floor' })).body.data;
    expect(code(await call(pm, 'PUT', `/locations/${a.id}`, { parent_id: b.id }))).toEqual([409, 'location_cycle']);
    expect(code(await call(pm, 'PUT', `/locations/${a.id}`, { parent_id: a.id }))).toEqual([409, 'location_cycle']);
    expect(code(await call(pm, 'PUT', `/locations/${b.id}`, { parent_id: foreign.id }))).toEqual([400, 'location_parent_invalid']);
    expect((await call(pm, 'PUT', `/locations/${b.id}`, { parent_id: null, name_ar: 'الأول' })).body.data).toMatchObject({ parent_id: null, name_ar: 'الأول' });
    expect((await call(engineer, 'PUT', `/locations/${b.id}`, { name: 'x' })).status).toBe(403);
    expect((await call(pm, 'PUT', `/locations/${foreign.id}`, { name: 'x' })).status).toBe(403);
  });

  test('deactivating a place takes its children along; an inactive parent takes no children', async () => {
    const a = (await place('D1')).body.data; const b = (await place('D2', { parent_id: a.id })).body.data;
    expect((await call(pm, 'PUT', `/locations/${a.id}`, { is_active: false })).body.data.is_active).toBe(false);
    expect((await one('SELECT is_active FROM project_locations WHERE id = $1', [b.id])).is_active).toBe(false);
    expect(code(await place('D3', { parent_id: a.id }))).toEqual([409, 'location_parent_inactive']);
    expect(code(await call(pm, 'PUT', `/locations/${b.id}`, { is_active: true }))).toEqual([409, 'location_parent_inactive']);
    expect((await call(pm, 'PUT', `/locations/${a.id}`, { is_active: true })).status).toBe(200);
  });

  test('only a place without children and records is deleted', async () => {
    const a = (await place('E1')).body.data; const b = (await place('E2', { parent_id: a.id })).body.data;
    expect(code(await call(pm, 'DELETE', `/locations/${a.id}`))).toEqual([409, 'location_has_children']);
    await db.query('INSERT INTO sticky_notes (project_id, owner_user_id, text, location_id) VALUES ($1, $2, $3, $4)', [project.id, pm.id, 'x', b.id]);
    expect(code(await call(pm, 'DELETE', `/locations/${b.id}`))).toEqual([409, 'location_in_use']);
    await db.query('DELETE FROM sticky_notes WHERE location_id = $1', [b.id]);
    expect((await call(pm, 'DELETE', `/locations/${b.id}`)).status).toBe(200);
    const root = await one("INSERT INTO project_locations (project_id, code, name) VALUES ($1, 'ROOT', 'Root') RETURNING id", [project.id]);
    expect(code(await call(pm, 'DELETE', `/locations/${root.id}`))).toEqual([409, 'location_system']);
    expect(code(await call(pm, 'PUT', `/locations/${root.id}`, { is_active: false }))).toEqual([409, 'location_system']);
    expect((await call(pm, 'PUT', `/locations/${root.id}`, { name_en: 'Site' })).status).toBe(200);
  });

  test('a quantity of a daily report counts for the BOQ item and the project only once approved', async () => {
    const world = await newProject();
    const lead = await person('project_manager', world.id); const site = await person('site_engineer', world.id);
    const spot = await one("INSERT INTO project_locations (project_id, code, name) VALUES ($1, 'S', 'Slab') RETURNING id", [world.id]);
    const work = await one("INSERT INTO boq_items (project_id, code, description, unit, quantity, unit_rate) VALUES ($1, 'W', 'w', 'm3', 100, 10) RETURNING id", [world.id]);
    const sent = await call(site, 'POST', `/projects/${world.id}/site-reports`, { report_date: '2026-10-02', work_summary: 'Poured',
      measurements: [{ project_location_id: spot.id, boq_item_id: work.id, quantity: 25 }] }, { 'Idempotency-Key': `slr-${tag}` });
    expect(sent.status).toBe(201);
    const figures = async () => [Number((await one('SELECT completed_quantity n FROM boq_items WHERE id = $1', [work.id])).n), Number((await one('SELECT completion_percentage n FROM projects WHERE id = $1', [world.id])).n)];
    expect(await figures()).toEqual([0, 0]);

    expect((await call(site, 'GET', `/quantities/measurements?project_id=${world.id}&reviewable=1`)).body.data).toEqual([]);
    const { data } = (await call(lead, 'GET', '/quantities/measurements?reviewable=1')).body;
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ measured_by_name: `site_engineer-${tag}`, boq_unit: 'm3', location_name: 'Slab', project_code: world.code, source_type: 'daily_report' });
    expect((await review(site, data[0].id, 'approved')).status).toBe(403);
    expect((await review(lead, data[0].id, 'approved')).status).toBe(200);
    expect(await figures()).toEqual([25, 25]);
    expect((await review(lead, data[0].id, 'rejected')).status).toBe(200);
    expect(await figures()).toEqual([0, 0]);
  });

  test('a project seat lists its own project only', async () => {
    const theirs = await one("INSERT INTO boq_items (project_id, code, description, unit, quantity) VALUES ($1, 'Z', 'z', 'm', 1) RETURNING id", [other.id]);
    const hidden = await measure({ project: other.id, item: theirs.id });
    const spot = await one("INSERT INTO project_locations (project_id, name) VALUES ($1, 'q') RETURNING id", [other.id]);
    await db.query('UPDATE quantity_measurements SET project_location_id = $1 WHERE id = $2', [spot.id, hidden.id]);
    for (const query of ['', `?location_id=${spot.id}`, `?boq_item_id=${theirs.id}`]) {
      expect((await call(pm, 'GET', `/quantities/measurements${query}`)).body.data.map((row) => row.id)).not.toContain(hidden.id);
    }
    expect((await call(pm, 'GET', `/quantities/measurements?project_id=${other.id}`)).status).toBe(403);
    expect((await review(pm, hidden.id, 'approved')).status).toBe(403);
  });

  test('the steps of a review: no repeat, no way back from certified to rejected, reopening clears the reviewer', async () => {
    const m = await measure();
    expect((await review(pm, m.id, 'approved')).status).toBe(200);
    expect(code(await review(pm, m.id, 'approved'))).toEqual([409, 'measurement_state_conflict']);
    expect((await review(pm, m.id, 'certified')).status).toBe(200);
    expect(code(await review(pm, m.id, 'rejected'))).toEqual([409, 'measurement_state_conflict']);
    const app = await one("INSERT INTO payment_applications (application_number, party_type, project_id, claimed_work, status) VALUES ($1, 'client', $2, 50, 'submitted') RETURNING id", [`PAP-${tag}`, project.id]);
    await db.query('INSERT INTO payment_application_quantity_lines (payment_application_id, quantity_measurement_id, boq_item_id, claimed_quantity, unit_rate, claimed_amount) VALUES ($1, $2, $3, 5, 10, 50)', [app.id, m.id, item.id]);
    expect(code(await review(pm, m.id, 'approved'))).toEqual([409, 'measurement_already_claimed']);
    await db.query("UPDATE payment_applications SET status = 'withdrawn' WHERE id = $1", [app.id]);
    expect((await review(pm, m.id, 'approved')).status).toBe(200);
    expect((await review(pm, m.id, 'rejected')).status).toBe(200);
    expect((await review(pm, m.id, 'pending')).body.data).toMatchObject({ approval_state: 'pending', reviewed_by: null });
    expect(code(await review(pm, (await measure({ by: pm.id })).id, 'approved'))).toEqual([403, 'self_approval_forbidden']);
  });

  test('a pending work completion is decided on its work order, and refusing it there clears it from the queue', async () => {
    const order = await one("INSERT INTO work_orders (project_id, title, status) VALUES ($1, 'Slab', 'in_progress') RETURNING id", [project.id]);
    const spot = (await place('W1')).body.data;
    const done = await one("INSERT INTO work_completions (project_location_id, work_order_id, boq_item_id, quantity_completed, completion_date, status) VALUES ($1, $2, $3, 5, '2026-10-01', 'pending') RETURNING id", [spot.id, order.id, item.id]);
    const m = await measure({ source: 'work_completion' });
    await db.query('UPDATE quantity_measurements SET source_id = $1 WHERE id = $2', [done.id, m.id]);
    expect(code(await review(pm, m.id, 'approved'))).toEqual([409, 'measurement_reviewed_in_work_order']);
    expect((await call(pm, 'GET', '/quantities/measurements?state=pending')).body.data.find((row) => row.id === m.id).work_order_id).toBe(order.id);
    expect((await call(pm, 'PUT', `/work-orders/${order.id}/completions/${done.id}/verify`, { status: 'rejected' })).status).toBe(200);
    expect((await one('SELECT approval_state s FROM quantity_measurements WHERE id = $1', [m.id])).s).toBe('rejected');
  });
});
