// Real PostgreSQL + real app. Canonical portal roles perform their family's decisions over HTTP: consultant
// coordinator/reviewer recommend certificates and variations, client_executive answers variations and acknowledges
// documents; client_reviewer and pmc_manager stay read-only; nobody decides on another organization's project.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('canonical portal roles act in their own portal (real PostgreSQL, real app)', () => {
  let app; let server; let base; let db; let project; let foreignProject; let seq = 0;
  const tag = String(Date.now()).slice(-8);
  const users = {};
  const orgs = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  const makeUser = async (role, orgKey, projectId) => {
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [role, `pca-${role}-${orgKey}-${tag}@test.io`, role]);
    await db.query('INSERT INTO organization_users (user_id, organization_id, is_active) VALUES ($1, $2, true)', [row.id, orgs[orgKey]]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id, organization_id) SELECT $1, $2, id, $4 FROM roles WHERE key = $3', [row.id, projectId, role, orgs[orgKey]]);
    return { id: row.id, role, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const makeWorkflow = async (templateKey, entityId, stage) => {
    const template = await one('SELECT id FROM workflow_templates WHERE key = $1', [templateKey]);
    const instance = await one(
      `INSERT INTO workflow_instances (template_id, template_key, entity_type, entity_id, project_id, context, current_step_key, status)
       VALUES ($1, $2::varchar, $2::varchar, $3, $4, $5::jsonb, $6, 'active') RETURNING id`,
      [template.id, templateKey, entityId, project, JSON.stringify({ module_name: templateKey, project_id: project }), stage]);
    const steps = (await db.query('SELECT * FROM workflow_steps WHERE template_id = $1 ORDER BY sort_order', [template.id])).rows;
    const at = steps.findIndex((s) => s.step_key === stage);
    for (const [i, s] of steps.entries()) {
      await db.query(
        'INSERT INTO workflow_step_instances (instance_id, step_id, step_key, name, mode, status, assigned_role, opened_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [instance.id, s.id, s.step_key, s.name, s.mode, i < at ? 'done' : i === at ? 'pending' : 'waiting', s.resolver_value, i <= at ? new Date() : null]);
    }
    return instance.id;
  };
  const makeCertificate = async () => {
    seq += 1;
    const row = await one("INSERT INTO payment_certificates (certificate_number, party_type, project_id, status, net_certificate) VALUES ($1, 'subcontractor', $2, 'consultant_client', 100) RETURNING id", [`PCA-${tag}-${seq}`, project]);
    await db.query('UPDATE payment_certificates SET workflow_instance_id = $1 WHERE id = $2', [await makeWorkflow('payment_certificate', row.id, 'consultant_client'), row.id]);
    return row.id;
  };
  const makeVariation = async (status) => {
    seq += 1;
    const row = await one("INSERT INTO variations (variation_number, project_id, title, variation_type, amount, status) VALUES ($1, $2, 'Portal variation', 'client', 100, $3) RETURNING id", [`PCAV-${tag}-${seq}`, project, status]);
    await db.query('UPDATE variations SET workflow_instance_id = $1 WHERE id = $2', [await makeWorkflow('variation', row.id, status), row.id]);
    return row.id;
  };

  beforeAll(async () => {
    ({ app } = require('../../../server'));
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const makeProject = async (s) => (await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $2, 'active') RETURNING id", [`pca ${s}`, `PC${tag}${s}`])).id;
    project = await makeProject('A');
    foreignProject = await makeProject('B');
    for (const [key, type] of [['consultant', 'consultant'], ['otherConsultant', 'consultant'], ['client', 'client']]) {
      orgs[key] = (await one('INSERT INTO organizations (code, name_en, name_ar, org_type) VALUES ($1, $1, $1, $2) RETURNING id', [`pca-${key}-${tag}`, type])).id;
      await db.query('INSERT INTO project_participants (project_id, organization_id, participant_type, portal_access_enabled) VALUES ($1, $2, $3, true)',
        [key === 'otherConsultant' ? foreignProject : project, orgs[key], type]);
    }
    users.coordinator = await makeUser('consultant_coordinator', 'consultant', project);
    users.reviewer = await makeUser('consultant_reviewer', 'consultant', project);
    users.legacy = await makeUser('consultant', 'consultant', project);
    // Holds a project seat here, but their organization consults on another project only.
    users.outsider = await makeUser('consultant_coordinator', 'otherConsultant', project);
    users.executive = await makeUser('client_executive', 'client', project);
    users.clientReviewer = await makeUser('client_reviewer', 'client', project);
    users.pmc = await makeUser('pmc_manager', 'client', project);
  });

  afterAll(async () => {
    const ids = Object.values(users).map((u) => u.id);
    await db.query('DELETE FROM user_project_roles WHERE user_id = ANY($1::int[])', [ids]);
    await db.query('UPDATE users SET is_active = false WHERE id = ANY($1::int[])', [ids]);
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test.each(['coordinator', 'reviewer', 'legacy'])('consultant %s recommends a payment certificate and the workflow moves on', async (who) => {
    const id = await makeCertificate();
    const res = await call('POST', `/api/consultant/payment-certificates/${id}/recommendation`, users[who], { decision: 'approve', comment: 'ok' });
    expect([res.status, res.body.error]).toEqual([200, undefined]);
    expect((await one('SELECT status FROM payment_certificates WHERE id = $1', [id])).status).toBe('finance_review');
    const action = await one(`SELECT a.user_role FROM workflow_actions a JOIN payment_certificates c ON c.workflow_instance_id = a.instance_id WHERE c.id = $1`, [id]);
    expect(action.user_role).toBe(users[who].role);
  });

  test('consultant reviewer can recommend a variation, and reject', async () => {
    const approved = await makeVariation('consultant_recommendation');
    expect((await call('POST', `/api/consultant/variations/${approved}/recommendation`, users.reviewer, { decision: 'approve' })).status).toBe(200);
    expect((await one('SELECT status FROM variations WHERE id = $1', [approved])).status).toBe('client_approval_reject');
    const rejected = await makeVariation('consultant_recommendation');
    expect((await call('POST', `/api/consultant/variations/${rejected}/recommendation`, users.reviewer, { decision: 'reject' })).status).toBe(200);
    expect((await one('SELECT status FROM variations WHERE id = $1', [rejected])).status).toBe('rejected');
  });

  test('consultant reviewer still cannot raise observations; a coordinator of another consultant cannot act here', async () => {
    const observation = { project_id: project, title: 'Crack', description: 'Column crack' };
    expect((await call('POST', '/api/consultant/observations', users.reviewer, observation)).status).toBe(403);
    const id = await makeCertificate();
    expect((await call('POST', `/api/consultant/payment-certificates/${id}/recommendation`, users.outsider, { decision: 'approve' })).status).toBe(404);
    const foreign = await call('POST', '/api/consultant/observations', users.outsider, observation);
    expect(foreign.status).toBeGreaterThanOrEqual(400);
    expect((await one('SELECT count(*)::int AS n FROM observations WHERE raised_by_user_id = $1', [users.outsider.id])).n).toBe(0);
    expect((await call('POST', '/api/consultant/observations', users.coordinator, observation)).status).toBe(201);
  });

  test('client executive answers a variation; client reviewer and pmc manager may only read', async () => {
    const id = await makeVariation('client_approval_reject');
    for (const who of ['clientReviewer', 'pmc']) {
      expect((await call('POST', `/api/client-portal/variations/${id}/response`, users[who], { decision: 'approve' })).status).toBe(403);
      expect((await call('GET', '/api/client-portal/action-center', users[who])).status).toBe(200);
    }
    const res = await call('POST', `/api/client-portal/variations/${id}/response`, users.executive, { decision: 'reject', comment: 'no' });
    expect([res.status, res.body.error]).toEqual([200, undefined]);
    // The answer confirms the outcome without the internal workflow history, and the audit row names the variation.
    expect(res.body.data).toMatchObject({ id, status: 'rejected', outcome: 'rejected' });
    expect(res.body.data.workflow).toBeUndefined();
    expect((await one("SELECT count(*)::int AS n FROM activity_log WHERE module = 'client-portal' AND entity_type = 'variation' AND entity_id = $1", [id])).n).toBe(1);
    expect((await one('SELECT status FROM variations WHERE id = $1', [id])).status).toBe('rejected');
  });

  test('client executive acknowledges a document; client reviewer may not', async () => {
    const doc = await one("INSERT INTO project_documents (project_id, title, status, portal_visibility, confidentiality) VALUES ($1, 'Guide', 'awaiting_acknowledgement', 'client', 'public') RETURNING id", [project]);
    expect((await call('POST', `/api/client-portal/documents/${doc.id}/acknowledgement`, users.clientReviewer, {})).status).toBe(403);
    expect((await call('POST', `/api/client-portal/documents/${doc.id}/acknowledgement`, users.executive, {})).status).toBe(200);
  });

  test('the workflow engine itself refuses the read-only client roles', async () => {
    const id = await makeVariation('client_approval_reject');
    const { workflow_instance_id: instance } = await one('SELECT workflow_instance_id FROM variations WHERE id = $1', [id]);
    const engine = require('../../services/workflowEngine');
    for (const role of ['client_reviewer', 'pmc_manager', 'consultant_coordinator']) {
      const out = await db.transaction((c) => engine.recordDecision(instance, null, users.pmc.id, 'approve', null, { query: c.query.bind(c), role }));
      expect([role, out.ok, out.statusCode]).toEqual([role, false, 403]);
    }
  });
});
