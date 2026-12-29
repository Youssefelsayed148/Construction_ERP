// The lists the administration forms offer by name answer with the page size the forms ask for and the fields they show.
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('lists offered by the administration forms', () => {
  let db; let server; let base; let token; let project;
  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    const tag = `${Date.now()}-${process.pid}`;
    const user = (await db.query("INSERT INTO users (name,email,password,role) VALUES ('Lookups',$1,'unused','owner_ceo') RETURNING id,token_version", [`lookups-${tag}@test.invalid`])).rows[0];
    await db.query("INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,NULL,id FROM roles WHERE key='owner_ceo'", [user.id]);
    token = tokens.signSession({ userId: user.id, tokenVersion: user.token_version });
    project = (await db.query("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [`LK-${tag}`])).rows[0].id;
    const section = (await db.query("INSERT INTO boq_sections (project_id,name) VALUES ($1,'A') RETURNING id", [project])).rows[0].id;
    const item = (await db.query("INSERT INTO boq_items (project_id,section_id,code,description) VALUES ($1,$2,'B-1','Slabs') RETURNING id", [project, section])).rows[0].id;
    const sub = (await db.query("INSERT INTO subcontractors (code,name) VALUES ($1,'Steel Co') RETURNING id", [`S-${tag}`])).rows[0].id;
    await db.query("INSERT INTO sub_contracts (project_id,subcontractor_id,boq_item_id,contract_number) VALUES ($1,$2,$3,$4)", [project, sub, item, `SC-${tag}`]);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => { if (server) await new Promise((resolve) => server.close(resolve)); if (db) await db.pool.end(); });

  const list = async (path) => {
    const response = await fetch(`${base}/api${path}?limit=200&offset=0`, { headers: { Authorization: `Bearer ${token}` } });
    return { status: response.status, body: await response.json() };
  };

  test('every list answers', async () => {
    for (const path of ['/projects', '/users', '/clients', '/subcontractors', '/assets', '/costing/codes', `/boq/items/${project}`, `/subcontractors/contracts/${project}`]) {
      const { status, body } = await list(path);
      expect([path, status, Array.isArray(body.data)]).toEqual([path, 200, true]);
    }
    expect((await list('/items/categories')).body.data.categories).toEqual(expect.arrayContaining(['raw_material']));
    expect((await list('/v1/openapi.json')).body['x-webhook-events']).toEqual(expect.arrayContaining(['project.created']));
  });

  test('the names shown are in the answer', async () => {
    expect((await list(`/boq/items/${project}`)).body.data[0]).toMatchObject({ code: 'B-1', description: 'Slabs' });
    expect((await list(`/subcontractors/contracts/${project}`)).body.data[0]).toMatchObject({ contract_number: expect.stringMatching(/^SC-/), sub_name: 'Steel Co' });
  });
});
