// The project report PDF in the reader's language.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');
const htmlPdf = require('../../utils/htmlPdf');
const arabic = require('../../utils/projectReportArabic');
const reports = require('../../../../frontend/src/locales/ar/reports.json');
const enums = require('../../../../frontend/src/locales/ar/enums.json');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('project report PDF', () => {
  let db; let server; let base; let project; let printed;
  const tag = `R${Date.now().toString(36)}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  async function person(role) {
    const user = await one("INSERT INTO users (name,email,password,role) VALUES ($1,$2,'unused',$1) RETURNING id,token_version", [role, `${tag}-${role}@test.invalid`]);
    await db.query('INSERT INTO user_project_roles (user_id,project_id,role_id) SELECT $1,$2,id FROM roles WHERE key=$3', [user.id, project, role]);
    const Authorization = `Bearer ${tokens.signSession({ userId: user.id, tokenVersion: user.token_version })}`;
    return (query = '') => fetch(`${base}/api/reports/project-report/${project}/pdf${query}`, { headers: { Authorization } });
  }

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    project = (await one("INSERT INTO projects (name,name_en,name_ar,code,status,contract_value) VALUES ($1,'Nile tower','برج النيل',$1,'on_hold',1250000) RETURNING id", [tag])).id;
    printed = jest.spyOn(htmlPdf, 'renderHtmlPdf').mockResolvedValue(Buffer.from('%PDF-arabic'));
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }, 60000);
  beforeEach(() => printed.mockClear());
  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) await db.pool.end();
  });

  test('the Arabic words are the ones of the Reports screen', () => {
    expect(arabic.SECTIONS).toEqual(reports.sections);
    expect(arabic.LINES).toEqual(reports.lines);
    expect(Object.values(arabic.PROJECT_STATUS)).toEqual(['planning', 'active', 'onHold', 'completed', 'closed'].map((key) => enums.status[key]));
  });

  test('Arabic on request: every heading and line translated, money only for who may see it', async () => {
    const rowsFor = async (role) => {
      const res = await (await person(role))('?lang=ar');
      expect([res.status, res.headers.get('content-type')]).toEqual([200, 'application/pdf']);
      return printed.mock.calls.at(-1)[0];
    };
    const spec = await rowsFor('owner');
    expect(spec).toMatchObject({ locale: 'ar', docType: 'تقرير المشروع — برج النيل' });
    expect(spec.rows.length).toBeGreaterThanOrEqual(19);
    expect(spec.rows[0]).toEqual(['الملخص التنفيذي', 'الحالة: معلق | نسبة الإنجاز: ٠% | قيمة العقد: ١٬٢٥٠٬٠٠٠']);
    expect(JSON.stringify(spec.rows)).not.toMatch(/[A-Za-z{}]/);
    expect(JSON.stringify((await rowsFor('hse_manager')).rows)).not.toContain('قيمة العقد');
  });

  test('English stays the default', async () => {
    const res = await (await person('coo'))();
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    expect(printed).not.toHaveBeenCalled();
  });
});
