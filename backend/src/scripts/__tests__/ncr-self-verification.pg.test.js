'use strict';

// Real PostgreSQL, real HTTP. Whoever corrected a non-conformance (resolved it, was assigned its corrective action or
// completed that action) does not verify or close it. Top management may, with a written reason kept in the audit event.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('NCR verification is not done by its corrector (real PostgreSQL)', () => {
  let db; let server; let base; let project; let otherProject;
  const tag = `${Date.now()}-${process.pid}`;
  const users = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const makeUser = async (name, role, projectId = null) => {
    const user = await one('INSERT INTO users (name, email, password, role) VALUES ($1,$2,$3,$4) RETURNING id, token_version', [name, `${name}-${tag}@test.invalid`, 'unused', role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [user.id, projectId, role]);
    users[name] = { ...user, token: tokens.signSession({ userId: user.id, tokenVersion: user.token_version }) };
  };
  const call = async (who, path, body) => {
    const response = await fetch(`${base}/api/qhse${path}`, { method: 'POST', headers: { Authorization: `Bearer ${users[who].token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const ncr = async (status, resolvedBy = null) => (await one(
    'INSERT INTO ncrs (ncr_number, project_id, description, status, raised_by, resolved_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [`NCR-${tag}-${Math.random().toString(36).slice(2, 8)}`, project.id, 'Low cover', status, users.qa2.id, resolvedBy && users[resolvedBy].id]
  )).id;
  const correctiveAction = (ncrId, column, who) => db.query(
    `INSERT INTO corrective_actions (project_id, source_type, source_id, description, ${column}) VALUES ($1, 'ncr', $2, 'Repair', $3)`, [project.id, ncrId, users[who].id]
  );
  const statusOf = async (id) => (await one('SELECT status FROM ncrs WHERE id = $1', [id])).status;
  const verify = (who, id, extra = {}) => call(who, `/ncrs/${id}/verify`, { verification_notes: 'Checked on site', ...extra });

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = await one("INSERT INTO projects (name, code) VALUES ('ncr-self', $1) RETURNING id", [`NS${tag}`]);
    otherProject = await one("INSERT INTO projects (name, code) VALUES ('ncr-self-b', $1) RETURNING id", [`NT${tag}`]);
    await makeUser('qa', 'qa_qc_manager', project.id);
    await makeUser('qa2', 'qa_qc_manager', project.id);
    await makeUser('foreign', 'qa_qc_manager', otherProject.id);
    await makeUser('owner', 'owner');
    await makeUser('site', 'site_engineer', project.id);
  });
  afterAll(async () => { if (server) await new Promise((resolve) => server.close(resolve)); if (db) await db.pool.end(); });

  test('the resolver cannot verify or close; somebody else can', async () => {
    const id = await ncr('in_progress');
    expect((await call('qa', `/ncrs/${id}/status`, { status: 'resolved', resolution_notes: 'Recast' })).status).toBe(200);
    for (const r of [await verify('qa', id), await call('qa', `/ncrs/${id}/status`, { status: 'closed' })]) {
      expect([r.status, r.body.error_code]).toEqual([403, 'ncr_self_verification']);
    }
    expect(await statusOf(id)).toBe('resolved');
    expect((await verify('foreign', id)).status).toBe(403);
    const ok = await verify('qa2', id);
    expect([ok.status, ok.body.data.status, ok.body.data.verified_by, ok.body.data.resolved_by]).toEqual([200, 'closed', users.qa2.id, users.qa.id]);
    const other = await ncr('resolved', 'qa');
    expect((await call('qa2', `/ncrs/${other}/status`, { status: 'closed' })).status).toBe(200);
  });

  test('closing needs the approve right, not only the right to record quality data', async () => {
    const id = await ncr('in_progress');
    expect((await call('site', `/ncrs/${id}/status`, { status: 'resolved', resolution_notes: 'Recast' })).status).toBe(200);
    const other = await ncr('resolved', 'qa2');
    const refused = await call('site', `/ncrs/${other}/status`, { status: 'closed' });
    expect([refused.status, refused.body.error_code]).toEqual([403, 'not_authorized_for_action']);
    expect(await statusOf(other)).toBe('resolved');
  });

  test.each(['assigned_user_id', 'completed_by'])('the corrective action %s counts as the corrector', async (column) => {
    const id = await ncr('resolved', 'qa2');
    await correctiveAction(id, column, 'qa');
    expect((await verify('qa', id)).body.error_code).toBe('ncr_self_verification');
    expect(await statusOf(id)).toBe('resolved');
  });

  test('an in-progress NCR with nobody recorded as corrector cannot be corrected and closed in one step', async () => {
    const id = await ncr('in_progress');
    expect((await verify('qa', id)).body.error_code).toBe('ncr_self_verification');
    await correctiveAction(id, 'assigned_user_id', 'qa2');
    expect((await verify('qa', id)).status).toBe(200);
  });

  test('top management may override with a reason, and the audit event keeps it', async () => {
    const id = await ncr('resolved', 'owner');
    for (const reason of [undefined, '   ']) {
      const r = await verify('owner', id, reason === undefined ? {} : { override_reason: reason });
      expect([r.status, r.body.error_code]).toEqual([400, 'override_reason_required']);
    }
    expect((await verify('owner', id, { override_reason: 'Sole inspector on site' })).status).toBe(200);
    const event = await one("SELECT * FROM audit_events WHERE entity = 'ncr' AND entity_id = $1 ORDER BY id DESC LIMIT 1", [id]);
    expect(event.project_id).toBe(project.id);
    expect(event.before.status).toBe('resolved');
    expect(event.after).toMatchObject({ status: 'closed', override: { rule: 'ncr_self_verification', reason: 'Sole inspector on site' } });

    const viaStatus = await ncr('resolved', 'owner');
    expect((await call('owner', `/ncrs/${viaStatus}/status`, { status: 'closed' })).status).toBe(400);
    expect((await call('owner', `/ncrs/${viaStatus}/status`, { status: 'closed', override_reason: 'Sole inspector' })).status).toBe(200);
  });

  test('an unaffected owner needs no reason, and the other transitions are unchanged', async () => {
    const id = await ncr('open');
    expect((await call('qa', `/ncrs/${id}/status`, { status: 'closed' })).status).toBe(400);
    expect((await call('qa', `/ncrs/${id}/status`, { status: 'in_progress' })).status).toBe(200);
    expect((await call('qa', `/ncrs/${id}/status`, { status: 'resolved' })).status).toBe(200);
    expect((await call('qa', `/ncrs/${id}/status`, { status: 'in_progress' })).status).toBe(200);
    expect((await call('qa', `/ncrs/${id}/status`, { status: 'resolved' })).status).toBe(200);
    expect((await verify('owner', id)).status).toBe(200);
  });
});
