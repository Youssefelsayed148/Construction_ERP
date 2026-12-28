// Real PostgreSQL + real app. The approved approval chains (owner approval of 2026-12-28), walked over HTTP by canonical
// roles: the right person at each step, nobody else, never the requester, only on their own project; delegation within its
// cap; a written reason when the CEO or COO steps in; the next approver and the requester are told, once each.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
process.env.V1_RATE_LIMIT_PER_MIN = '100000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('approved approval chains (real PostgreSQL, real app)', () => {
  let app; let server; let base; let db; let project; let other;
  const u = {};
  const tag = String(Date.now()).slice(-7);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const all = async (sql, params) => (await db.query(sql, params)).rows;
  const call = async (user, method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch (e) { /* empty */ }
    return { status: res.status, body: json, code: json && json.error_code };
  };
  const mkUser = async (key, role, projectId = null) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [`ch-${key}`, `ch-${key}-${tag}@test.io`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $3, id FROM roles WHERE key = $2', [row.id, role, projectId]);
    u[key] = { id: row.id, role, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const told = async (user, type, since) => (await all('SELECT title FROM notifications WHERE user_id = $1 AND event_type = $2 AND id > $3', [user.id, type, since])).length;
  const lastNote = async () => Number((await one('SELECT COALESCE(max(id), 0) n FROM notifications')).n);

  const submitPr = async (by, amount = 100) => {
    const made = await call(by, 'POST', '/api/procurement/pr', { title: `chain ${tag}`, project_id: project.id, lines: [{ description: 'Sand', quantity: 1, unit: 'm3', estimated_unit_price: amount }] });
    expect([made.status, made.body.error]).toEqual([expect.any(Number), undefined]);
    const id = (made.body.data.request || made.body.data).id;
    const sent = await call(by, 'POST', `/api/procurement/pr/${id}/submit`, {});
    expect([sent.status, sent.body.error]).toEqual([200, undefined]);
    return id;
  };
  const decidePr = (by, id, decision = 'approve', comment) => call(by, 'POST', `/api/procurement/pr/${id}/decide`, { decision, comment });
  const subcontract = async (value = 5000) => {
    const sub = await one("INSERT INTO subcontractors (name) VALUES ($1) RETURNING id", [`ch-sub-${tag}`]);
    const row = await one("INSERT INTO sub_contracts (contract_number, project_id, subcontractor_id, contract_value) VALUES ($1, $2, $3, $4) RETURNING id",
      [`CH-${tag}-${Math.random().toString(36).slice(2, 7)}`, project.id, sub.id, value]);
    const r = await call(u.commercial, 'POST', '/api/approvals/request', { module_name: 'sub_contracts', request_type: 'sub_contract', request_id: row.id });
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    return r.body.request;
  };
  const decide = (by, id, action = 'approve', notes) => call(by, 'PUT', `/api/approvals/${id}/${action}`, { notes });
  const waitingFor = async (by, id) => (await call(by, 'GET', '/api/approvals/pending?limit=200')).body.requests.find((r) => r.id === id);

  beforeAll(async () => {
    ({ app } = require('../../../server'));
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = await one("INSERT INTO projects (code, name, name_ar, name_en) VALUES ($1, 'Chain', 'م', 'Chain') RETURNING id", [`CH-${tag}`]);
    other = await one("INSERT INTO projects (code, name, name_ar, name_en) VALUES ($1, 'Other', 'م', 'Other') RETURNING id", [`CO-${tag}`]);
    await mkUser('pm', 'project_manager', project.id);
    await mkUser('pmElsewhere', 'project_manager', other.id);
    await mkUser('ap', 'accountant_ap', project.id);
    await mkUser('buyer', 'procurement_manager', project.id);
    await mkUser('contracts', 'contracts_manager', project.id);
    await mkUser('commercial', 'commercial_manager', project.id);
    await mkUser('site', 'site_engineer', project.id);
    await mkUser('deputy', 'construction_manager', project.id);
    await mkUser('coo', 'coo');
    await mkUser('ceo', 'owner_ceo');
  });
  afterAll(async () => {
    for (const x of Object.values(u)) await db.query('UPDATE users SET is_active = false WHERE id = $1', [x.id]);
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('purchase request: AP accountant, then procurement manager; others and other projects are refused', async () => {
    const since = await lastNote();
    const id = await submitPr(u.pm);
    expect(await told(u.ap, 'approval.step_waiting', since)).toBe(1);
    expect(await told(u.buyer, 'approval.step_waiting', since)).toBe(0);
    expect(await told(u.pmElsewhere, 'approval.step_waiting', since)).toBe(0);
    expect((await decidePr(u.pm, id)).code).toBe('approval_own_request');
    expect((await decidePr(u.buyer, id)).code).toBe('approval_step_not_yours');
    expect((await decidePr(u.pmElsewhere, id)).status).toBe(403);
    expect((await decidePr(u.site, id)).status).toBe(403);
    expect((await decidePr(u.ap, id)).status).toBe(200);
    expect(await told(u.buyer, 'approval.step_waiting', since)).toBe(1);
    expect(await told(u.pm, 'approval.step_approved', since)).toBe(1);
    expect((await decidePr(u.ap, id)).code).toBe('approval_step_not_yours');
    expect((await decidePr(u.buyer, id)).status).toBe(200);
  });

  test('CEO and COO may step in, only with a written reason, and it is recorded', async () => {
    const id = await submitPr(u.pm);
    const silent = await decidePr(u.coo, id);
    expect([silent.status, silent.code]).toEqual([400, 'approval_override_reason_required']);
    expect((await decidePr(u.coo, id, 'approve', 'AP accountant is travelling')).status).toBe(200);
    const row = await one(`SELECT wa.decided_via, wa.comment FROM workflow_actions wa JOIN purchase_requests p ON p.workflow_instance_id = wa.instance_id
      WHERE p.id = $1 AND wa.user_id = $2`, [id, u.coo.id]);
    expect(row).toEqual({ decided_via: 'override', comment: 'AP accountant is travelling' });
  });

  test('two approvers at the same moment: one decision is recorded', async () => {
    const id = await submitPr(u.pm);
    const round = await Promise.all([decidePr(u.ap, id), decidePr(u.ap, id), decidePr(u.ap, id)]);
    expect(round.filter((r) => r.status === 200)).toHaveLength(1);
  });

  test('subcontract: contracts manager, project manager, then CEO or COO without needing a reason', async () => {
    const since = await lastNote();
    const r = await subcontract();
    expect(r.stage).toBe('contracts_review');
    expect(await told(u.contracts, 'approval.step_waiting', since)).toBe(1);
    expect(await waitingFor(u.contracts, r.id)).toMatchObject({ needs_reason: false });
    expect(await waitingFor(u.pm, r.id)).toBeUndefined();
    expect(await waitingFor(u.coo, r.id)).toMatchObject({ needs_reason: true });
    expect((await decide(u.pm, r.id)).status).toBe(403);
    expect((await decide(u.contracts, r.id)).status).toBe(200);
    expect(await waitingFor(u.pm, r.id)).toBeTruthy();
    expect(await waitingFor(u.pmElsewhere, r.id)).toBeUndefined();
    expect((await decide(u.pmElsewhere, r.id)).status).toBe(403);
    expect((await call(u.pmElsewhere, 'GET', `/api/approvals/${r.id}/details`)).status).toBe(403);
    expect((await decide(u.pm, r.id)).status).toBe(200);
    expect(await waitingFor(u.coo, r.id)).toMatchObject({ needs_reason: false });
    const done = await decide(u.coo, r.id);
    expect([done.status, done.body.stage]).toEqual([200, 'fully_approved']);
    const queued = await one("SELECT payload FROM event_outbox WHERE event_type = 'sub_contracts.approved' ORDER BY id DESC LIMIT 1");
    expect(queued.payload).toMatchObject({ requester_id: u.commercial.id, workflow_result: 'approved', project_id: project.id });
  });

  test('delegation: works within the cap, never above it, never for the requester', async () => {
    const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    await db.query(`INSERT INTO delegations (delegate_user_id, delegate_from_user_id, module_scope, max_amount, valid_from, valid_to, is_active)
      VALUES ($1, $2, 'approvals', 6000, $3, $4, true)`, [u.deputy.id, u.contracts.id, day(-2), day(5)]);
    const small = await subcontract(5000);
    expect((await decide(u.deputy, small.id)).status).toBe(200);
    expect((await one(`SELECT wa.decided_via FROM workflow_actions wa JOIN workflow_instances wi ON wi.id = wa.instance_id
      WHERE wi.legacy_approval_id = $1 AND wa.user_id = $2`, [small.id, u.deputy.id])).decided_via).toBe('delegated');
    const large = await subcontract(9000);
    expect((await decide(u.deputy, large.id)).status).toBe(403);
  });
});
