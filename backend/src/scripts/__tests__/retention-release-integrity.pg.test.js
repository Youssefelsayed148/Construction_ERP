// Real PostgreSQL + real app. A retention release is tied to retention a real contract or document holds, never exceeds what
// that contract still holds (also under concurrency), and is approved by someone other than its requester.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '1000';
const crypto = require('crypto');
const tokens = require('../../services/tokens');

const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('retention release integrity (real PostgreSQL, real app)', () => {
  let server; let base; let db; let maker; let checker; let scoped; let client; let project; let other;
  const tag = String(Date.now()).slice(-8);
  let seq = 0;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const RELEASES = '/api/finance-ledger/retention/releases';
  const call = async (method, path, user, body) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const makeUser = async (role, grant = role, projectId = null) => {
    seq += 1;
    const row = await one("INSERT INTO users (name, email, password, role) VALUES ($1, $2, 'x', $3) RETURNING id, token_version", [`rr-${seq}`, `rr-${seq}-${tag}@test.io`, role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [row.id, projectId, grant]);
    return { id: row.id, token: tokens.signSession({ userId: row.id, tokenVersion: row.token_version }) };
  };
  const makeProject = async () => {
    seq += 1;
    return (await one("INSERT INTO projects (name, name_en, code, status) VALUES ($1, $1, $1, 'active') RETURNING id", [`RR${tag}${seq}`])).id;
  };
  const makeContract = async (projectId) => {
    seq += 1;
    return (await one('INSERT INTO client_contracts (contract_number, project_id, client_id, original_value, revised_value, retention_percent) VALUES ($1, $2, $3, 1000, 1000, 10) RETURNING id', [`RR-CC-${tag}-${seq}`, projectId, client])).id;
  };
  // Retention is only ever held by issuing a real valuation.
  const hold = async (projectId, contractId, retention) => {
    const draft = await call('POST', '/api/finance-ledger/valuations', maker, { project_id: projectId, client_id: client, client_contract_id: contractId, gross_current_work: retention * 10, retention });
    expect(draft.status).toBe(201);
    for (const status of ['approved', 'issued']) expect((await call('POST', `/api/finance-ledger/invoices/${draft.body.data.id}/transition`, maker, { status })).status).toBe(200);
    return draft.body.data.id;
  };
  const request = (body, user = maker) => call('POST', RELEASES, user, { party_type: 'client', idempotency_key: crypto.randomUUID(), ...body });
  const approve = (id, user = checker) => call('POST', `${RELEASES}/${id}/approve`, user);

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    client = (await one('INSERT INTO clients (code, name_en, name_ar) VALUES ($1, $1, $1) RETURNING id', [`rr-${tag}`])).id;
    project = await makeProject(); other = await makeProject();
    maker = await makeUser('owner'); checker = await makeUser('owner');
    scoped = await makeUser('staff', 'finance_manager', other);
  });
  afterAll(async () => { await new Promise((resolve) => server.close(resolve)); await db.pool.end(); });

  test('a hand-written held row naming a posted invoice is refused and cannot be released', async () => {
    const p = await makeProject();
    const invoice = await hold(p, null, 10);
    for (const source_type of ['client_invoice', 'payment_certificate', 'retention_release_void']) {
      const forged = await call('POST', '/api/finance-ledger/retention', maker, { project_id: p, party_type: 'client', direction: 'held', amount: 5000, source_type, source_id: invoice });
      expect([forged.status, forged.body.error_code]).toEqual([400, 'retention_source_reserved']);
    }
    // One already in the table from before the fix is worth nothing either: the figure comes from the document.
    await db.query("INSERT INTO retention_ledger (project_id, party_type, source_type, source_id, direction, amount) VALUES ($1, 'client', 'client_invoice', $2, 'held', 5000)", [p, invoice]);
    const over = await request({ project_id: p, amount: 10.01 });
    expect([over.status, over.body.error_code, over.body.error_params.held]).toEqual([409, 'retention_release_exceeds_balance', 10]);
    expect((await request({ project_id: p, amount: 10 })).status).toBe(201);
  });

  test('a project holding no retention releases nothing', async () => {
    const none = await request({ project_id: await makeProject(), amount: 1 });
    expect([none.status, none.body.error_code]).toEqual([409, 'retention_release_exceeds_balance']);
  });

  test('each contract releases only its own retention', async () => {
    const [a, b] = [await makeContract(project), await makeContract(project)];
    const invoiceA = await hold(project, a, 100); await hold(project, b, 50);
    const unnamed = await request({ project_id: project, amount: 10 });
    expect([unnamed.status, unnamed.body.error_code]).toEqual([400, 'retention_reference_required']);
    expect(unnamed.body.error_params.references).toEqual([{ client_contract_id: a }, { client_contract_id: b }]);
    expect((await request({ project_id: project, amount: 50.01, client_contract_id: b })).body.error_code).toBe('retention_release_exceeds_balance');
    expect((await request({ project_id: project, amount: 1, client_contract_id: a, invoice_id: invoiceA })).body.error_code).toBe('retention_reference_ambiguous');
    // Another project's contract is not found, whichever project the caller names.
    const foreign = await makeContract(other); await hold(other, foreign, 70);
    expect((await request({ project_id: project, amount: 1, client_contract_id: foreign })).status).toBe(404);
    // Naming the invoice resolves to its contract.
    const released = await request({ project_id: project, amount: 100, invoice_id: invoiceA });
    expect([released.status, released.body.data.client_contract_id]).toEqual([201, a]);
    // An open request already holds its amount.
    expect((await request({ project_id: project, amount: 0.01, client_contract_id: a })).body.error_code).toBe('retention_release_exceeds_balance');
    expect((await approve(released.body.data.id)).status).toBe(200);
    expect((await request({ project_id: project, amount: 0.01, client_contract_id: a })).body.error_code).toBe('retention_release_exceeds_balance');
    expect((await request({ project_id: project, amount: 50, client_contract_id: b })).status).toBe(201);
  });

  test('the requester cannot approve; a scoped seat cannot reach another project; a rejected request frees its amount', async () => {
    const p = await makeProject(); const contract = await makeContract(p); await hold(p, contract, 20);
    const r = await request({ project_id: p, amount: 20 });
    expect(r.body.data.direction).toBe('release_requested');
    const self = await approve(r.body.data.id, maker);
    expect([self.status, self.body.error_code]).toEqual([403, 'maker_checker_violation']);
    expect([403, 404]).toContain((await approve(r.body.data.id, scoped)).status);
    expect((await one("SELECT COUNT(*)::int n FROM journal_entries WHERE reference_type = 'retention_release' AND reference_id = $1", [r.body.data.id])).n).toBe(0);
    const rejected = await call('POST', `${RELEASES}/${r.body.data.id}/void`, checker, { reason: 'wrong period' });
    expect(rejected.status).toBe(200);
    expect((await approve(r.body.data.id)).body.error_code).toBe('retention_release_not_pending');
    const again = await request({ project_id: p, amount: 20 });
    expect(again.status).toBe(201);
    expect((await approve(again.body.data.id)).body.data.direction).toBe('released');
    const audit = await one("SELECT user_id FROM activity_log WHERE entity_type = 'retention_release' AND entity_id = $1 AND action = 'approve'", [again.body.data.id]);
    expect(audit.user_id).toBe(checker.id);
  });

  test('an invoice voided after the request leaves nothing to approve', async () => {
    const p = await makeProject(); const contract = await makeContract(p); const invoice = await hold(p, contract, 20);
    const r = await request({ project_id: p, amount: 20 });
    expect((await call('DELETE', `/api/invoices/${invoice}`, maker, { reason: 'issued in error' })).status).toBe(200);
    expect((await approve(r.body.data.id)).body.error_code).toBe('retention_release_exceeds_balance');
  });

  test('concurrent requests cannot release the same retention twice, and a reused key must mean the same release', async () => {
    const p = await makeProject(); const contract = await makeContract(p); await hold(p, contract, 30);
    const results = await Promise.all(Array.from({ length: 4 }, () => request({ project_id: p, amount: 30 })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    const won = results.find((r) => r.status === 201).body.data;
    const same = { project_id: p, amount: 30, idempotency_key: won.idempotency_key };
    expect((await request(same)).status).toBe(200);
    expect((await request({ ...same, amount: 1 })).body.error_code).toBe('idempotency_key_reuse');
    expect((await request({ ...same, project_id: other })).body.error_code).toBe('idempotency_key_reuse');
    const approvals = await Promise.all([approve(won.id), approve(won.id)]);
    expect(approvals.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await one("SELECT COUNT(*)::int n FROM journal_entries WHERE reference_type = 'retention_release' AND reference_id = $1", [won.id])).n).toBe(1);
  });
});
