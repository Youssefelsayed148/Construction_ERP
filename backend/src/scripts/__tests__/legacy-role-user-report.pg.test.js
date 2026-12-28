// Real PostgreSQL. The per-user table the owner uses to decide each person's new role (npm run report:legacy-roles).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('legacy role report per user (real PostgreSQL)', () => {
  let db; let buildUserReport; let usersToCsv;
  const tag = String(Date.now()).slice(-8);
  const ids = {};

  const user = async (key, role, { seats = [role], name = `rep-${key}` } = {}) => {
    const u = (await db.query("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id",
      [name, `rep-${key}-${tag}@test.io`, role])).rows[0];
    for (const seat of seats) {
      await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = $2', [u.id, seat]);
    }
    ids[key] = u.id;
  };

  beforeAll(async () => {
    db = require('../../config/database');
    ({ buildUserReport, usersToCsv } = require('../legacy-role-dry-run'));
    await user('accountant', 'accountant', { name: '=HYPERLINK("x") محاسب' });
    await user('canonical', 'procurement_manager');
    await user('noseat', 'staff', { seats: [] });
  });

  afterAll(async () => {
    const all = Object.values(ids);
    await db.query('DELETE FROM user_project_roles WHERE user_id = ANY($1)', [all]);
    await db.query('UPDATE users SET is_active = false WHERE id = ANY($1)', [all]);
    await db.pool.end();
  });

  const report = async () => {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      const rows = await buildUserReport((sql, params) => client.query(sql, params));
      await client.query('COMMIT');
      return Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, rows.find((r) => r.user_id === id)]));
    } finally { client.release(); }
  };

  test('one row per user with suggestion, gained and lost permissions and a note', async () => {
    const rows = await report();
    expect(rows.accountant).toMatchObject({ current_role: 'accountant', suggested_role: 'accountant_ap' });
    // Visibility flags are part of what changes: this mapping gains one and loses another.
    expect(rows.accountant.gained).toEqual(['visibility.see_supplier_value']);
    expect(rows.accountant.lost).toContain('visibility.see_internal_cost');
    expect(rows.accountant.lost_count).toBeGreaterThan(50);
    expect(rows.accountant.lost).toContain('users.create');
    expect(rows.accountant.note).toContain('accountant_ap or accountant_ar');
    expect(rows.canonical).toMatchObject({ suggested_role: 'procurement_manager', gained_count: 0, lost_count: 0, note: 'No change needed.' });
    expect(rows.noseat.note).toContain('no access today');
    expect(rows.noseat.note).toContain('Generic role');
  });

  test('CSV: decision column left empty, Arabic kept, formulas neutralised', async () => {
    const csv = usersToCsv([(await report()).accountant]);
    expect(csv.startsWith('\uFEFFuser_id,name,is_active,current_role,suggested_role,decision,')).toBe(true);
    expect(csv).toContain(`"'=HYPERLINK(""x"") محاسب"`);
    expect(csv).toContain('"accountant_ap","",');
  });

  test('command writes the CSV and prints every user', async () => {
    const out = path.join(os.tmpdir(), `users-${tag}.csv`);
    const run = spawnSync(process.execPath, [path.join(__dirname, '..', 'legacy-role-dry-run.js'), '--csv', out], { env: process.env, encoding: 'utf8' });
    try {
      expect(run.status).toBe(0);
      expect(run.stdout).toContain(`#${ids.canonical}  rep-canonical`);
      expect(run.stdout).toContain('Nothing was changed.');
      expect(fs.readFileSync(out, 'utf8')).toContain('rep-canonical');
    } finally {
      fs.rmSync(out, { force: true });
    }
  });
});
