// Real PostgreSQL. The one-time first-owner command (npm run admin:create).
// Every case runs inside a transaction that is rolled back, so it works on a shared test database that
// already has owners, and leaves nothing behind.
const path = require('path');
const { spawnSync } = require('child_process');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('first owner command (real PostgreSQL)', () => {
  let db; let createFirstOwner; let verifyPassword;
  const tag = String(Date.now()).slice(-8);
  const password = `pw-${require('crypto').randomBytes(12).toString('hex')}`;
  const input = (n) => ({ name: 'First Owner', email: `first-owner-${n}-${tag}@example.com`, password });

  beforeAll(() => {
    db = require('../../config/database');
    ({ createFirstOwner } = require('../create-first-owner'));
    ({ verifyPassword } = require('../../services/passwords'));
  });
  afterAll(async () => { await db.pool.end(); });

  // Runs fn on one connection with no active owner, then rolls everything back.
  async function withoutOwners(fn) {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`UPDATE users SET is_active = false WHERE role IN ('owner', 'owner_ceo')
        OR id IN (SELECT x.user_id FROM user_project_roles x JOIN roles r ON r.id = x.role_id WHERE r.key IN ('owner', 'owner_ceo'))`);
      await fn(client, { transaction: (callback) => callback(client) });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  test('creates an owner who can sign in, has a company-wide assignment, and is audited without the password', async () => {
    await withoutOwners(async (client, opts) => {
      const user = await createFirstOwner(input('a'), opts);
      const row = (await client.query('SELECT * FROM users WHERE id = $1', [user.id])).rows[0];
      expect(row).toMatchObject({ role: 'owner', is_active: true, email: input('a').email });
      expect(await verifyPassword(password, row.password)).toBe(true);
      const seats = (await client.query(`SELECT r.key, x.project_id FROM user_project_roles x JOIN roles r ON r.id = x.role_id WHERE x.user_id = $1`, [user.id])).rows;
      expect(seats).toEqual([{ key: 'owner', project_id: null }]);
      const audit = (await client.query("SELECT * FROM audit_events WHERE entity = 'user' AND entity_id = $1", [user.id])).rows;
      expect(audit).toHaveLength(1);
      expect(audit[0].action).toBe('first_owner_created');
      expect(JSON.stringify(audit)).not.toContain(password);
      expect(JSON.stringify(audit)).not.toContain(row.password);
    });
  });

  test.each(['owner', 'owner_ceo'])('refuses when an active %s already exists', async (role) => {
    await withoutOwners(async (client, opts) => {
      await client.query("INSERT INTO users (name, email, password, role) VALUES ('x', $1, 'x', $2)", [`existing-${role}-${tag}@example.com`, role]);
      await expect(createFirstOwner(input('b'), opts)).rejects.toThrow('An active owner already exists');
      expect((await client.query('SELECT 1 FROM users WHERE email = $1', [input('b').email])).rows).toHaveLength(0);
    });
  });

  test('never takes over an existing account, and rejects a short password without echoing it', async () => {
    await withoutOwners(async (client, opts) => {
      await client.query("INSERT INTO users (name, email, password, role) VALUES ('x', $1, 'x', 'staff')", [input('c').email.toUpperCase()]);
      await expect(createFirstOwner(input('c'), opts)).rejects.toThrow('already exists');
      const short = await createFirstOwner({ ...input('d'), password: 'tooshort' }, opts).catch((e) => e);
      expect(short.message).toBe('The password must have at least 12 characters');
    });
  });

  test('command line: without a terminal or ADMIN_PASSWORD it stops and creates nothing', async () => {
    const env = { ...process.env, ADMIN_NAME: 'Cli', ADMIN_EMAIL: `cli-${tag}@example.com` };
    delete env.ADMIN_PASSWORD;
    const run = spawnSync(process.execPath, [path.join(__dirname, '..', 'create-first-owner.js')], { env, encoding: 'utf8', input: '' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('No interactive terminal');
    expect((await db.query('SELECT 1 FROM users WHERE email = $1', [env.ADMIN_EMAIL])).rows).toHaveLength(0);
  });
});
