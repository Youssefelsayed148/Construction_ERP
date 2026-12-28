// Real PostgreSQL. `npm run preflight` on: the migrated database (clean), the same database with planted
// violations, and a database that only has the legacy (pre-versioned) schema, which is where it is really run.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;
const SCRIPT = path.join(__dirname, '..', 'preflight.js');

describePg('upgrade preflight (real PostgreSQL)', () => {
  let db; let runPreflight; let notValidChecks;
  beforeAll(() => {
    db = require('../../config/database');
    ({ runPreflight, notValidChecks } = require('../preflight'));
  });
  afterAll(async () => { await db.pool.end(); });

  async function withClient(fn) {
    const client = await db.pool.connect();
    try { return await fn(client); } finally { client.release(); }
  }

  test('every NOT VALID constraint in the migration files is checked', () => {
    const dir = path.join(__dirname, '..', '..', 'migrations');
    const declared = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\s*--.*$/gm, ''))
      .join('\n').match(/CHECK \([^;]*?\)\s*NOT VALID;/g).length;
    const found = notValidChecks();
    // 0012 and 0015 add theirs through a helper that holds one generic NOT VALID statement each.
    expect(found.filter((c) => !['0012', '0015'].includes(c.migration))).toHaveLength(declared);
    expect(found.filter((c) => c.migration === '0012').length).toBeGreaterThanOrEqual(20);
    expect(found.map((c) => c.name)).toEqual(expect.arrayContaining(['warehouse_stock_nonnegative', 'journal_entry_lines_one_side', 'invoices_status_known', 'approval_requests_status_check']));
  });

  test('migrated database: every query runs; only the upgrade-only checks are skipped', async () => {
    const results = await withClient((client) => runPreflight(client));
    expect(results.filter((r) => r.skipped && r.skipped !== 'migration already applied')).toEqual([]);
    expect(results.filter((r) => r.skipped).map((r) => r.migration).sort()).toEqual(['0031', '0033', '0034', '0034', '0034', '0066']);
  });

  test('planted violations are listed and the command exits 2; nothing is changed', async () => {
    const before = (await withClient((client) => runPreflight(client))).filter((r) => r.count);
    const tag = String(Date.now()).slice(-7);
    // Take the guards away, as on a database that has not been upgraded yet, and plant one bad row each.
    await db.query('ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_status_known');
    const project = (await db.query("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $2, 'bogus') RETURNING id", [`pf-${tag}`, `PF${tag}`])).rows[0];
    await db.query('DROP INDEX IF EXISTS uq_project_costs_one_per_source');
    for (let i = 0; i < 2; i += 1) {
      await db.query("INSERT INTO project_costs (project_id, source_type, source_id, amount) VALUES ($1, 'grn', $2, 1)", [project.id, Number(tag)]);
    }
    try {
      const results = await withClient((client) => runPreflight(client));
      const fresh = results.filter((r) => r.count && !before.some((b) => b.title === r.title));
      expect(fresh.map((r) => r.title).sort()).toEqual(['more than one project cost row for one source document', 'projects: projects_status_known']);
      const status = fresh.find((r) => r.title === 'projects: projects_status_known');
      expect(status.rows).toContainEqual({ id: project.id, status: 'bogus' });

      const run = spawnSync(process.execPath, [SCRIPT], { env: process.env, encoding: 'utf8' });
      expect(run.status).toBe(2);
      expect(run.stdout).toContain('PROBLEM 0018  more than one project cost row');
      expect(run.stdout).toContain('Nothing was changed.');
      expect((await db.query('SELECT status FROM projects WHERE id = $1', [project.id])).rows[0].status).toBe('bogus');
    } finally {
      await db.query('DELETE FROM project_costs WHERE project_id = $1', [project.id]);
      await db.query("UPDATE projects SET status = 'active' WHERE id = $1", [project.id]);
      await db.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_project_costs_one_per_source ON project_costs (source_type, source_id)');
      await db.query("ALTER TABLE projects ADD CONSTRAINT projects_status_known CHECK (status IN ('planning', 'active', 'on_hold', 'completed', 'closed'))");
    }
  });

  test('database that has only the legacy schema: runs, and checks for later tables are skipped, not failed', async () => {
    const { Client } = require('pg');
    const name = `preflight_legacy_${Date.now()}`;
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'no-migrations-'));
    await db.query(`CREATE DATABASE ${name}`);
    const env = { ...process.env, DB_NAME: name };
    try {
      const migrate = spawnSync(process.execPath, ['-e',
        `require(${JSON.stringify(path.join(__dirname, '..', 'run-all-migrations.js'))}).runMigrations({ versionedDir: ${JSON.stringify(empty)}, log() {} })`,
      ], { env, encoding: 'utf8' });
      expect(migrate.status).toBe(0);
      const client = new Client({ host: env.DB_HOST, port: Number(env.DB_PORT), database: name, user: env.DB_USER, password: env.DB_PASSWORD });
      await client.connect();
      try {
        const results = await runPreflight(client);
        expect(results.filter((r) => r.count)).toEqual([]);
        expect(results.filter((r) => r.skipped === 'migration already applied')).toEqual([]);
        expect(results.filter((r) => !r.skipped).length).toBeGreaterThan(60);
      } finally {
        await client.end();
      }
      const run = spawnSync(process.execPath, [SCRIPT], { env, encoding: 'utf8' });
      expect(run.status).toBe(0);
    } finally {
      await db.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      fs.rmdirSync(empty);
    }
  }, 180000);
});
