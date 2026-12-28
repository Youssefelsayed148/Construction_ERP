process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const db = require('../../config/database');
const tokens = require('../../services/tokens');

const enabled = process.env.TEST_PG === '1';
const describePg = enabled ? describe : describe.skip;

describePg('document control screen payloads: staged RFI and submittal responses (real PostgreSQL)', () => {
  const tag = String(Date.now()).slice(-7);
  const created = { projects: [], users: [], rfis: [], locations: [], packages: [] };
  let app; let server; let base; let owner; let project; let otherProject; let location; let workPackage; let otherWorkPackage;

  const row = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, body) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: body == null ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  beforeAll(async () => {
    ({ app } = require('../../../server'));
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const user = await row("INSERT INTO users (name,email,password,role,is_active) VALUES ($1,$2,'x','owner',true) RETURNING id,token_version", [`doc-staged-${tag}`, `doc-staged-${tag}@test.invalid`]);
    created.users.push(user.id);
    await db.query("INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = 'owner'", [user.id]);
    owner = { id: user.id, token: tokens.signSession({ userId: user.id, tokenVersion: user.token_version || 0 }) };
    project = (await row("INSERT INTO projects (name,name_en,code,status) VALUES ($1,$1,$2,'active') RETURNING id", [`RFI impact ${tag}`, `RI${tag}A`])).id;
    otherProject = (await row("INSERT INTO projects (name,name_en,code,status) VALUES ($1,$1,$2,'active') RETURNING id", [`RFI impact other ${tag}`, `RI${tag}B`])).id;
    created.projects.push(project, otherProject);
    location = (await row("INSERT INTO project_locations (project_id,code,name,name_en) VALUES ($1,$2,$3,$3) RETURNING id", [project, `LOC-${tag}`, 'East tower'])).id;
    created.locations.push(location);
    workPackage = (await row("INSERT INTO work_packages (project_id,code,name) VALUES ($1,$2,$3) RETURNING id", [project, `WP-${tag}`, 'Concrete frame'])).id;
    otherWorkPackage = (await row("INSERT INTO work_packages (project_id,code,name) VALUES ($1,$2,$3) RETURNING id", [otherProject, `WP-X-${tag}`, 'Foreign package'])).id;
    created.packages.push(workPackage, otherWorkPackage);
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  // The bodies below are exactly what pages/ProjectDocuments.js sends.
  test('walks an RFI from open to closed through the response register', async () => {
    const rfi = (await call('POST', '/api/docs/rfis', { project_id: project, subject: 'Staged', question: '', category: '', priority: 'normal', project_location_id: null, work_package_id: null, cost_impact: null, schedule_impact_days: null })).body.data;
    const send = (stage) => call('POST', `/api/consultant/rfis/${rfi.id}/response`, { stage, body: `${stage} text`, revision: 1 });
    for (const stage of ['coordinator', 'discipline_review', 'official_response', 'acknowledgement']) expect((await send(stage)).status).toBe(201);
    const closed = await call('POST', `/api/consultant/rfis/${rfi.id}/close`);
    expect(closed.status).toBe(200);
    expect(closed.body.data.status).toBe('closed');
  });

  test('walks a submittal through every review stage to the final code', async () => {
    const created = await call('POST', '/api/docs/submittals', { title: 'Tiles', submittal_type: 'material', submitted_to: '', project_id: project });
    expect(created.status).toBe(201);
    const id = created.body.data.id;
    for (const stage of ['internal_technical_review', 'pm', 'consultant_coordinator', 'reviewer', 'response']) {
      const result = await call('POST', `/api/consultant/submittals/${id}/response`, { stage, comments: '', revision: 1, ...(stage === 'response' ? { response_code: 'A' } : {}) });
      expect(result.status).toBe(201);
    }
    expect((await row('SELECT status, response_code FROM project_submittals WHERE id = $1', [id]))).toEqual({ status: 'closed', response_code: 'A' });
  });
});
