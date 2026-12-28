'use strict';

process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('scheduled reports are produced (real PostgreSQL)', () => {
  let db; let server; let base; let project; let job; let run; const users = {};
  const tag = `${Date.now()}-${process.pid}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const addUser = async (key, role, projectId) => {
    const user = await one('INSERT INTO users (name, email, password, role) VALUES ($1, $2, \'unused\', $3) RETURNING id, token_version',
      [`sr-${key}`, `sr-${key}-${tag}@test.invalid`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [user.id, projectId, role]);
    users[key] = { ...user, token: tokens.signSession({ userId: user.id, tokenVersion: user.token_version }) };
  };
  const latest = async (who, id = job.id) => {
    const response = await fetch(`${base}/api/reports/scheduled/${id}/latest`, { headers: { Authorization: `Bearer ${users[who].token}` } });
    return { status: response.status, text: await response.text() };
  };
  const runs = async (id) => (await db.query('SELECT status, output IS NOT NULL AS stored, error FROM scheduled_report_runs WHERE scheduled_report_id = $1 ORDER BY id', [id])).rows;
  const schedule = (key, format, recipients) => one(
    `INSERT INTO scheduled_reports (project_id, report_key, name, frequency, recipients, format, created_by) VALUES ($1,$2,'weekly','weekly',$3::jsonb,$4,$5) RETURNING id`,
    [project.id, key, JSON.stringify(recipients), format, users.owner.id]);

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    ({ runScheduledReportSweep: run } = require('../../routes/reports'));
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = await one("INSERT INTO projects (name, code, status) VALUES ('sr', $1, 'active') RETURNING id", [`SR${tag}`]);
    const other = await one("INSERT INTO projects (name, code, status) VALUES ('sr-other', $1, 'active') RETURNING id", [`SRO${tag}`]);
    await addUser('owner', 'owner', null);
    await addUser('commercial', 'commercial_manager', project.id);
    await addUser('pm', 'project_manager', project.id);
    await addUser('outsider', 'commercial_manager', other.id);
    await db.query("INSERT INTO purchase_requests (request_number, project_id, status, amount) VALUES ($1, $2, 'draft', 4321)", [`PR-SR-${tag}`, project.id]);
    job = await schedule('purchase_requests', 'csv', [users.commercial.id, users.pm.id, users.outsider.id]);
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('a due report is stored once and announced in-app to those who may read it', async () => {
    expect((await latest('owner')).status).toBe(404);
    await run();
    await run();
    expect(await runs(job.id)).toEqual([{ status: 'notified', stored: true, error: null }]);
    const told = (await db.query("SELECT user_id, channel FROM notification_deliveries WHERE entity_type = 'scheduled_report' AND entity_id = $1", [job.id])).rows;
    expect(told.map((row) => row.user_id)).toEqual(expect.arrayContaining([users.owner.id, users.commercial.id]));
    expect(told.map((row) => row.user_id)).not.toContain(users.outsider.id);
    // Reading the output needs reports.view on the project; the columns follow the reader.
    expect(told.map((row) => row.user_id)).toContain(users.pm.id);
    expect(new Set(told.map((row) => row.channel))).toEqual(new Set(['in_app']));
  });

  test('the download hides internal columns from a viewer without them and refuses other projects', async () => {
    const owner = await latest('owner');
    expect(owner.status).toBe(200);
    expect(owner.text).toContain(`PR-SR-${tag}`);
    expect(owner.text).toContain('4321');
    const commercial = await latest('commercial');
    expect(commercial.status).toBe(200);
    expect(commercial.text).toContain(`PR-SR-${tag}`);
    expect(commercial.text).not.toContain('4321');
    const pm = await latest('pm');
    expect(pm.status).toBe(200);
    expect(pm.text).not.toContain('4321');
    expect((await latest('outsider')).status).toBe(403);
  });

  test('the next period replaces the stored output; a report that cannot be scoped fails once', async () => {
    const employees = await schedule('employees', 'pdf', []);
    const later = new Date(Date.now() + 8 * 86400000);
    await run({ now: later });
    await run({ now: later });
    expect(await runs(job.id)).toEqual([{ status: 'notified', stored: false, error: null }, { status: 'notified', stored: true, error: null }]);
    expect(await runs(employees.id)).toEqual([{ status: 'failed', stored: false, error: 'This report cannot be limited to a project' }]);
  });
});
