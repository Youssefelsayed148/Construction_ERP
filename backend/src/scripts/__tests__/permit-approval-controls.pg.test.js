'use strict';

// Real PostgreSQL, real HTTP. A permit to work becomes active only through its two decisions (HSE, then project manager):
// the status route cannot approve/activate, the requester cannot approve, one person cannot decide both stages, and a
// permit past its validity is neither activated nor resumed.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('permit approval controls (real PostgreSQL)', () => {
  let db; let server; let base; let project; let otherProject;
  const tag = `${Date.now()}-${process.pid}`;
  const users = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const makeUser = async (name, role, projectId = null) => {
    const user = await one('INSERT INTO users (name, email, password, role) VALUES ($1,$2,$3,$4) RETURNING id, token_version', [name, `${name}-${tag}@test.invalid`, 'unused', role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [user.id, projectId, role]);
    users[name] = { ...user, token: tokens.signSession({ userId: user.id, tokenVersion: user.token_version }) };
  };
  const call = async (who, path, body, method = 'POST') => {
    const response = await fetch(`${base}/api/hse${path}`, { method, headers: { Authorization: `Bearer ${users[who].token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const draft = async (who = 'site', extra = {}) => {
    const r = await call(who, '/permits', { project_id: project.id, permit_type: 'hot_work', title: 'Welding', ...extra });
    expect(r.status).toBe(201);
    return r.body.data.id;
  };
  const submitted = async (who = 'site', extra) => {
    const id = await draft(who, extra);
    expect((await call(who, `/permits/${id}/submit`, {})).status).toBe(200);
    return id;
  };
  const active = async () => {
    const id = await submitted();
    expect((await call('hse', `/permits/${id}/decision`, { decision: 'approve' })).status).toBe(200);
    expect((await call('pm', `/permits/${id}/decision`, { decision: 'approve' })).body.data.status).toBe('active');
    return id;
  };
  const statusOf = async (id) => (await one('SELECT status FROM permits WHERE id = $1', [id])).status;
  const steps = async (id) => Object.fromEntries((await db.query(
    `SELECT s.step_key, s.status, s.assigned_role, s.assigned_user_id FROM workflow_step_instances s JOIN permits p ON p.workflow_instance_id = s.instance_id WHERE p.id = $1`, [id]
  )).rows.map((s) => [s.step_key, s]));

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = await one("INSERT INTO projects (name, code) VALUES ('permit-controls', $1) RETURNING id", [`PC${tag}`]);
    otherProject = await one("INSERT INTO projects (name, code) VALUES ('permit-controls-b', $1) RETURNING id", [`PD${tag}`]);
    await makeUser('site', 'site_engineer', project.id);
    await makeUser('hse', 'hse_manager', project.id);
    await makeUser('pm', 'project_manager', project.id);
    await makeUser('foreignhse', 'hse_manager', otherProject.id);
    await makeUser('engineer', 'engineer');
    await makeUser('owner', 'owner');
    await makeUser('manager', 'site_manager', project.id);
    await makeUser('cm', 'construction_manager', project.id);
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('the seeded HSE step resolves to hse_manager and still accepts the legacy engineer', async () => {
    const step = await one(`SELECT s.* FROM workflow_steps s JOIN workflow_templates t ON t.id = s.template_id WHERE t.key = 'permit' AND s.step_key = 'hse_review'`);
    expect(step.resolver_value).toBe('hse_manager');
    expect(require('../../services/workflowEngine').allowedRolesFor(step, {})).toEqual(expect.arrayContaining(['hse_manager', 'engineer']));
  });

  test('HSE manager then project manager activates; the audit carries the decision', async () => {
    const id = await submitted();
    expect((await steps(id)).hse_review).toMatchObject({ status: 'pending', assigned_role: 'hse_manager' });
    expect((await call('pm', `/permits/${id}/decision`, { decision: 'approve' })).body.error_code).toBe('not_authorized_for_action');
    expect((await call('foreignhse', `/permits/${id}/decision`, { decision: 'approve' })).status).toBe(403);
    expect((await call('hse', `/permits/${id}/decision`, { decision: 'approve', comment: 'gas test done' })).body.data.status).toBe('approved');
    const wrongStage = await call('hse', `/permits/${id}/decision`, { decision: 'approve' });
    expect(wrongStage).toMatchObject({ status: 403, body: { error_code: 'not_authorized_for_action' } });
    expect((await call('pm', `/permits/${id}/decision`, { decision: 'approve' })).body.data.status).toBe('active');
    const audits = (await db.query("SELECT * FROM audit_events WHERE entity = 'permit' AND entity_id = $1 AND action = 'decision' ORDER BY id", [id])).rows;
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({ user_id: users.hse.id, before: { status: 'pending_approval' }, after: { status: 'approved', decision: { decision: 'approve', stage: 'hse_review', comment: 'gas test done', override: null } } });
  });

  test('the legacy engineer can still take the HSE stage', async () => {
    const id = await submitted();
    expect((await call('engineer', `/permits/${id}/decision`, { decision: 'approve' })).body.data.status).toBe('approved');
  });

  test('site manager and construction manager can submit', async () => {
    await submitted('manager');
    await submitted('cm');
  });

  test('the status route cannot approve, reject or activate a permit under approval', async () => {
    const id = await submitted();
    for (const status of ['approved', 'rejected', 'active']) {
      const r = await call('engineer', `/permits/${id}/status`, { status });
      expect(r).toMatchObject({ status: 409, body: { error_code: 'invalid_state' } });
    }
    expect(await statusOf(id)).toBe('pending_approval');
    await call('hse', `/permits/${id}/decision`, { decision: 'approve' });
    for (const status of ['active', 'rejected']) {
      expect((await call('engineer', `/permits/${id}/status`, { status })).status).toBe(409);
    }
    expect(await statusOf(id)).toBe('approved');
  });

  test('suspend, resume and close still work through the status route', async () => {
    const id = await active();
    expect((await call('site', `/permits/${id}/status`, { status: 'suspended' })).body.data.status).toBe('suspended');
    expect((await call('hse', `/permits/${id}/status`, { status: 'active' })).body.data.status).toBe('active');
    const closed = await call('manager', `/permits/${id}/status`, { status: 'closed' });
    expect(closed).toMatchObject({ status: 200, body: { data: { status: 'closed' } } });
  });

  test('a permit past valid_to is neither activated nor resumed', async () => {
    const past = new Date(Date.now() - 3600000).toISOString();
    const id = await submitted('site', { valid_to: past });
    await call('hse', `/permits/${id}/decision`, { decision: 'approve' });
    expect(await call('pm', `/permits/${id}/decision`, { decision: 'approve' })).toMatchObject({ status: 409, body: { error_code: 'permit_expired' } });
    expect(await statusOf(id)).toBe('approved');
    const running = await active();
    await call('site', `/permits/${running}/status`, { status: 'suspended' });
    await db.query('UPDATE permits SET valid_to = $1 WHERE id = $2', [past, running]);
    expect(await call('site', `/permits/${running}/status`, { status: 'active' })).toMatchObject({ status: 409, body: { error_code: 'permit_expired' } });
    expect((await call('site', `/permits/${running}/status`, { status: 'closed' })).status).toBe(200);
  });

  test('the requester cannot approve their own permit at either stage', async () => {
    const byHse = await submitted('hse');
    expect(await call('hse', `/permits/${byHse}/decision`, { decision: 'approve' })).toMatchObject({ status: 403, body: { error_code: 'permit_self_approval' } });
    const byPm = await submitted('pm');
    await call('hse', `/permits/${byPm}/decision`, { decision: 'approve' });
    expect(await call('pm', `/permits/${byPm}/decision`, { decision: 'approve' })).toMatchObject({ status: 403, body: { error_code: 'permit_self_approval' } });
    expect(await statusOf(byPm)).toBe('approved');
  });

  test('owner may override only with a written reason, which the audit event keeps', async () => {
    const id = await submitted('owner');
    expect(await call('owner', `/permits/${id}/decision`, { decision: 'approve', comment: '  ' })).toMatchObject({ status: 400, body: { error_code: 'override_reason_required' } });
    expect((await call('owner', `/permits/${id}/decision`, { decision: 'approve', comment: 'HSE manager on leave' })).body.data.status).toBe('approved');
    const audit = await one("SELECT * FROM audit_events WHERE entity = 'permit' AND entity_id = $1 AND action = 'decision'", [id]);
    expect(audit.after.decision).toMatchObject({ override: 'permit_self_approval', comment: 'HSE manager on leave' });
  });

  test('one person cannot decide both stages without the override reason', async () => {
    const id = await submitted('site');
    await call('owner', `/permits/${id}/decision`, { decision: 'approve' });
    expect(await call('owner', `/permits/${id}/decision`, { decision: 'approve' })).toMatchObject({ status: 400, body: { error_code: 'override_reason_required' } });
    expect((await call('owner', `/permits/${id}/decision`, { decision: 'approve', comment: 'PM unreachable' })).body.data.status).toBe('active');
    // A user whose role changed between the stages has no override right.
    const second = await submitted('site');
    await call('hse', `/permits/${second}/decision`, { decision: 'approve' });
    const engine = require('../../services/hseEngine');
    await expect(engine.permitStageDecision(db.query, second, { id: users.hse.id, name: 'hse', role: 'project_manager' }, 'approve')).rejects.toMatchObject({ status: 403, error_code: 'permit_same_approver' });
  });

  test('a permit rejected at the PM stage goes through both stages again', async () => {
    const id = await submitted();
    await call('hse', `/permits/${id}/decision`, { decision: 'approve' });
    expect((await call('pm', `/permits/${id}/decision`, { decision: 'reject', comment: 'add watch' })).body.data.status).toBe('rejected');
    expect((await call('site', `/permits/${id}/status`, { status: 'pending_approval' })).body.data.status).toBe('pending_approval');
    const reopened = await steps(id);
    expect(reopened.hse_review).toMatchObject({ status: 'pending', assigned_user_id: null });
    expect(reopened.pm_approval).toMatchObject({ status: 'waiting', assigned_user_id: null });
    const items = (await db.query("SELECT assigned_role FROM action_items WHERE source_type = 'workflow_step' AND source_id = $1 AND title ILIKE '%permit%' AND status = 'open'", [id])).rows;
    expect(items).toEqual([{ assigned_role: 'hse_manager' }]);
    expect((await call('pm', `/permits/${id}/decision`, { decision: 'approve' })).status).toBe(403);
    await call('hse', `/permits/${id}/decision`, { decision: 'approve' });
    expect((await call('pm', `/permits/${id}/decision`, { decision: 'approve' })).body.data.status).toBe('active');
  });

  test('two concurrent HSE approvals: exactly one is accepted', async () => {
    const id = await submitted();
    const results = await Promise.all([call('hse', `/permits/${id}/decision`, { decision: 'approve' }), call('hse', `/permits/${id}/decision`, { decision: 'approve' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
    expect(await statusOf(id)).toBe('approved');
  });
});
