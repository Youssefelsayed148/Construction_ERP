// Owner approvals of 2026-12-28: site managers attach photos (migration 0099); people who run projects choose the
// manager and team from names and job titles, never from the HR records.
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('photo upload and the list of people to choose from', () => {
  let db; let server; let base; let project;
  const tag = `G${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  async function person(role, projectId = project) {
    const user = await one("INSERT INTO users (name,email,password,role) VALUES ($1,$2,'unused',$1) RETURNING id,token_version", [role, `${tag}-${role}-${Math.random()}@test.invalid`]);
    await db.query('INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,$2,id FROM roles WHERE key=$3', [user.id, projectId, role]);
    const Authorization = `Bearer ${tokens.signSession({ userId: user.id, tokenVersion: user.token_version })}`;
    return async (path, options = {}) => {
      const res = await fetch(`${base}/api${path}`, { ...options, headers: { Authorization } });
      return { status: res.status, body: await res.json() };
    };
  }

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    project = (await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [tag])).id;
    await db.query(`INSERT INTO employees (code,name,name_en,designation,phone,national_id,salary,bank_account,status,is_manager) VALUES
      ($1||'1',$1||' Mona',$1||' Mona','Engineer','0100','299',9000,'EG1','active',true),
      ($1||'2',$1||' Omar',$1||' Omar','Foreman','0101','298',5000,'EG2','active',false),
      ($1||'3',$1||' Left',$1||' Left','Clerk','0102','297',4000,'EG3','terminated',true)`, [tag]);
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 60000);
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test.each(['project_manager', 'projects_director', 'coo', 'owner_ceo'])('%s chooses from active people: names and job titles only', async (role) => {
    const call = await person(role, role === 'project_manager' ? project : null);
    const all = await call(`/projects/assignable-people?search=${tag}`);
    expect(all.status).toBe(200);
    expect(all.body.data.map((row) => row.name)).toEqual([`${tag} Mona`, `${tag} Omar`]);
    all.body.data.forEach((row) => expect(Object.keys(row).sort()).toEqual(['designation', 'id', 'name', 'name_ar', 'name_en']));
    expect((await call(`/projects/assignable-people?search=${tag}&is_manager=true`)).body.data.map((row) => row.name)).toEqual([`${tag} Mona`]);
  });

  test.each(['project_manager', 'projects_director'])('%s still cannot read the HR records', async (role) => {
    expect((await (await person(role))('/hr/employees')).status).toBe(403);
  });

  test.each(['site_engineer', 'storekeeper', 'client_representative'])('%s does not get the list', async (role) => {
    expect((await (await person(role))('/projects/assignable-people')).status).toBe(403);
  });

  test('the wizard gives a chosen employee their seat without being told their email', async () => {
    const email = `${tag}-mona@test.invalid`;
    const user = await one("INSERT INTO users (name,email,password,role) VALUES ('Mona',$1,'unused','site_engineer') RETURNING id", [email]);
    const employee = await one('UPDATE employees SET email = $1 WHERE code = $2 RETURNING id', [email.toUpperCase(), `${tag}1`]);
    const { provisionRoleAssignments } = require('../../services/projectProvisioning');
    const other = await one("INSERT INTO projects (name,code,status) VALUES ($1,$1,'active') RETURNING id", [`${tag}-W`]);
    const seated = await db.transaction((client) => provisionRoleAssignments(client, other, [{ employee_id: employee.id, role: 'site_engineer' }], user.id));
    expect(seated).toBe(1);
    expect((await one('SELECT r.key FROM user_project_roles u JOIN roles r ON r.id = u.role_id WHERE u.user_id = $1 AND u.project_id = $2', [user.id, other.id])).key).toBe('site_engineer');
  });

  test.each([['site_manager', 201], ['construction_manager', 201], ['storekeeper', 403]])('%s uploading a photo gets %i', async (role, expected) => {
    const body = new FormData();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    body.append('files', new Blob([png], { type: 'image/png' }), 'site.png');
    const res = await (await person(role))('/documents/upload', { method: 'POST', body });
    expect(res.status).toBe(expected);
    if (expected === 201) require('fs').unlinkSync(require('path').join(__dirname, '../../..', res.body.data[0].file_url));
  });
});
