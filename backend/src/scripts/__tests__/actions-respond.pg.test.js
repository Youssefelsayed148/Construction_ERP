// Who may acknowledge, complete, delegate and discuss a task (migration 0098, services/actionService.js).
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
    const get = async (path) => { const res = await fetch(`${base}/api/actions${path}`, { headers }); return { status: res.status, body: await res.json() }; };
    return { id: user.id, call, get, complete: (id) => call(`/${id}/complete`), acknowledge: (id) => call(`/${id}/acknowledge`) };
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

  describe('comments', () => {
    test('people involved in the task read and write them; others do not', async () => {
      const author = await person('project_manager'); const assignee = await person('site_engineer'); const helper = await person('site_engineer');
      const id = await task({ assigned_user_id: assignee.id, delegated_to_user_id: helper.id, delegated_by_user_id: assignee.id, created_by: author.id });
      for (const who of [author, assignee, helper]) expect((await who.call(`/${id}/comments`, { body: ' seen ' })).status).toBe(201);
      for (const who of [author, assignee, helper, await person('owner_ceo', null, 'owner')]) {
        const read = await who.get(`/${id}/comments`);
        expect(read.body.data.map((c) => [c.author_id, c.body])).toEqual([[author.id, 'seen'], [assignee.id, 'seen'], [helper.id, 'seen']]);
      }
      const involved = { status: 403, body: { error_code: 'action_not_involved' } };
      for (const who of [await person('site_engineer'), await person('project_manager')]) {
        expect(await who.get(`/${id}/comments`)).toMatchObject(involved);
        expect(await who.call(`/${id}/comments`, { body: 'hello' })).toMatchObject(involved);
      }
      expect((await (await person('site_engineer', b)).get(`/${id}/comments`)).status).toBe(403);
      expect((await one('SELECT count(*)::int AS n FROM action_comments WHERE action_item_id = $1', [id])).n).toBe(3);
    });

    test('a role-wide task belongs to its role; the requester of an approval does not read the approvers\' notes', async () => {
      const keeper = await person('storekeeper'); const engineer = await person('site_engineer');
      const shared = await task({ assigned_role: 'storekeeper' });
      expect((await keeper.get(`/${shared}/comments`)).status).toBe(200);
      expect((await engineer.get(`/${shared}/comments`)).status).toBe(403);
      const step = await task({ assigned_role: 'project_manager', source_type: 'workflow_step', created_by: engineer.id });
      expect((await engineer.get(`/${step}/comments`)).status).toBe(403);
      expect((await (await person('project_manager')).get(`/${step}/comments`)).status).toBe(200);
    });

    test('a long conversation answers with its newest comments, oldest first', async () => {
      const me = await person('site_engineer'); const id = await task({ assigned_user_id: me.id });
      for (const body of ['one', 'two', 'three']) await me.call(`/${id}/comments`, { body });
      expect((await me.get(`/${id}/comments?limit=2`)).body.data.map((c) => c.body)).toEqual(['two', 'three']);
      expect(await me.call(`/${id}/comments`, { body: '  ' })).toMatchObject({ status: 400, body: { error_code: 'invalid_action_comment' } });
    });
  });

  test('the holder reads the names of those who could take the task; nobody else does', async () => {
    const me = await person('site_engineer'); const colleague = await person('storekeeper'); const office = await person('storekeeper', null);
    const [far, viewer, outsider] = [await person('site_engineer', b), await person('viewer'), await person('consultant')];
    const id = await task({ assigned_user_id: me.id });
    const list = await me.get(`/${id}/delegates?limit=1000`);
    const ids = list.body.data.map((row) => row.id);
    expect(ids).toEqual(expect.arrayContaining([colleague.id, office.id]));
    for (const who of [me, far, viewer, outsider]) expect(ids).not.toContain(who.id);
    expect(Object.keys(list.body.data[0]).sort()).toEqual(['id', 'name', 'role']);
    expect((await (await person('project_manager')).get(`/${id}/delegates`)).status).toBe(403);
    expect((await colleague.get(`/${id}/delegates`)).status).toBe(403);
    const general = await task({ assigned_user_id: office.id, project_id: null });
    const lead = await person('site_engineer', null);
    await db.query('UPDATE action_items SET assigned_user_id = $1 WHERE id = $2', [lead.id, general]);
    const wide = (await lead.get(`/${general}/delegates?limit=1000`)).body.data.map((row) => row.id);
    expect(wide).toContain(office.id); expect(wide).not.toContain(colleague.id);
  });

  describe('delegating', () => {
    const delegated = (id) => one('SELECT delegated_to_user_id, delegated_by_user_id FROM action_items WHERE id = $1', [id]);
    const code = (r) => [r.status, r.body.error_code];

    test('the holder hands it to a colleague on the project, who may then answer it', async () => {
      const me = await person('site_engineer'); const colleague = await person('storekeeper');
      for (const id of [await task({ assigned_user_id: me.id }), await task({ assigned_role: 'site_engineer' })]) {
        expect((await me.call(`/${id}/delegate`, { to_user_id: colleague.id, comment: 'please count' })).status).toBe(200);
        expect(await delegated(id)).toEqual({ delegated_to_user_id: colleague.id, delegated_by_user_id: me.id });
        expect((await one("SELECT body FROM notifications WHERE action_item_id = $1 AND user_id = $2 AND event_type = 'action.delegated'", [id, colleague.id])).body).toBe('please count');
        expect((await me.get('/my')).body.buckets.delegated).toContainEqual(expect.objectContaining({ id, delegated_to_name: 'storekeeper' }));
        expect((await colleague.complete(id)).status).toBe(200);
      }
    });

    test('not by others, not to people without access, not when closed, and never an approval step', async () => {
      const me = await person('site_engineer'); const colleague = await person('storekeeper');
      const mine = await task({ assigned_user_id: me.id });
      const to = (id, to_user_id, who = me) => who.call(`/${id}/delegate`, { to_user_id });
      const bystander = await person('project_manager');
      expect(code(await to(mine, colleague.id, bystander))).toEqual([403, 'not_authorized_for_action']);
      expect(code(await to(await task({ assigned_role: 'site_engineer' }), colleague.id, bystander))).toEqual([403, 'not_authorized_for_action']);
      const inactive = await person('storekeeper'); await db.query('UPDATE users SET is_active = false WHERE id = $1', [inactive.id]);
      for (const who of [await person('site_engineer', b), await person('viewer'), await person('consultant'), inactive]) {
        expect(code(await to(mine, who.id))).toEqual([409, 'action_delegate_no_access']);
      }
      const office = await person('site_engineer', null);
      const general = await task({ assigned_user_id: office.id, project_id: null });
      expect(code(await to(general, colleague.id, office))).toEqual([409, 'action_delegate_no_access']);
      expect((await to(general, (await person('storekeeper', null)).id, office)).status).toBe(200);
      expect(code(await to(mine, me.id))).toEqual([400, 'action_delegate_self']);
      expect(code(await to(mine, 999999999))).toEqual([404, 'user_not_found']);
      expect(code(await me.call(`/${mine}/delegate`, {}))).toEqual([400, 'validation_error']);
      expect(code(await to(await task({ assigned_user_id: me.id, status: 'completed' }), colleague.id))).toEqual([409, 'action_already_closed']);
      expect(code(await to(await task({ assigned_user_id: me.id, workflow_step_instance_id: 1 }), colleague.id))).toEqual([409, 'action_step_not_delegable']);
      expect(await delegated(mine)).toEqual({ delegated_to_user_id: null, delegated_by_user_id: null });
    });
  });
});
