// Real PostgreSQL. Expiry reminders of guarantees and insurances, and the guards of the finance actions the project
// workbench offers (whose project a contract belongs to, what a voided credit note leaves on the invoice).
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const tokens = require('../../services/tokens');

(process.env.TEST_PG === '1' ? describe : describe.skip)('commercial expiry reminders and finance guards (real PostgreSQL)', () => {
  let db; let server; let base; let sweep; let finance; let pA; let pB; let contractA; let contractB; let subB;
  const tag = String(Date.now()).slice(-8);
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const tx = (fn) => db.transaction((c) => fn(c.query.bind(c)));
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const people = {};
  const person = async (key, role, projectId, active = true) => {
    const row = await one("INSERT INTO users (name, email, password, role, is_active) VALUES ($1, $2, 'x', 'staff', $3) RETURNING id, token_version", [`exp ${key}`, `exp-${key}-${tag}@test.io`, active]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, projectId, role]);
    people[key] = { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const call = async (method, path, who, body) => {
    const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${people[who].token}` }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const inbox = async (who, type, id) => (await db.query('SELECT title FROM notifications WHERE user_id = $1 AND entity_type = $2 AND entity_id = $3 ORDER BY id', [people[who].id, type, id])).rows.map((r) => r.title);

  beforeAll(async () => {
    const { app } = require('../../../server');
    db = require('../../config/database');
    sweep = require('../../services/commercialExpiry').runCommercialExpirySweep;
    finance = require('../../services/financeEngine');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    const project = async (s) => (await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $2, 'active') RETURNING id", [`exp ${s}`, `EX${tag}${s}`])).id;
    pA = await project('A'); pB = await project('B');
    const contract = async (s, p) => (await one('INSERT INTO client_contracts (contract_number, project_id, original_value, revised_value) VALUES ($1, $2, 1000, 1000) RETURNING id', [`EXP-${s}-${tag}`, p])).id;
    contractA = await contract('A', pA); contractB = await contract('B', pB);
    const sub = (await one('INSERT INTO subcontractors (name, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`exp-sub-${tag}`])).id;
    subB = (await one("INSERT INTO sub_contracts (contract_number, project_id, subcontractor_id, contract_value, status) VALUES ($1, $2, $3, 1000, 'active') RETURNING id", [`EXP-S-${tag}`, pB, sub])).id;
    await person('contracts', 'contracts_manager', pA);
    await person('contractsB', 'contracts_manager', pB);
    await person('company', 'commercial_manager', null);
    await person('site', 'site_engineer', pA);
    await person('left', 'contracts_manager', pA, false);
    await person('coo', 'coo', null);
    await person('ar', 'accountant_ar', null);
  }, 60000);
  afterAll(async () => { await new Promise((resolve) => { server.close(resolve); }); });

  test('each person with commercial rights on the project is told once per stage, and a renewed date starts again', async () => {
    const guarantee = (await call('POST', '/api/commercial/guarantees', 'company', { guarantee_type: 'performance', project_id: pA, amount: 10, issued_on: day(-90), expires_on: day(20) })).body.data;
    const later = (await call('POST', '/api/commercial/guarantees', 'company', { guarantee_type: 'bid', project_id: pA, amount: 10, expires_on: day(45) })).body.data;
    const insurance = (await call('POST', '/api/commercial/insurances', 'company', { insurance_type: 'other', project_id: pA, policy_number: 'P1', coverage_amount: 10, start_date: day(-90), expiry_date: day(6) })).body.data;
    await sweep(db.query); await Promise.all([sweep(db.query), sweep(db.query)]);
    expect(await inbox('contracts', 'guarantee', guarantee.id)).toEqual([`Guarantee ${guarantee.guarantee_number} expires in 20 days`]);
    expect(await inbox('company', 'insurance', insurance.id)).toEqual([`Insurance ${insurance.insurance_number} expires in 6 days`]);
    expect(await inbox('contracts', 'guarantee', later.id)).toEqual([]);
    for (const who of ['contractsB', 'site', 'left', 'ar']) expect(await inbox(who, 'guarantee', guarantee.id)).toEqual([]);

    const move = async (offset) => { await db.query('UPDATE guarantees SET expires_on = $2 WHERE id = $1', [guarantee.id, day(offset)]); await sweep(db.query); };
    await move(20); expect(await inbox('contracts', 'guarantee', guarantee.id)).toHaveLength(1);
    await move(0); await sweep(db.query);
    expect((await inbox('contracts', 'guarantee', guarantee.id)).slice(1)).toEqual([`Guarantee ${guarantee.guarantee_number} expires today`]);
    await move(25); expect(await inbox('contracts', 'guarantee', guarantee.id)).toHaveLength(3);
    await call('POST', `/api/commercial/guarantees/${guarantee.id}/close`, 'company', { status: 'released', reason: 'returned to the bank' });
    await move(-1); expect(await inbox('contracts', 'guarantee', guarantee.id)).toHaveLength(3); // closed: no more reminders

    const channels = (await db.query("SELECT DISTINCT channel FROM notification_deliveries WHERE event_type IN ('guarantee.expiring', 'insurance.expiring')")).rows;
    expect(channels).toEqual([{ channel: 'in_app' }]);
    const link = (await call('GET', '/api/notifications', 'contracts')).body.data.find((row) => row.entity_type === 'insurance').link;
    expect(link).toBe(`/projects/${pA}/operations?tab=guarantees&section=insurances&item=${insurance.id}`);
  });

  test('a seat on one project cannot record a guarantee or insurance on the contract of another', async () => {
    const guarantee = { guarantee_type: 'bid', amount: 10, expires_on: day(60) };
    const insurance = { insurance_type: 'other', policy_number: 'P2', coverage_amount: 10, expiry_date: day(60) };
    expect((await call('POST', '/api/commercial/guarantees', 'contracts', { ...guarantee, client_contract_id: contractB })).status).toBe(403);
    expect((await call('POST', '/api/commercial/insurances', 'contracts', { ...insurance, sub_contract_id: subB })).status).toBe(403);
    expect(Number((await one('SELECT (SELECT COUNT(*) FROM guarantees WHERE project_id = $1) + (SELECT COUNT(*) FROM insurances WHERE project_id = $1) AS n', [pB])).n)).toBe(0);
    expect((await call('POST', '/api/commercial/guarantees', 'contracts', { ...guarantee, project_id: pA, client_contract_id: contractA })).status).toBe(201);
  });

  test('voiding a credit note that had settled a part-paid invoice puts the balance back on the invoice', async () => {
    const client = (await one('INSERT INTO clients (code, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`exp-cl-${tag}`])).id;
    const invoice = await tx(async (q) => {
      const row = await finance.createInvoiceRecord(q, { project_id: pA, client_id: client, amount: 1000, net_amount: 1000, issue_date: '2026-04-01', due_date: day(60), status: 'draft', created_by: people.company.id }, { actor_id: people.company.id });
      await finance.transitionInvoice(q, row.id, 'approved', people.coo);
      return finance.transitionInvoice(q, row.id, 'issued', people.coo);
    });
    expect((await call('POST', '/api/payments', 'ar', { project_id: pA, client_id: client, invoice_id: invoice.id, amount: 600, payment_date: '2026-04-20' })).status).toBe(201);
    const note = (await call('POST', '/api/finance-ledger/credit-notes', 'ar', { party_type: 'client', invoice_id: invoice.id, amount: 400, reason: 'agreed reduction' })).body.data;
    expect((await call('POST', `/api/finance-ledger/credit-notes/${note.id}/issue`, 'coo')).status).toBe(200);
    expect((await one('SELECT status FROM invoices WHERE id = $1', [invoice.id])).status).toBe('paid');
    expect((await call('POST', `/api/finance-ledger/credit-notes/${note.id}/void`, 'coo', { reason: 'raised by mistake' })).status).toBe(200);
    expect((await one('SELECT status FROM invoices WHERE id = $1', [invoice.id])).status).toBe('partially_paid');
    expect((await finance.invoiceOutstanding(db.query, invoice.id)).outstanding).toBe(400);
  });
});
