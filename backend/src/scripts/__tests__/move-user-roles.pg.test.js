// Real PostgreSQL. The bulk move of live users to the roles the owner decided (npm run roles:move).
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('moving users to their decided roles (real PostgreSQL)', () => {
  let db; let run; let parseSheet; let policy;
  const tag = String(Date.now()).slice(-8);
  const ids = {}; const projects = [];

  const user = async (key, role, seats = [[role, null]]) => {
    ids[key] = (await db.query("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id",
      [`mv-${key}`, `mv-${key}-${tag}@test.io`, role])).rows[0].id;
    for (const [seat, project] of seats) {
      await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2::int, id FROM roles WHERE key = $3', [ids[key], project, seat]);
    }
  };
  const row = (key, decision, over = {}) => ({ user_id: String(ids[key]), current_role: over.current || roleOf[key], decision, projects: over.projects || '' });
  const roleOf = { owner: 'owner', staff: 'staff', engineer: 'engineer', mixed: 'procurement_manager', client: 'client' };
  const state = async (key) => ({
    ...(await db.query('SELECT role, token_version FROM users WHERE id = $1', [ids[key]])).rows[0],
    seats: (await db.query('SELECT r.key, x.project_id FROM user_project_roles x JOIN roles r ON r.id = x.role_id WHERE x.user_id = $1 ORDER BY 1, 2', [ids[key]])).rows.map((s) => `${s.key}:${s.project_id}`),
  });
  const move = (rows, opts = {}) => run({ rows, by: ids.owner, ...opts });

  beforeAll(async () => {
    db = require('../../config/database');
    policy = require('../../services/policy');
    ({ run, parseSheet } = require('../move-user-roles'));
    for (const n of [1, 2]) projects.push((await db.query('INSERT INTO projects (code, name, name_en) VALUES ($1, $1, $1) RETURNING id', [`MV${n}-${tag}`])).rows[0].id);
    await user('owner', 'owner');
    await user('staff', 'staff');
    await user('engineer', 'engineer', [['engineer', projects[0]]]);
    await user('mixed', 'procurement_manager', [['procurement_manager', null], ['staff', null]]);
    await user('client', 'client', []);
  });
  afterAll(() => db.pool.end());

  test('reads what Excel saves: byte order mark, semicolons, quotes and Arabic names', () => {
    expect(parseSheet('\uFEFFuser_id;name;current_role;decision\r\n"7";"أحمد; ""م""";staff;site_engineer\r\n\r\n'))
      .toEqual([{ user_id: '7', name: 'أحمد; "م"', current_role: 'staff', decision: 'site_engineer' }]);
    expect(() => parseSheet('user_id,name\n1,a')).toThrow('no "current_role" column');
  });

  test('a preview reports the move and changes nothing', async () => {
    const before = await state('staff');
    const out = await move([row('staff', 'site_engineer')]);
    expect(out.moved).toEqual([expect.objectContaining({ from: 'staff', to: 'site_engineer' })]);
    expect(out.warnings.join()).toContain('will work on every project');
    expect(await state('staff')).toEqual(before);
  });

  test('one wrong row stops every row', async () => {
    const before = await state('staff');
    const good = row('staff', 'site_engineer');
    for (const [bad, why] of [
      [row('engineer', 'boss'), 'is not a role'],
      [row('engineer', 'site_engineer', { current: 'staff' }), 'make a new sheet'],
      [row('engineer', 'manager'), 'is an old role'],
      [row('engineer', 'client'), 'portal accounts'],
      [row('client', 'site_engineer'), 'portal accounts'],
      [row('engineer', 'site_engineer', { projects: 'NOPE' }), 'unknown project'],
      [row('owner', 'coo'), 'cannot change their own role'],
      [good, 'listed twice'],
    ]) await expect(move([good, bad], { apply: true })).rejects.toThrow(why);
    await expect(move([good], { apply: true, by: ids.staff })).rejects.toThrow('active owner or CEO');
    expect(await state('staff')).toEqual(before);
  });

  test('applies all rows, keeps project limits, removes hidden old roles, and can be undone', async () => {
    const keys = ['staff', 'engineer', 'mixed']; const before = {};
    for (const k of keys) before[k] = await state(k);
    const out = await move([
      row('staff', 'project_manager', { projects: `MV1-${tag} ${projects[1]}` }), row('engineer', 'qa_qc_manager'),
      row('mixed', 'procurement_manager'), row('client', ''), row('owner', ''),
    ], { apply: true });
    expect(out.moved).toHaveLength(3);
    expect(await state('staff')).toEqual({ role: 'project_manager', token_version: before.staff.token_version + 1, seats: projects.map((p) => `project_manager:${p}`) });
    expect((await state('engineer')).seats).toEqual([`qa_qc_manager:${projects[0]}`]);
    expect((await state('mixed')).seats).toEqual(['procurement_manager:null']);
    const payroll = (key) => policy.evaluate({ user: { id: ids[key] }, module: 'payroll', action: 'view' }).then((d) => d.allowed);
    expect([await payroll('staff'), await payroll('engineer'), await payroll('mixed')]).toEqual([false, false, false]);

    const audit = (await db.query(`SELECT user_id, "before", "after" FROM audit_events WHERE entity = 'user' AND entity_id = $1 AND action = 'role_change'`, [ids.staff])).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ user_id: ids.owner, before: { role: 'staff' }, after: { role: 'project_manager', batch: out.batch } });

    await run({ undo: out.batch, by: ids.owner, apply: true });
    for (const k of keys) expect(await state(k)).toMatchObject({ role: before[k].role, seats: before[k].seats });
    await expect(run({ undo: out.batch, by: ids.owner, apply: true })).rejects.toThrow('changed again');
  });

  test('warns about people left on old roles', async () => {
    expect((await move([row('staff', '')])).warnings.join('\n')).toContain(`user ${ids.staff} (staff) still has an old role`);
  });
});
