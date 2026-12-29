// A work completion is verified once, through its own work order, by somebody other than the person who recorded it.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('work completion review', () => {
  let db; let server; let base; let project; let item; let foreignItem; let wo; let otherWo; let pm; let otherPm; let owner; let engineer;
  const tag = `V${Date.now().toString(36)}`;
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
  const code = (r) => [r.status, r.body.error_code];
  const record = async (who) => (await who('POST', `/work-orders/${wo}/completions`, { boq_item_id: item, quantity_completed: 5, completion_date: '2026-12-01' })).body.data.id;
  const decide = (who, id, status = 'verified', comment, workOrder = wo) => who('PUT', `/work-orders/${workOrder}/completions/${id}/verify`, { status, comment });
  const measurement = (id) => one("SELECT * FROM quantity_measurements WHERE source_type = 'work_completion' AND source_id = $1", [id]);
  const status = async (id) => (await one('SELECT status FROM work_completions WHERE id = $1', [id])).status;

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    project = (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [tag])).id;
    const other = (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [`${tag}o`])).id;
    const boq = async (id) => (await one("INSERT INTO boq_items (project_id,code,description,unit,quantity,unit_rate) VALUES ($1,'A','a','m2',100,10) RETURNING id", [id])).id;
    item = await boq(project); foreignItem = await boq(other);
    const order = async () => (await one("INSERT INTO work_orders (project_id,title,status) VALUES ($1,$2,'in_progress') RETURNING id", [project, tag])).id;
    wo = await order(); otherWo = await order();
    pm = await person('project_manager', project); otherPm = await person('project_manager', project); owner = await person('owner');
    engineer = await person('site_engineer', project);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 60000);
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test('the recorder neither verifies nor rejects it, by either route; a colleague does, once', async () => {
    const id = await record(pm);
    expect(code(await decide(pm, id))).toEqual([403, 'maker_checker_violation']);
    expect(code(await decide(pm, id, 'verified', 'it is mine'))).toEqual([403, 'maker_checker_violation']);
    expect(code(await decide(pm, id, 'rejected'))).toEqual([403, 'maker_checker_violation']);
    expect(code(await pm('POST', `/quantities/measurements/${(await measurement(id)).id}/review`, { state: 'approved' }))).toEqual([403, 'self_approval_forbidden']);
    expect(await status(id)).toBe('pending_verification');
    const flags = async (who) => (await who('GET', `/work-orders/${wo}/completions`)).body.data.find((c) => c.id === id);
    expect(await flags(pm)).toMatchObject({ recorded_by_me: true, can_decide: false, boq_item_code: 'A' });
    expect(await flags(otherPm)).toMatchObject({ recorded_by_me: false, can_decide: true });

    expect((await decide(otherPm, id)).status).toBe(200);
    expect((await measurement(id)).approval_state).toBe('approved');
    expect(code(await decide(otherPm, id))).toEqual([409, 'completion_already_decided']);
    expect(code(await decide(otherPm, id, 'rejected'))).toEqual([409, 'completion_already_decided']);
    expect((await one("SELECT count(*)::int n FROM event_outbox WHERE event_type = 'work_completion.verified' AND entity_id::text = $1", [String(id)])).n).toBe(1);
  });

  test('two decisions at the same moment: one is taken', async () => {
    const id = await record(pm);
    const results = await Promise.all([decide(otherPm, id), decide(owner, id, 'rejected')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  test('a top role decides its own only with a written reason, which stays in the audit trail', async () => {
    const id = await record(owner);
    expect(code(await decide(owner, id))).toEqual([400, 'approval_override_reason_required']);
    expect(code(await decide(owner, id, 'verified', ' x '))).toEqual([400, 'approval_override_reason_required']);
    expect(await status(id)).toBe('pending_verification');
    expect((await decide(owner, id, 'verified', 'nobody else on site')).status).toBe(200);
    const audit = await one("SELECT * FROM audit_events WHERE entity = 'work_completion' AND entity_id::text = $1 AND action = 'verified'", [String(id)]);
    expect(JSON.stringify(audit)).toContain('nobody else on site');
  });

  test('it is decided through its own work order, with a known decision and by who may approve', async () => {
    const id = await record(pm);
    expect(code(await decide(otherPm, id, 'verified', undefined, otherWo))).toEqual([404, 'completion_not_found']);
    expect(code(await decide(otherPm, id, 'approved'))).toEqual([400, 'validation_error']);
    expect((await decide(engineer, id)).status).toBe(403);
    expect(await status(id)).toBe('pending_verification');
  });

  test('a rejected completion stays rejected on the quantity route', async () => {
    const id = await record(pm);
    expect((await decide(otherPm, id, 'rejected')).status).toBe(200);
    const m = await measurement(id);
    expect(m.approval_state).toBe('rejected');
    for (const state of ['approved', 'pending']) {
      expect(code(await otherPm('POST', `/quantities/measurements/${m.id}/review`, { state }))).toEqual([409, 'measurement_reviewed_in_work_order']);
    }
  });

  test("another project's BOQ item cannot be recorded on the work order", async () => {
    expect(code(await pm('POST', `/work-orders/${wo}/completions`, { boq_item_id: foreignItem, quantity_completed: 5, completion_date: '2026-12-01' }))).toEqual([400, 'measurement_wrong_project']);
  });
});
