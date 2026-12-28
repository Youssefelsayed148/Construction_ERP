// Real PostgreSQL + real app. The screens send a field the user left blank as '' or null. These routes refused the
// whole form for it (or stored nothing the user chose), so a record could not be saved unless every optional field
// was filled. Bodies below are what HR.js, WorkOrders.js and BOQ.js send.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
process.env.V1_RATE_LIMIT_PER_MIN = '100000';
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('optional form fields left blank (real PostgreSQL, real app)', () => {
  let server; let base; let db; let owner;
  const tag = String(Date.now()).slice(-7);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const call = async (method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json', Connection: 'close' }, body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  beforeAll(async () => {
    const { app } = require('../../../server');
    db = require('../../config/database');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ('blank-owner', $1, 'x', 'owner') RETURNING id, token_version", [`blank-${tag}@test.io`]);
    await db.query("INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, NULL, id FROM roles WHERE key = 'owner'", [row.id]);
    owner = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  });
  afterAll(async () => {
    await db.query('DELETE FROM user_project_roles WHERE user_id = $1', [owner.id]);
    await db.query('UPDATE users SET is_active = false WHERE id = $1', [owner.id]);
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections?.(); });
    await db.pool.end();
  });

  const employee = (extra) => ({
    name_en: `Blank ${tag}`, name_ar: `فارغ ${tag}`, department: '', designation: '', email: '', phone: '',
    salary: null, hire_date: '', status: 'active', is_manager: false, ...extra,
  });

  test('an employee is created and edited without salary and hire date, and keeps the status chosen', async () => {
    const created = await call('POST', '/api/hr/employees', employee({ status: 'on_leave' }));
    expect(created).toMatchObject({ status: 201, body: { data: { status: 'on_leave', hire_date: null } } });
    expect(Number(created.body.data.salary)).toBe(0);

    const { id } = created.body.data;
    await call('PUT', `/api/hr/employees/${id}`, employee({ salary: 9000, hire_date: '2026-01-05' }));
    const cleared = await call('PUT', `/api/hr/employees/${id}`, employee());
    expect(cleared).toMatchObject({ status: 200, body: { data: { status: 'active', hire_date: null } } });
    expect(Number(cleared.body.data.salary)).toBe(0);
  });

  test('attendance is recorded without check-in and check-out times', async () => {
    const { body: { data: { id } } } = await call('POST', '/api/hr/employees', employee({ salary: 1 }));
    const absent = await call('POST', '/api/hr/attendance', { employee_id: String(id), date: '2026-03-02', status: 'absent', check_in: '', check_out: '', notes: '' });
    expect(absent).toMatchObject({ status: 201, body: { data: { status: 'absent', check_in: null, check_out: null } } });
  });

  test('a labourer is created and edited without a daily rate', async () => {
    const form = { full_name: `Labourer ${tag}`, skill_category: 'general', phone: '', is_active: true, daily_rate: null };
    const created = await call('POST', '/api/hr/laborers', form);
    expect(created.status).toBe(201);
    expect((await call('PUT', `/api/hr/laborers/${created.body.data.id}`, form)).status).toBe(200);
  });

  test('work-order material and equipment lines are saved with blank quantities, warehouse and cost', async () => {
    const project = await one("INSERT INTO projects (code, name) VALUES ($1, 'Blank fields') RETURNING id", [`BLK-${tag}`]);
    const order = await call('POST', '/api/work-orders', {
      project_id: project.id, title_en: '', title_ar: 'أمر', phase_id: null, boq_section_id: null, planned_start_date: null, planned_end_date: null, assigned_to: null, description: '', notes: '',
    });
    expect(order.status).toBe(201);
    const item = await one("INSERT INTO item_master (code, category, unit, name_en, name_ar) VALUES ($1, 'consumable', 'piece', 'Blank item', 'صنف') RETURNING id", [`BLK-${tag}`]);
    const material = await call('POST', `/api/work-orders/${order.body.data.id}/materials`, { item_id: item.id, planned_quantity: 5, actual_quantity: null, warehouse_id: null });
    expect(material.status).toBe(201);
    const asset = await one("INSERT INTO assets (code, name, category, equipment_type) VALUES ($1, 'Blank asset', 'tool', 'owned') RETURNING id", [`BLK-${tag}`]);
    const equipment = await call('POST', `/api/work-orders/${order.body.data.id}/equipment`, { equipment_id: asset.id, hours: 2, hourly_cost: null, work_date: '2026-03-02' });
    expect(equipment.status).toBe(201);
  });
});
