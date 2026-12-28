// Who may acknowledge and complete a task (migration 0098, services/actionService.js mayAnswer).
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('answering a task', () => {
  let db; let server; let base; let a; let b;
  const tag = `R${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const status = async (id) => (await one('SELECT status, acknowledged_at FROM action_items WHERE id = $1', [id]));

  async function person(role, project = a, userRole = role) {
    const user = await one("INSERT INTO users (name,email,password,role) VALUES ($1,$2,'unused',$3) RETURNING id,token_version", [role, `${tag}-${role}-${Math.random()}@test.invalid`, userRole]);
    await db.query('INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,$2,id FROM roles WHERE key=$3', [user.id, project, role]);
    const headers = { Authorization: `Bearer ${tokens.signSession({ userId: user.id, tokenVersion: user.token_version })}`, 'Content-Type': 'application/json' };
    const call = async (path, body = {}) => {
      const res = await fetch(`${base}/api/actions${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    };
    return { id: user.id, call, complete: (id) => call(`/${id}/complete`), acknowledge: (id) => call(`/${id}/acknowledge`) };
  }
  const task = async (fields) => {
    const row = { project_id: a, source_type: 'manual', title: 'count the cement', priority: 'medium', status: 'open', ...fields };
    const keys = Object.keys(row);
    return (await one(`INSERT INTO action_items (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`, Object.values(row))).id;
  };
  const refused = { status: 403, body: { error_code: 'not_authorized_for_action' } };

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    const project = async (name) => (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [`${tag}-${name}`])).id;
    a = await project('A'); b = await project('B');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 60000);
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test.each(['storekeeper', 'document_controller'])('a %s answers their own and their role\'s task on their project, and raises or delegates none', async (role) => {
    const me = await person(role);
    for (const id of [await task({ assigned_user_id: me.id }), await task({ assigned_role: role }), await task({ assigned_user_id: (await person(role)).id, delegated_to_user_id: me.id })]) {
      expect((await me.acknowledge(id)).status).toBe(200);
      expect((await status(id)).acknowledged_at).not.toBeNull();
      expect((await me.complete(id)).status).toBe(200);
      expect((await status(id)).status).toBe('completed');
    }
    expect((await me.call('', { title: 'x', assigned_user_id: me.id, project_id: a })).status).toBe(403);
    expect((await me.call(`/${await task({ assigned_user_id: me.id })}/delegate`, { to_user_id: me.id })).status).toBe(403);
  });

  test('a storekeeper is refused another person\'s, another role\'s and another project\'s task', async () => {
    const me = await person('storekeeper'); const colleague = await person('storekeeper');
    for (const id of [await task({ assigned_user_id: colleague.id }), await task({ assigned_user_id: colleague.id, assigned_role: 'storekeeper' }), await task({ assigned_role: 'hse_manager' })]) {
      expect(await me.complete(id)).toMatchObject(refused);
      expect(await me.acknowledge(id)).toMatchObject(refused);
      expect(await status(id)).toEqual({ status: 'open', acknowledged_at: null });
    }
    const elsewhere = await task({ assigned_role: 'storekeeper', project_id: b });
    expect([403, 404]).toContain((await me.complete(elsewhere)).status);
    expect([403, 404]).toContain((await me.acknowledge(elsewhere)).status);
    expect(await status(elsewhere)).toEqual({ status: 'open', acknowledged_at: null });
  });

  test('raising tasks no longer closes somebody else\'s; the author of a manual task and the company authorities may', async () => {
    const manager = await person('project_manager'); const keeper = await person('storekeeper');
    expect(await manager.complete(await task({ assigned_user_id: keeper.id }))).toMatchObject(refused);
    expect((await manager.complete(await task({ assigned_user_id: keeper.id, created_by: manager.id }))).status).toBe(200);
    expect(await manager.complete(await task({ assigned_user_id: keeper.id, created_by: manager.id, source_type: 'ncr' }))).toMatchObject(refused);
    const owner = await person('owner_ceo', null, 'owner');
    expect((await owner.complete(await task({ assigned_user_id: keeper.id }))).status).toBe(200);
    expect(await owner.acknowledge(await task({ assigned_user_id: keeper.id }))).toMatchObject(refused);
  });

  test('a viewer is refused even their own task, and only the intended roles hold the grant', async () => {
    const viewer = await person('viewer');
    const id = await task({ assigned_user_id: viewer.id });
    expect((await viewer.complete(id)).status).toBe(403);
    expect((await viewer.acknowledge(id)).status).toBe(403);
    const holders = async (action) => (await db.query(`SELECT r.key FROM roles r JOIN role_permissions rp ON rp.role_id = r.id
      JOIN permissions p ON p.id = rp.permission_id WHERE p.module = 'actions' AND p.action = $1 AND r.is_system ORDER BY 1`, [action])).rows.map((row) => row.key);
    expect(await holders('respond')).toEqual([...await holders('create'), 'document_controller', 'storekeeper'].sort());
  });
});
