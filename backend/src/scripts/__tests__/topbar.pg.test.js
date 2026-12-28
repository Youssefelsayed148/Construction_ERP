// The top bar's API on a real database: search, record links, "mark all read", and the incident alert.
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('top bar API', () => {
  let db; let server; let base; let a; let b;
  const tag = `T${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];

  // `owner` sits on the whole company (a role row without a project); everybody else on the projects given.
  async function person(role, projects = role === 'owner' ? [null] : [a.project]) {
    const user = await one("INSERT INTO users (name,email,password,role) VALUES ($1,$2,'unused',$1) RETURNING id,token_version",
      [role, `${tag}-${role}-${Math.random()}@test.invalid`]);
    for (const project of projects) {
      await db.query('INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,$2,id FROM roles WHERE key=$3', [user.id, project, role === 'owner' ? 'owner_ceo' : role]);
    }
    const headers = { Authorization: `Bearer ${tokens.signSession({ userId: user.id, tokenVersion: user.token_version })}`, 'Content-Type': 'application/json' };
    const call = async (method, path, body) => {
      const res = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, body: await res.json() };
    };
    return { id: user.id, call, search: async (q, more = '') => (await call('GET', `/api/search?q=${encodeURIComponent(q)}${more}`)) };
  }

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    const make = async (name) => {
      const project = (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [`${tag}-${name}`])).id;
      const client = (await one('INSERT INTO clients (code,name_en,name_ar) VALUES ($1,$1,$1) RETURNING id', [`${tag}-C${name}`])).id;
      await db.query('UPDATE projects SET client_id=$1 WHERE id=$2', [client, project]);
      return {
        project,
        client,
        order: (await one("INSERT INTO purchase_orders (order_number,project_id,total_amount) VALUES ($1,$2,98765) RETURNING id", [`${tag}-PO${name}`, project])).id,
        workOrder: (await one('INSERT INTO work_orders (title,project_id) VALUES ($1,$2) RETURNING id', [`${tag}-WO${name}`, project])).id,
        document: (await one('INSERT INTO project_documents (title,project_id) VALUES ($1,$2) RETURNING id', [`${tag}-DOC${name}`, project])).id,
        invoice: (await one("INSERT INTO invoices (invoice_number,project_id,client_id,amount,issue_date) VALUES ($1,$2,$3,98765,CURRENT_DATE) RETURNING id", [`${tag}-INV${name}`, project, client])).id,
        ncr: (await one("INSERT INTO ncrs (project_id,ncr_number,description) VALUES ($1,$2,'x') RETURNING id", [project, `${tag}-N${name}`])).id,
      };
    };
    a = await make('A'); b = await make('B');
    await db.query('INSERT INTO employees (code,name) VALUES ($1,$2)', [`${tag}-E`, `${tag} Worker`]);
    await db.query('INSERT INTO suppliers (code,name_en,name_ar) VALUES ($1,$1,$1)', [`${tag}-S`]);
    await db.query("INSERT INTO item_master (code,category,name_en,name_ar) SELECT $1||n,'x',$1||n,$1||n FROM generate_series(1,8) n", [`${tag}-ITEM`]);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 60000);
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test('a user of project A finds project A and never a record of project B', async () => {
    const pm = await person('project_manager');
    const { status, body } = await pm.search(tag);
    expect(status).toBe(200);
    const found = (type) => body.data.filter((row) => row.type === type);
    expect(found('project')).toEqual([expect.objectContaining({ id: a.project, title: `${tag}-A`, link: `/projects/${a.project}` })]);
    expect(found('purchase_order')).toEqual([expect.objectContaining({ id: a.order, link: `/projects/${a.project}/operations?tab=procurement&section=orders&item=${a.order}` })]);
    expect(found('work_order')).toEqual([expect.objectContaining({ id: a.workOrder, link: `/projects/${a.project}/work-orders?item=${a.workOrder}` })]);
    expect(found('document')).toEqual([expect.objectContaining({ id: a.document, link: `/projects/${a.project}/documents?tab=library&item=${a.document}` })]);
    for (const name of ['B', 'CB', 'POB', 'WOB', 'DOCB', 'INVB']) {
      expect((await pm.search(`${tag}-${name}`)).body.data).toEqual([]);
    }
    expect(JSON.stringify(body)).not.toContain('98765');
    expect(Object.keys(body.data[0]).sort()).toEqual(['id', 'link', 'subtitle', 'title', 'type']);
  });

  test('a type is searched only with that module\'s view grant, and gives at most 5 results', async () => {
    const policy = require('../../services/policy');
    const { TYPES } = require('../../services/globalSearch');
    for (const role of ['storekeeper', 'hse_manager', 'viewer', 'owner']) {
      const who = await person(role);
      const { status, body } = await who.search(tag);
      expect(status).toBe(200);
      const rows = await policy.loadUserPolicy(who.id);
      const allowed = TYPES.filter((t) => policy.decide({ rows, module: t.module, action: 'view', projectId: null }).allowed).map((t) => t.type);
      const types = [...new Set(body.data.map((row) => row.type))];
      expect(types.filter((type) => !allowed.includes(type))).toEqual([]);
      if (role === 'storekeeper') expect(types).not.toContain('employee');
      if (role === 'owner') {
        expect(types.sort()).toEqual(TYPES.map((t) => t.type).sort());
        expect(body.data.filter((row) => row.type === 'item')).toHaveLength(5);
        expect(body.data.filter((row) => row.type === 'project')).toHaveLength(2);
      }
    }
  });

  test('wildcards are plain characters, short questions and portal roles are refused', async () => {
    const owner = await person('owner');
    expect((await owner.search('%%')).body.data).toEqual([]);
    expect((await owner.search(`${tag}_A`)).body.data).toEqual([]);
    expect(await owner.search('a')).toMatchObject({ status: 400, body: { error_code: 'validation_error', error_params: { field: 'q' } } });
    expect((await owner.search('   a  ')).status).toBe(400);
    expect((await owner.search("x'; DROP TABLE projects; --")).status).toBe(200);
    expect((await (await person('client')).search(tag)).status).toBe(403);
    expect((await fetch(`${base}/api/search?q=abc`)).status).toBe(401);
  });

  test('notifications and action items carry the link of their record, and none for another project', async () => {
    const pm = await person('project_manager');
    const note = async (type, id, action = null) => (await one(
      'INSERT INTO notifications (user_id,title,entity_type,entity_id,action_item_id) VALUES ($1,$2,$2,$3,$4) RETURNING id', [pm.id, type, id, action])).id;
    const action = (await one("INSERT INTO action_items (project_id,source_type,source_id,title,assigned_user_id) VALUES ($1,'ncr',$2,'check',$3) RETURNING id", [a.project, a.ncr, pm.id])).id;
    const manual = (await one("INSERT INTO action_items (project_id,source_type,title,assigned_user_id) VALUES ($1,'manual','call',$2) RETURNING id", [a.project, pm.id])).id;
    const stockOf = async (project, type) => {
      const warehouse = (await one('INSERT INTO warehouses (name,project_id) VALUES ($1,$2) RETURNING id', [`${tag}-W${project}`, project])).id;
      return (await one('INSERT INTO inventory_documents (doc_type,doc_number,warehouse_id) VALUES ($1,$2,$3) RETURNING id', [type, `${tag}-D${project}`, warehouse])).id;
    };
    const stock = await stockOf(a.project, 'return');
    const ids = {
      mine: await note('ncr', a.ncr), theirs: await note('ncr', b.ncr), order: await note('purchase_orders', a.order),
      stock: await note('inventory_document', stock), action: await note('action_item', action), manual: await note('action_item', manual, manual), unknown: await note('observation', 1), odd: await note('constructor', 1),
    };
    const { body } = await pm.call('GET', '/api/notifications');
    const link = (key) => body.data.find((row) => row.id === ids[key]).link;
    expect(link('mine')).toBe(`/projects/${a.project}/qhse?tab=ncrs&item=${a.ncr}`);
    expect(link('theirs')).toBeNull();
    expect(link('order')).toBe(`/projects/${a.project}/operations?tab=procurement&section=orders&item=${a.order}`);
    expect(link('action')).toBe(`/projects/${a.project}/qhse?tab=ncrs&item=${a.ncr}`);
    expect(link('manual')).toBe(`/my-actions?item=${manual}`);
    expect(link('stock')).toBe(`/inventory/documents?tab=returns&item=${stock}`);
    expect(link('unknown')).toBeNull();
    expect(link('odd')).toBeNull();
    const items = Object.values((await pm.call('GET', '/api/actions/my')).body.buckets).flat();
    expect(items.find((item) => item.id === action).link).toBe(`/projects/${a.project}/qhse?tab=ncrs&item=${a.ncr}`);
    expect(items.find((item) => item.id === manual)).toMatchObject({ link: null, project_name_en: `${tag}-A`, project_name_ar: `${tag}-A` });
  });

  test('the storekeeper opens orders and deliveries on the deliveries page, the buyer in procurement', async () => {
    const delivery = (await one("INSERT INTO deliveries (delivery_number,purchase_order_id) VALUES ($1,$2) RETURNING id", [`${tag}-DL`, a.order])).id;
    const request = (await one("INSERT INTO purchase_requests (request_number,project_id) VALUES ($1,$2) RETURNING id", [`${tag}-PR`, a.project])).id;
    const links = async (role) => {
      const who = await person(role);
      for (const [type, id] of [['purchase_order', a.order], ['delivery', delivery], ['purchase_request', request]]) {
        await db.query('INSERT INTO notifications (user_id,title,entity_type,entity_id) VALUES ($1,$2,$2,$3)', [who.id, type, id]);
      }
      return Object.fromEntries((await who.call('GET', '/api/notifications')).body.data.map((row) => [row.entity_type, row.link]));
    };
    const deliveries = `/deliveries?project=${a.project}&item=`;
    const procurement = `/projects/${a.project}/operations?tab=procurement`;
    expect(await links('storekeeper')).toEqual({ purchase_order: `${deliveries}order-${a.order}`, delivery: `${deliveries}${delivery}`, purchase_request: null });
    expect(await links('procurement_officer')).toEqual({ purchase_order: `${procurement}&section=orders&item=${a.order}`, delivery: `${deliveries}${delivery}`, purchase_request: `${procurement}&item=${request}` });
  });

  test('every table a link is read from exists', async () => {
    const { RECORDS } = require('../../services/entityLinks');
    for (const { table } of Object.values(RECORDS).filter((rule) => rule.table)) {
      await db.query(`SELECT src.id, src.project_id FROM ${table} src WHERE src.id = ANY($1)`, [[1]]);
    }
  });

  test('read-all marks the caller\'s notifications only and records it once', async () => {
    const me = await person('site_engineer'); const other = await person('site_engineer');
    for (const id of [me.id, me.id, other.id]) await db.query("INSERT INTO notifications (user_id,title) VALUES ($1,'n')", [id]);
    expect((await me.call('POST', '/api/notifications/read-all')).body).toEqual({ success: true, data: { updated: 2 } });
    expect((await me.call('GET', '/api/notifications')).body.unread).toBe(0);
    expect((await other.call('GET', '/api/notifications')).body.unread).toBe(1);
    expect((await me.call('POST', '/api/notifications/read-all')).body.data.updated).toBe(0);
    const audit = await db.query("SELECT 1 FROM activity_log WHERE user_id=$1 AND action='read_all'", [me.id]);
    expect(audit.rows).toHaveLength(1);
  });

  test.each(['/api/hse/incidents', '/api/qhse/incidents'])('an incident reported through %s raises the alert', async (path) => {
    const reporter = await person('hse_manager');
    const res = await reporter.call('POST', path, { project_id: a.project, severity: 'major', description: `${tag} fall`, incident_type: 'fall' });
    expect(res.status).toBe(201);
    const events = (await db.query("SELECT event_type, entity_type, payload FROM event_log WHERE event_type='incident.reported' AND entity_id=$1", [res.body.data.id])).rows;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity_type: 'incident', payload: { project_id: a.project, title: 'major' } });
    const queued = await db.query("SELECT 1 FROM event_outbox WHERE event_type='incident.reported' AND entity_id=$1", [res.body.data.id]);
    expect(queued.rows).toHaveLength(1);
  });
});
