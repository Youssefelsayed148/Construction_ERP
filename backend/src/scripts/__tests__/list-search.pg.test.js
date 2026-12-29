// The search of the expenses, legal and payroll lists: the whole list, the same scope, and % and _ as ordinary characters.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('list search', () => {
  let db; let server; let base; let mine; let other; let item; let year;
  const tag = `S${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  async function person(role, projectId = null) {
    const user = await one("INSERT INTO users (name,email,password,role) VALUES ($1,$2,'unused',$1) RETURNING id,token_version", [role, `${tag}-${role}-${Math.random()}@test.invalid`]);
    await db.query('INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,$2,id FROM roles WHERE key=$3', [user.id, projectId, role]);
    const Authorization = `Bearer ${tokens.signSession({ userId: user.id, tokenVersion: user.token_version })}`;
    return async (path, params = {}) => {
      const res = await fetch(`${base}/api${path}?${new URLSearchParams(params)}`, { headers: { Authorization } });
      const body = await res.json();
      return { status: res.status, total: res.headers.get('x-total-count'), data: body.data };
    };
  }
  const names = (r, key = 'description') => r.data.map((row) => row[key]).sort();

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    mine = (await one("INSERT INTO projects (name,name_ar,code,status) VALUES ($1,$2,$1,'active') RETURNING id", [tag, `برج ${tag}ع`])).id;
    other = (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [`${tag}o`])).id;
    year = Number((await one('SELECT GREATEST(MAX(year), 2090) + 1 AS y FROM payroll_periods')).y);
    const expense = (project, description, category, amount) => db.query('INSERT INTO expenses (category,description,amount,project_id) VALUES ($1,$2,$3,$4)', [category, description, amount, project]);
    await expense(mine, `${tag} diesel 50%`, 'fuel', 1234.5);
    await expense(mine, `${tag} diesel 500`, 'fuel', 10);
    await expense(other, `${tag} diesel far`, 'materials', 10);
    for (const [project, title] of [[mine, `${tag} a_b`], [mine, `${tag} axb`], [other, `${tag} far`]]) {
      await db.query("INSERT INTO legal_documents (title,document_type,project_id) VALUES ($1,'permit',$2)", [title, project]);
    }
    await db.query("INSERT INTO payroll_periods (period_name,month,year) VALUES ($1,3,$2),($1,4,$2)", [tag, year]);
    item = (await one("INSERT INTO item_master (code,category,name_en,name_ar,unit) VALUES ($1,'raw_material','Cement','أسمنت','bag') RETURNING id", [tag])).id;
    await db.query("INSERT INTO business_rules (rule_key,rule_value) VALUES ($1,'{\"mode\":\"auto_draft_pr\"}')", [`replenishment_policy:material:${item}`]);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 60000);
  afterAll(async () => {
    if (db) await db.query('DELETE FROM business_rules WHERE rule_key = $1', [`replenishment_policy:material:${item}`]);
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test('expenses: text, literal %, project, amount and the category names the browser matched', async () => {
    const get = await person('owner');
    const find = (search, more = {}) => get('/expenses', { search, ...more });
    const all = await find(`${tag} diesel`, { limit: 1 });
    expect([all.status, all.total, all.data.length]).toEqual([200, '3', 1]);
    expect(names(await find('50%'))).toContain(`${tag} diesel 50%`);
    expect(names(await find('50%'))).not.toContain(`${tag} diesel 500`);
    expect(names(await find(`برج ${tag}ع`)).length).toBe(2);
    expect(names(await find('1234.5'))).toContain(`${tag} diesel 50%`);
    expect(names(await find('وقود', { search_categories: "fuel,x');--" }))).toEqual(expect.arrayContaining([`${tag} diesel 50%`, `${tag} diesel 500`]));
    expect((await find("' OR 1=1 --")).data).toEqual([]);
    expect((await find('   ', { category: 'fuel' })).data.length).toBeGreaterThanOrEqual(2);
    expect(names(await find(tag, { category: 'materials' }))).toEqual([`${tag} diesel far`]);
  });

  test('a person of one project finds nothing of another', async () => {
    const buyer = await person('accountant_ap', mine);
    const expenses = await buyer('/expenses', { search: tag, project_id: mine });
    expect([expenses.status, expenses.total]).toEqual([200, '2']);
    expect(names(expenses)).not.toContain(`${tag} diesel far`);
    expect((await buyer('/expenses', { search: tag, project_id: other })).status).toBe(403);
    expect([(await buyer('/expenses', { search: tag })).total, (await buyer('/expenses')).total]).toEqual(['2', '2']);
    const lawyer = await person('contracts_manager', mine);
    expect(names(await lawyer('/legal', { search: tag, project_id: mine }), 'title')).toEqual([`${tag} a_b`, `${tag} axb`]);
    expect((await lawyer('/legal', { search: tag })).total).toBe('2');
  });

  test('legal: literal _ and the type names the browser matched', async () => {
    const get = await person('owner');
    expect(names(await get('/legal', { search: `${tag} a_b` }), 'title')).toEqual([`${tag} a_b`]);
    expect((await get('/legal', { search: 'تصريح', search_types: 'permit' })).data.length).toBeGreaterThanOrEqual(3);
    expect((await get('/legal', { search: 'تصريح' })).data).toEqual([]);
  });

  test('payroll: the month as the screen writes it, in either language', async () => {
    const get = await person('owner');
    for (const search of [`March ${year}`, `مارس ${year}`, `3/${year}`]) {
      expect((await get('/payroll', { search })).data.map((p) => p.month)).toEqual([3]);
    }
    expect((await get('/payroll', { search: tag })).total).toBe('2');
  });

  test('a replenishment policy of one item carries its name', async () => {
    const policies = await (await person('owner'))('/materials/replenishment/policies');
    expect(policies.data.find((row) => row.rule_key.endsWith(`:${item}`))).toMatchObject({ material_code: tag, material_name_en: 'Cement', material_name_ar: 'أسمنت' });
  });
});
