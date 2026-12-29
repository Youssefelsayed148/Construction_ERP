// Links between activities, milestone links, schedule calendars, the CSV import and WBS deletes against real PostgreSQL.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;
const HEADER = 'activity_code,name,wbs_path,work_package,planned_start,planned_finish,original_duration,planned_quantity,percent_complete,is_milestone';

describePg('schedule links, calendars, import and WBS (real PostgreSQL)', () => {
  const tag = String(Date.now()).slice(-8);
  let db; let server; let base; let pid; let other;
  const users = {};
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const count = async (table, project = pid) => (await one(`SELECT count(*)::int AS n FROM ${table} WHERE project_id = $1`, [project])).n;
  const call = async (method, path, body, user = users.planner) => {
    const response = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user}` }, body: body && JSON.stringify(body) });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, code: json.error_code, params: json.error_params, data: json.data };
  };
  const activity = async (name, project = pid, extra = {}) => (await call('POST', '/schedule/activities', { project_id: project, name, ...extra }, users.owner)).data;
  const link = (from, to, extra = {}) => call('POST', '/schedule/relationships', { project_id: pid, predecessor_id: from.id, successor_id: to.id, ...extra });
  const load = (rows, extra = {}, user) => call('POST', '/schedule/activities/import', { project_id: pid, csv: rows.join('\n'), ...extra }, user);

  beforeAll(async () => {
    const { app } = require('../../../server');
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    for (const suffix of ['A', 'B']) {
      const row = await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $2, 'active') RETURNING id", [`links ${suffix}`, `LK${tag}${suffix}`]);
      if (suffix === 'A') pid = row.id; else other = row.id;
    }
    for (const [key, role, project] of [['owner', 'owner', null], ['planner', 'planning_engineer', pid], ['site', 'site_engineer', pid], ['manager', 'project_manager', pid]]) {
      const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [`lk-${key}`, `lk-${key}-${tag}@test.io`, role]);
      await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, project, role]);
      users[key] = tokens.signSession({ userId: row.id, tokenVersion: row.token_version });
    }
  });
  afterAll(async () => {
    await db.query('DELETE FROM user_project_roles WHERE user_id IN (SELECT id FROM users WHERE email LIKE $1)', [`lk-%-${tag}@test.io`]);
    await db.query('UPDATE users SET is_active = false WHERE email LIKE $1', [`lk-%-${tag}@test.io`]);
    await db.query('DELETE FROM schedule_activities WHERE project_id = ANY($1::int[])', [[pid, other]]);
    await new Promise((resolve) => server.close(resolve));
    await db.pool.end();
  });

  test('a link is refused for itself, another project, a second time and when it closes a circle', async () => {
    const [a, b, c] = [await activity('A'), await activity('B'), await activity('C')];
    const foreign = await activity('foreign', other);
    expect((await link(a, b)).status).toBe(201);
    expect((await link(b, c, { relationship_type: 'SS', lag_days: -2 })).status).toBe(201);
    expect(await link(a, a)).toMatchObject({ status: 400, code: 'schedule_link_self' });
    expect(await link(a, foreign)).toMatchObject({ status: 400, code: 'schedule_link_activity_invalid' });
    expect(await link(foreign, a)).toMatchObject({ status: 400, code: 'schedule_link_activity_invalid' });
    expect(await link(a, b)).toMatchObject({ status: 409, code: 'schedule_link_exists' });
    expect(await link(c, a)).toMatchObject({ status: 409, code: 'schedule_link_circle' });
    expect((await link(a, b, { relationship_type: 'FF' })).status).toBe(201);
    expect((await call('POST', '/schedule/relationships', { project_id: pid, predecessor_id: a.id, successor_id: c.id }, users.site)).status).toBe(403);
    expect(await call('POST', '/schedule/relationships', { project_id: pid, predecessor_id: a.id })).toMatchObject({ status: 400, code: 'validation_error' });
    const { data } = await call('GET', `/schedule/relationships?project_id=${pid}`);
    expect(data).toHaveLength(3);
    expect(data[0]).toMatchObject({ predecessor_code: a.activity_code, successor_code: b.activity_code });
    expect((await call('DELETE', `/schedule/relationships/${data[0].id}`, null, users.site)).status).toBe(403);
    expect((await call('DELETE', `/schedule/relationships/${data[0].id}`)).status).toBe(200);
    expect((await one("SELECT count(*)::int AS n FROM audit_events WHERE entity = 'activity_relationship' AND entity_id = $1", [data[0].id])).n).toBe(2);
  });

  test('two links that would close a circle together: only one is saved', async () => {
    const [a, b] = [await activity('race A'), await activity('race B')];
    const answers = await Promise.all([link(a, b), link(b, a)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
  });

  test('a milestone links only to an activity of its own project, and the link can be taken off', async () => {
    const milestone = await one("INSERT INTO project_milestones (project_id, title) VALUES ($1, 'Handover') RETURNING id", [pid]);
    const [mine, foreign] = [await activity('mine'), await activity('foreign milestone', other)];
    const set = (id, user) => call('POST', `/schedule/schedule/milestones/${milestone.id}/link`, { schedule_activity_id: id }, user);
    expect(await set(foreign.id)).toMatchObject({ status: 400, code: 'schedule_link_activity_invalid' });
    expect((await set(mine.id, users.site)).status).toBe(403);
    expect((await set(mine.id)).data.schedule_activity_id).toBe(mine.id);
    expect((await call('GET', `/schedule/schedule/milestones?project_id=${pid}`)).data[0]).toMatchObject({ activity_name: 'mine', activity_code: mine.activity_code });
    expect((await set(null)).data.schedule_activity_id).toBeNull();
  });

  test('calendars: one default, no repeated name, real dates, and only for activities of the project', async () => {
    const add = (body, project = pid, user) => call('POST', '/schedule/calendars', { project_id: project, ...body }, user);
    const first = await add({ name: 'Six days', is_default: true, work_days: [6, 0, 1, 2, 3, 4], exceptions: [{ date: '2026-10-06', is_workday: false, note: 'Holiday' }] });
    expect(first.status).toBe(201);
    expect((await add({ name: 'Night', is_default: true })).status).toBe(201);
    expect((await one('SELECT count(*)::int AS n FROM calendars WHERE project_id = $1 AND is_default', [pid])).n).toBe(1);
    expect(await add({ name: 'six DAYS' })).toMatchObject({ status: 409, code: 'schedule_calendar_exists' });
    expect(await add({ name: 'bad', exceptions: [{ date: 'tomorrow' }] })).toMatchObject({ status: 400, code: 'validation_error' });
    expect(await add({ name: 'none', work_days: [] })).toMatchObject({ status: 400, code: 'validation_error' });
    const foreign = await add({ name: 'Other' }, other, users.owner);
    const body = { project_id: pid, name: 'on a calendar' };
    expect(await call('POST', '/schedule/activities', { ...body, calendar_id: foreign.data.id })).toMatchObject({ status: 400, code: 'schedule_calendar_invalid' });
    const made = await call('POST', '/schedule/activities', { ...body, calendar_id: first.data.id });
    expect(made.data.calendar_id).toBe(first.data.id);
    expect(await call('PUT', `/schedule/activities/${made.data.id}`, { calendar_id: foreign.data.id })).toMatchObject({ status: 400, code: 'schedule_calendar_invalid' });
  });

  test('import: a preview writes nothing and names every bad row; a bad file changes nothing even with replace', async () => {
    const before = [await count('schedule_activities'), await count('activity_relationships')];
    const file = [HEADER,
      'X1,"Slab, level 1",,,2026-07-01,2026-07-10,10,100.5,0,N',
      'X1,again,,,,,,,,',
      ',,,,,,,,,maybe',
      'X3,Wall,,NOPE,2026-07-10,2026-07-01,1.5,-3,120,',
      'X4,Roof,,,01/07/2026,2026-02-30,,,,',
      '', 'predecessor,successor,relationship_type,lag_days', 'X1,X9,FS,0', 'X1,X4,XX,0', 'X1,X4,FS,0', 'X4,X1,FS,0', 'X1,X1,FS,0', 'X1,X4,FS,3'];
    const preview = await load(file, { dry_run: true, replace: true });
    expect(preview.status).toBe(200);
    expect(preview.data.errors.map(({ line, column, code }) => `${line} ${column} ${code}`)).toEqual([
      '3 activity_code repeated_code', '4 name required', '4 is_milestone yes_no',
      '5 original_duration whole_number', '5 planned_quantity number', '5 percent_complete percent', '5 planned_finish finish_before_start', '5 work_package work_package_unmatched',
      '6 planned_start date', '6 planned_finish date',
      '9 successor unknown_activity', '10 relationship_type link_type', '12 successor link_circle', '13 successor link_self', '14 successor link_repeated']);
    expect(preview.data.counts).toMatchObject({ created: 5, updated: 0, removed: before[0] });
    const refused = await load(file, { replace: true });
    expect(refused).toMatchObject({ status: 400, code: 'schedule_import_invalid' });
    expect(refused.params.rows).toHaveLength(15);
    expect([await count('schedule_activities'), await count('activity_relationships')]).toEqual(before);
    expect((await load(['name;code', 'a;b'])).code).toBe('schedule_import_header');
    expect((await load([HEADER])).code).toBe('schedule_import_empty');
    expect((await load([HEADER, 'X1,"open'])).code).toBe('schedule_import_unclosed_quote');
    expect((await load([`${HEADER},cost`, 'X1,a'], { dry_run: true })).data.errors).toEqual([{ line: 1, column: 'cost', code: 'unknown_column' }]);
  });

  test('import adds, updates by code, links once, and replace touches only this project', async () => {
    const foreignBefore = await count('schedule_activities', other);
    const file = [`\uFEFF${HEADER}`.replace(/,/g, ';'), 'Z1;Dig;;;2026-07-01;2026-07-10;10;5;50;N', 'Z2;Handover;;;2026-07-11;2026-07-11;4;;0;Y', ';No code;;;;;;;;',
      'predecessor;successor;relationship_type;lag_days', 'Z1;Z2;FS;2'];
    expect((await load(file, {}, users.site)).status).toBe(403);
    const added = await load(file);
    expect(added).toMatchObject({ status: 200, data: { created: 3, updated: 0, links: 1, removed: 0 } });
    expect(await one("SELECT status, planned_start::text, is_milestone FROM schedule_activities WHERE project_id = $1 AND activity_code = 'Z1'", [pid])).toEqual({ status: 'in_progress', planned_start: '2026-07-01', is_milestone: false });
    expect(await one("SELECT original_duration, is_milestone FROM schedule_activities WHERE project_id = $1 AND activity_code = 'Z2'", [pid])).toEqual({ original_duration: 0, is_milestone: true });
    expect((await one("SELECT activity_code FROM schedule_activities WHERE project_id = $1 AND name = 'No code'", [pid])).activity_code).toMatch(/^A\d{4}$/);
    // Again with fewer columns: the progress and the dates stay, the link is not doubled.
    const again = await load(['activity_code,name', 'Z1,Dig deeper', 'predecessor,successor,relationship_type,lag_days', 'Z1,Z2,FS,5']);
    expect(again.data).toMatchObject({ created: 0, updated: 1 });
    expect(await one("SELECT name, planned_start::text, percent_complete::int AS percent FROM schedule_activities WHERE project_id = $1 AND activity_code = 'Z1'", [pid])).toEqual({ name: 'Dig deeper', planned_start: '2026-07-01', percent: 50 });
    const links = (await db.query("SELECT lag_days FROM activity_relationships r JOIN schedule_activities a ON a.id = r.predecessor_id WHERE a.project_id = $1 AND a.activity_code = 'Z1'", [pid])).rows;
    expect(links).toEqual([{ lag_days: 5 }]);
    // A code typed ahead of the numbering is not given out a second time.
    const typed = `A${String(Number((await activity('next')).activity_code.slice(1)) + 1).padStart(4, '0')}`;
    await load(['activity_code,name', `${typed},typed`]);
    expect((await activity('after')).activity_code).not.toBe(typed);

    const replaced = await load([HEADER, 'N1,New plan,,,,,,,,'], { replace: true });
    expect(replaced.data).toMatchObject({ created: 1, updated: 0 });
    expect(await count('schedule_activities')).toBe(1);
    expect(await count('schedule_activities', other)).toBe(foreignBefore);
    expect((await load([HEADER, 'N1,x'], { project_id: other, replace: true })).status).toBe(403);
    expect((await one("SELECT description FROM activity_log WHERE module = 'schedule' AND entity_type = 'schedule' ORDER BY id DESC LIMIT 1")).description).toMatch(/1 added.*deleted first/);
  });

  test('the exported file can be imported again', async () => {
    await load([HEADER, 'E1,"Dig, ""deep""",,,2026-07-01,2026-07-10,10,5,0,N', 'E2,Pour,,,,,3,,,N', 'predecessor,successor,relationship_type,lag_days', 'E1,E2,SS,1'], { replace: true });
    const response = await fetch(`${base}/api/schedule/activities/export?project_id=${pid}`, { headers: { Authorization: `Bearer ${users.planner}` } });
    const csv = await response.text();
    expect(csv).toContain('2026-07-01,2026-07-10');
    expect((await load([csv], { dry_run: true })).data).toMatchObject({ errors: [], counts: { created: 0, updated: 2, links: 1 } });
  });

  test('WBS: no move under itself, a translated name can be cleared, and a node in use stays', async () => {
    const node = (body, user = users.manager) => call('POST', `/projects/${pid}/wbs`, body, user);
    const root = (await node({ code: '1', name: 'Structure', name_en: 'Structure', name_ar: 'الهيكل' })).data;
    const child = (await node({ code: '1.1', name: 'Slabs', parent_id: root.id })).data;
    // The planning engineer adds and changes parts, the project manager also deletes them, site staff read.
    const planned = await node({ code: '2', name: 'x' }, users.planner);
    expect(planned.status).toBe(201);
    expect((await node({ code: '3', name: 'x' }, users.site)).status).toBe(403);
    expect((await call('PUT', `/projects/${pid}`, { name: 'x' }, users.planner)).status).toBe(403);
    const edit = (body) => call('PUT', `/projects/${pid}/wbs/${root.id}`, body, users.manager);
    expect(await edit({ parent_id: child.id })).toMatchObject({ status: 400, code: 'validation_error' });
    expect((await edit({ name_ar: '' })).data).toMatchObject({ name_ar: null, name_en: 'Structure', parent_id: null });
    const remove = (id, user = users.manager) => call('DELETE', `/projects/${pid}/wbs/${id}`, null, user);
    expect((await remove(planned.data.id, users.planner)).status).toBe(403);
    expect((await remove(planned.data.id)).status).toBe(200);
    expect(await remove(root.id)).toMatchObject({ status: 409, code: 'wbs_node_in_use', params: { children: 1 } });
    const cost = await one('INSERT INTO cost_codes (code, name, wbs_node_id) VALUES ($1, $1, $2) RETURNING id', [`LK${tag}`, child.id]);
    expect(await remove(child.id)).toMatchObject({ status: 409, code: 'wbs_node_in_use', params: { children: 0, cost_codes: 1 } });
    await db.query('DELETE FROM cost_codes WHERE id = $1', [cost.id]);
    expect((await remove(child.id)).status).toBe(200);
  });
});
