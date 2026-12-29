'use strict';

// Real PostgreSQL, real HTTP. Subcontractor payment certificates (draft -> certified -> paid, once), their separation
// from payment applications, the contract parties, and submitting / replacing a document.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('subcontractor certificates, contract parties, document replacement (real PostgreSQL)', () => {
  let db; let server; let base; let pA; let pB; let sub; let maker; let checker; let payer; let outsider;
  const tag = `${Date.now()}-${process.pid}`;
  let n = 0;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const makeUser = async (role, projectId = null) => {
    const user = await one('INSERT INTO users (name, email, password, role) VALUES ($1,$2,$3,$4) RETURNING id, token_version', [role, `${role}-${++n}-${tag}@test.invalid`, 'unused', role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [user.id, projectId, role]);
    return { ...user, token: tokens.signSession({ userId: user.id, tokenVersion: user.token_version }) };
  };
  const call = async (method, path, body, who = maker) => {
    const response = await fetch(`${base}/api${path}`, { method, headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const refused = async (promise) => { const { status, body } = await promise; return [status, body.error_code]; };
  const contract = async (project = pA) => (await one("INSERT INTO sub_contracts (contract_number, project_id, subcontractor_id, contract_value, status) VALUES ($1,$2,$3,10000,'active') RETURNING id", [`SCT-${tag}-${++n}`, project, sub])).id;
  const create = (id, extra = {}, who = maker) => call('POST', '/subcontractors/certificates', { sub_contract_id: id, period_from: '2026-10-01', period_to: '2026-10-31', work_value: 1000, ...extra }, who);
  const move = (id, status, who = status === 'paid' ? payer : checker) => call('PUT', `/subcontractors/certificates/${id}`, { status }, who);

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    pA = (await one("INSERT INTO projects (name, code) VALUES ('certs A', $1) RETURNING id", [`CA${tag}`])).id;
    pB = (await one("INSERT INTO projects (name, code) VALUES ('certs B', $1) RETURNING id", [`CB${tag}`])).id;
    sub = (await one("INSERT INTO subcontractors (name) VALUES ('Blocks') RETURNING id")).id;
    maker = await makeUser('project_manager', pA);
    checker = await makeUser('commercial_manager');
    payer = await makeUser('finance_manager');
    outsider = await makeUser('project_manager', pB);
  });
  afterAll(async () => { if (server) await new Promise((resolve) => server.close(resolve)); if (db) await db.pool.end(); });

  test('a certificate is certified by another person and paid once, with one payment event and an audit row each', async () => {
    const id = await contract();
    const made = await create(id, { retention_deduction: 100.1, penalties: 0.2 });
    expect([made.status, made.body.data.net_payable, made.body.data.created_by]).toEqual([201, '899.70', maker.id]);
    const cert = made.body.data;
    expect(await refused(move(cert.id, 'paid'))).toEqual([409, 'sub_certificate_invalid_step']);
    expect(await refused(move(cert.id, 'certified', maker))).toEqual([403, 'maker_checker_violation']);
    expect(await refused(move(cert.id, 'draft'))).toEqual([400, 'validation_error']);
    expect((await move(cert.id, 'certified')).body.data).toMatchObject({ status: 'certified', certified_by: checker.id, paid_at: null });
    expect(await refused(move(cert.id, 'certified'))).toEqual([409, 'sub_certificate_invalid_step']);
    // Two clicks at the same time pay once.
    const both = await Promise.all([move(cert.id, 'paid'), move(cert.id, 'paid')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const events = (await db.query("SELECT payload FROM event_log WHERE event_type = 'sub_payment.paid' AND entity_id = $1", [cert.id])).rows;
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({ project_id: pA, sub_contract_id: id });
    const audit = (await db.query("SELECT project_id FROM audit_events WHERE entity = 'sub_payment_certificate' AND entity_id = $1", [cert.id])).rows;
    expect(audit.map((row) => row.project_id)).toEqual([pA, pA, pA]);
  });

  test('what was already paid is deducted, and cannot be paid again through a stale certificate', async () => {
    const id = await contract();
    const [first, stale] = [(await create(id)).body.data, (await create(id, { work_value: 3000 })).body.data];
    for (const row of [first, stale]) await move(row.id, 'certified');
    expect((await move(first.id, 'paid')).status).toBe(200);
    expect(await refused(move(stale.id, 'paid'))).toEqual([409, 'sub_certificate_previous_paid_too_low']);
    expect((await call('GET', `/subcontractors/certificates/${id}`)).body).toMatchObject({ paid_to_date: '1000.00' });
    expect(await refused(create(id, { work_value: 3000, previous_paid: 0 }))).toEqual([409, 'sub_certificate_previous_paid_too_low']);
    const next = (await create(id, { work_value: 3000 })).body.data;
    expect([next.previous_paid, next.net_payable]).toEqual(['1000.00', '2000.00']);
    await move(next.id, 'certified');
    expect((await move(next.id, 'paid')).status).toBe(200);
    expect((await call('GET', `/subcontractors/certificates/${id}`)).body.paid_to_date).toBe('3000.00');
  });

  test('refuses a wrong period, a net that is not positive, an unknown record and another project', async () => {
    const id = await contract();
    expect(await refused(create(id, { period_to: '2026-09-30' }))).toEqual([400, 'sub_certificate_period_invalid']);
    expect(await refused(create(id, { penalties: 1000 }))).toEqual([400, 'certificate_net_non_positive']);
    expect(await refused(create(id, { work_value: -5 }))).toEqual([400, 'validation_error']);
    expect((await create(id, {}, outsider)).status).toBe(403);
    const cert = (await create(id)).body.data;
    expect((await move(cert.id, 'certified', outsider)).status).toBe(403);
    expect((await call('GET', `/subcontractors/certificates/${id}`, undefined, outsider)).status).toBe(403);
    expect((await one('SELECT status FROM sub_payment_certificates WHERE id = $1', [cert.id])).status).toBe('draft');
  });

  test('an unpaid certificate is cancelled with a reason, once, and reopens payment applications', async () => {
    const { assertNotOnSimpleCertificates } = require('../../services/subCertificates');
    const id = await contract();
    const cert = (await create(id)).body.data;
    const cancel = (certId, reason, who = checker) => call('PUT', `/subcontractors/certificates/${certId}/cancel`, { reason }, who);
    await move(cert.id, 'certified');
    expect(await refused(cancel(cert.id, ' '))).toEqual([400, 'validation_error']);
    expect((await cancel(cert.id, 'x', outsider)).status).toBe(403);
    expect((await cancel(cert.id, 'wrong amount')).body.data).toMatchObject({ status: 'cancelled', cancelled_by: checker.id, cancel_reason: 'wrong amount' });
    expect(await refused(cancel(cert.id, 'again'))).toEqual([409, 'sub_certificate_not_cancellable']);
    expect(await refused(move(cert.id, 'paid'))).toEqual([409, 'sub_certificate_invalid_step']);
    await db.transaction((client) => assertNotOnSimpleCertificates(client.query.bind(client), id));
    const paid = (await create(id)).body.data;
    await move(paid.id, 'certified'); await move(paid.id, 'paid');
    expect(await refused(cancel(paid.id, 'late'))).toEqual([409, 'sub_certificate_not_cancellable']);
    const audit = await one("SELECT project_id, action FROM audit_events WHERE entity = 'sub_payment_certificate' AND entity_id = $1 ORDER BY id DESC LIMIT 1", [cert.id]);
    expect(audit).toEqual({ project_id: pA, action: 'cancel' });
  });

  test('the finance manager records the payment and nothing else', async () => {
    const finance = await makeUser('finance_manager');
    const cert = (await create(await contract())).body.data;
    expect((await move(cert.id, 'certified', finance)).status).toBe(403);
    await move(cert.id, 'certified');
    expect((await call('PUT', `/subcontractors/certificates/${cert.id}/cancel`, { reason: 'x' }, finance)).status).toBe(403);
    // Two people: whoever certified it may not also record the payment.
    expect(await refused(move(cert.id, 'paid', checker))).toEqual([403, 'sub_certificate_same_person']);
    expect((await move(cert.id, 'paid', finance)).body.data).toMatchObject({ status: 'paid', certified_by: checker.id });
  });

  test('one subcontract is booked by one of the two certificate routes only', async () => {
    const { assertNotOnSimpleCertificates } = require('../../services/subCertificates');
    const guard = (id) => db.transaction((client) => assertNotOnSimpleCertificates(client.query.bind(client), id)).then(() => null, (e) => e.error_code);
    const id = await contract();
    const cert = (await create(id)).body.data;
    expect(await guard(id)).toBeNull(); // a draft booked nothing
    const other = await one("INSERT INTO payment_certificates (certificate_number, party_type, project_id, sub_contract_id, status, net_certificate) VALUES ($1,'subcontractor',$2,$3,'certified',500) RETURNING id", [`PC-${tag}-${++n}`, pA, id]);
    expect(await refused(create(id))).toEqual([409, 'sub_contract_uses_applications']);
    expect(await refused(move(cert.id, 'certified'))).toEqual([409, 'sub_contract_uses_applications']);
    await db.query("UPDATE payment_certificates SET status = 'void' WHERE id = $1", [other.id]);
    expect((await move(cert.id, 'certified')).status).toBe(200);
    expect(await guard(id)).toBe('sub_contract_uses_certificates');
  });

  test('a contract party names an organization or a name, in a known role', async () => {
    const id = await contract();
    const org = (await one("INSERT INTO organizations (code, name_en, name_ar, org_type) VALUES ($1,$1,$1,'consultant') RETURNING id", [`cp-${tag}`])).id;
    const add = (body) => call('POST', `/commercial/subcontracts/${id}/parties`, body);
    expect(await refused(add({ party_role: 'boss', name_en: 'X' }))).toEqual([400, 'validation_error']);
    expect(await refused(add({ party_role: 'engineer', name_en: ' ' }))).toEqual([400, 'contract_party_name_required']);
    expect((await add({ party_role: 'engineer', name_en: '', name_ar: 'مكتب' })).status).toBe(201);
    await add({ party_role: 'engineer', organization_id: org });
    const guarantor = (await add({ party_role: 'guarantor', organization_id: org })).body.data;
    expect(await refused(call('PUT', `/commercial/parties/${guarantor.id}`, { party_role: 'engineer' }))).toEqual([409, 'contract_party_duplicate']);
    expect((await call('PUT', `/commercial/parties/${guarantor.id}`, { share_pct: 40 }, outsider)).status).toBe(403);
  });

  test('a document is submitted once and replaced only by a valid document of its own project', async () => {
    const doc = async (project = pA, status = 'draft') => (await one("INSERT INTO project_documents (project_id, title, document_type, status, file_url, uploaded_by) VALUES ($1,'Plan','drawing',$2,'/uploads/x.pdf',$3) RETURNING id", [project, status, checker.id])).id;
    const replace = (id, by) => call('POST', `/docs/documents/${id}/supersede`, { replacement_document_id: by });
    const [old, next, foreign, draft, approved] = [await doc(), await doc(), await doc(pB), await doc(), await doc(pA, 'approved')];
    expect((await call('POST', `/docs/documents/${old}/submit`, {})).body.data.status).toBe('submitted');
    expect(await refused(call('POST', `/docs/documents/${old}/submit`, {}))).toEqual([409, 'document_cannot_be_submitted']);
    expect(await refused(replace(old, old))).toEqual([400, 'document_replacement_same']);
    expect(await refused(replace(old, foreign))).toEqual([400, 'document_replacement_not_found']);
    expect(await refused(replace(approved, draft))).toEqual([409, 'document_replacement_not_approved']);
    expect((await replace(old, next)).body.data).toMatchObject({ doc_status: 'superseded', superseded_by_doc_id: next });
    expect(await refused(replace(old, next))).toEqual([409, 'document_superseded']);
    expect(await refused(replace(next, old))).toEqual([409, 'document_replacement_withdrawn']);
    expect(await refused(call('POST', `/docs/documents/${old}/submit`, {}))).toEqual([409, 'document_superseded']);
    expect(await refused(call('POST', `/docs/documents/${old}/approve`, {}))).toEqual([409, 'document_superseded']);
    const listed = (await call('GET', `/docs/documents?project_id=${pA}&limit=200`)).body.data.find((row) => row.id === old);
    expect(listed.superseded_by_title).toBe('Plan');
  });
});
