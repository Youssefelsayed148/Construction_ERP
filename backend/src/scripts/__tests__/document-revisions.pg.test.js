'use strict';

// Real PostgreSQL, real HTTP. A new revision of an approved document waits for its own approval: until then everybody keeps
// getting the approved file, the pending one is listed and opened explicitly, and the old revision stays as history.
process.env.AUTH_RATE_LIMIT_PER_15_MIN = '100000';
const tokens = require('../../services/tokens');
const { canAccessMedia } = require('../../services/mediaAccess');
const describePg = process.env.TEST_PG === '1' ? describe : describe.skip;

describePg('controlled document revisions (real PostgreSQL)', () => {
  let db; let server; let base; let project; let otherProject; let controller; let engineer; let outsider; let client;
  const tag = `${Date.now()}-${process.pid}`;
  const one = async (sql, params) => (await db.query(sql, params)).rows[0];
  const makeUser = async (name, role, projectId = null) => {
    const user = await one('INSERT INTO users (name, email, password, role) VALUES ($1,$2,$3,$4) RETURNING id, role, token_version', [name, `${name}-${tag}@test.invalid`, 'unused', role]);
    await db.query('INSERT INTO user_project_roles (user_id, project_id, role_id) SELECT $1, $2, id FROM roles WHERE key = $3', [user.id, projectId, role]);
    return { ...user, token: tokens.signSession({ userId: user.id, tokenVersion: user.token_version }) };
  };
  const call = async (method, path, body, who = controller) => {
    const response = await fetch(`${base}/api/docs${path}`, { method, headers: { Authorization: `Bearer ${who.token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  let n = 0;
  const file = (label) => `${label}-${tag.replace('-', '_')}-${++n}.pdf`;
  const create = async (name) => (await call('POST', '/documents', { project_id: project.id, title: 'Plan', file_url: `/uploads/${name}`, portal_visibility: 'client', confidentiality: 'public' })).body.data.id;
  const upload = (id, name) => call('POST', `/documents/${id}/versions`, { file_url: `/uploads/${name}`, file_type: 'pdf', file_size_bytes: 99 });
  const decide = (id, action) => call('POST', `/documents/${id}/${action}`, {});
  const listed = async (id, who) => (await call('GET', `/documents?project_id=${project.id}&limit=200`, undefined, who)).body.data.find((d) => d.id === id);
  const versions = async (id) => Object.fromEntries((await call('GET', `/documents/${id}`)).body.data.versions.map((v) => [v.version_no, v]));
  const clientSees = (name) => canAccessMedia(db.query, client, name);
  const clientList = async () => (await require('../../services/clientEngine').clientDashboard(db.query, client, { preview_project_id: project.id })).owner_documents.items.map((d) => d.file_url);

  beforeAll(async () => {
    db = require('../../config/database');
    const { app } = require('../../../server');
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
    project = await one("INSERT INTO projects (name, code) VALUES ('doc-rev', $1) RETURNING id", [`DR${tag}`]);
    otherProject = await one("INSERT INTO projects (name, code) VALUES ('doc-rev-b', $1) RETURNING id", [`DS${tag}`]);
    controller = await makeUser('controller', 'owner');
    engineer = await makeUser('engineer', 'site_engineer', project.id);
    outsider = await makeUser('outsider', 'site_engineer', otherProject.id);
    client = await makeUser('client', 'client', project.id);
    jest.spyOn(require('../../services/clientEngine'), 'resolveClientProjects').mockResolvedValue([project.id]);
  });
  afterAll(async () => { jest.restoreAllMocks(); if (server) await new Promise((resolve) => server.close(resolve)); if (db) await db.pool.end(); });

  test('an approved document keeps serving the approved file until its new revision is approved', async () => {
    const [v1, v2] = [file('a'), file('b')];
    const id = await create(v1);
    await decide(id, 'approve');
    expect(await clientSees(v1)).toBe(true);

    const uploaded = await upload(id, v2);
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.data).toMatchObject({ status: 'draft', file_url: `/uploads/${v1}`, version: 2 });
    expect(await listed(id, engineer)).toMatchObject({ status: 'draft', file_url: `/uploads/${v1}`, approved_version_no: 1, pending_version_no: 2, pending_file_url: `/uploads/${v2}` });
    let rows = await versions(id);
    expect([rows[1].status, rows[1].is_current, rows[2].status, rows[2].is_current]).toEqual(['current', false, 'current', true]);
    expect((await call('GET', `/documents/${id}/revisions`)).body.data).toMatchObject({ current_revision_id: rows[2].id, approved_revision_id: rows[1].id });

    // Outside: only the approved file. Inside: both, by the document permission of the project.
    expect([await clientSees(v1), await clientSees(v2)]).toEqual([true, false]);
    expect([await canAccessMedia(db.query, engineer, v1), await canAccessMedia(db.query, engineer, v2)]).toEqual([true, true]);
    expect(await canAccessMedia(db.query, outsider, v2)).toBe(false);

    expect((await decide(id, 'approve')).body.data).toMatchObject({ status: 'approved', file_url: `/uploads/${v2}`, approved_version_id: null, file_size_bytes: '99' });
    rows = await versions(id);
    expect(rows[1]).toMatchObject({ status: 'superseded', is_current: false, superseded_by_version_id: rows[2].id });
    expect(rows[1].superseded_at).not.toBeNull();
    expect([await clientSees(v1), await clientSees(v2)]).toEqual([false, true]);
    expect(await canAccessMedia(db.query, engineer, v1)).toBe(true); // history stays readable
    expect((await listed(id)).pending_file_url).toBeNull();
  });

  test('a rejected or replaced pending revision leaves the approved one in force', async () => {
    const [v1, v2, v3] = [file('a'), file('b'), file('c')];
    const id = await create(v1);
    await decide(id, 'approve');
    await upload(id, v2);
    expect((await call('POST', `/documents/${id}/submit`, {})).status).toBe(200);
    expect((await decide(id, 'reject')).body.data).toMatchObject({ status: 'rejected', file_url: `/uploads/${v1}` });
    expect(await clientSees(v1)).toBe(true);
    expect((await upload(id, v3)).body.data).toMatchObject({ status: 'draft', file_url: `/uploads/${v1}` });
    const rows = await versions(id);
    expect([rows[1].status, rows[2].status, rows[3].status]).toEqual(['current', 'superseded', 'current']);
    expect((await decide(id, 'approve')).body.data.file_url).toBe(`/uploads/${v3}`);
    expect((await versions(id))[1].status).toBe('superseded');
  });

  test('a document never approved simply moves to its latest file, and nobody outside sees it', async () => {
    const [v1, v2] = [file('a'), file('b')];
    const id = await create(v1);
    expect((await upload(id, v2)).body.data).toMatchObject({ status: 'draft', file_url: `/uploads/${v2}`, approved_version_id: null });
    expect((await versions(id))[1].status).toBe('superseded');
    expect([await clientSees(v1), await clientSees(v2)]).toEqual([false, false]);
  });

  test('a single-revision document behaves as before, and archiving withdraws a document with a pending revision', async () => {
    const [v1, v2] = [file('a'), file('b')];
    const id = await create(v1);
    expect((await decide(id, 'approve')).body.data).toMatchObject({ status: 'approved', file_url: `/uploads/${v1}`, version: 1 });
    expect((await versions(id))[1]).toMatchObject({ status: 'current', is_current: true, superseded_at: null });
    await upload(id, v2);
    expect((await call('PUT', `/documents/${id}`, { status: 'review' })).status).toBe(200);
    expect(await clientSees(v1)).toBe(true);
    await call('PUT', `/documents/${id}`, { status: 'archived' });
    expect(await clientSees(v1)).toBe(false);
  });

  test('an approved document without version rows keeps its approved file too', async () => {
    const [v1, v2] = [file('a'), file('b')];
    const { id } = await one("INSERT INTO project_documents (project_id, title, document_type, status, file_url) VALUES ($1,'Old','drawing','approved',$2) RETURNING id", [project.id, `/uploads/${v1}`]);
    expect((await upload(id, v2)).body.data).toMatchObject({ status: 'draft', file_url: `/uploads/${v1}`, version: 2 });
    expect((await versions(id))[1]).toMatchObject({ file_url: `/uploads/${v1}`, status: 'current', is_current: false });
  });

  test('migration 0091 lists an upload that never took effect as pending, changes nothing else, and is repeatable', async () => {
    const [v1, v2, single] = [file('a'), file('b'), file('c')];
    const id = await create(v1);
    await decide(id, 'approve');
    const untouched = await create(single);
    await decide(untouched, 'approve');
    // What the old upload route left behind: still approved, v1 superseded, v2 current but not served.
    await db.query("UPDATE document_versions SET is_current = false, status = 'superseded', superseded_at = NOW() WHERE document_id = $1", [id]);
    await db.query("INSERT INTO document_versions (document_id, version_no, file_url, is_current, status) VALUES ($1, 2, $2, true, 'current')", [id, `/uploads/${v2}`]);
    const sql = require('fs').readFileSync(require('path').join(__dirname, '../../migrations/0091_permit_step_and_approved_revision.sql'), 'utf8');
    await db.query(sql);
    await db.query(sql);
    expect(await listed(id)).toMatchObject({ status: 'approved', file_url: `/uploads/${v1}`, approved_version_no: 1, pending_version_no: 2 });
    expect((await versions(id))[1]).toMatchObject({ status: 'current', superseded_at: null });
    expect(await listed(untouched)).toMatchObject({ status: 'approved', file_url: `/uploads/${single}`, approved_version_id: null });
    expect((await decide(id, 'approve')).body.data).toMatchObject({ status: 'approved', file_url: `/uploads/${v2}`, approved_version_id: null });
  });

  test('the client dashboard shows the approved revision while a new one is pending', async () => {
    const [v1, v2] = [file('a'), file('b')];
    const id = await create(v1);
    await decide(id, 'approve');
    await upload(id, v2);
    const shown = await clientList();
    expect([shown.includes(`/uploads/${v1}`), shown.includes(`/uploads/${v2}`)]).toEqual([true, false]);
  });
});
