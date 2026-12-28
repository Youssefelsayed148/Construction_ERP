'use strict';

const glPosting = require('./glPosting');
const money = require('../utils/money');
const { assertNotMaker } = require('./commercialErrors');

const fail = (status, error_code, message, error_params = {}) => Object.assign(new Error(message), { status, error_code, error_params });

// Rows the system writes with a posted certificate, a void or a release. A caller never writes one: a hand-made 'held' row
// naming a posted invoice would otherwise read as real held retention.
const SYSTEM_SOURCE_TYPES = new Set([
  'client_invoice', 'client_invoice_void', 'payment_certificate', 'payment_certificate_void', 'retention_release', 'retention_release_void',
]);

// What a release can name, per party: the contract, or the document itself when it has no contract.
const SCOPE_COLUMNS = {
  client: { contract: 'client_contract_id', document: 'invoice_id' },
  subcontractor: { contract: 'sub_contract_id', document: 'payment_certificate_id' },
};
const REFERENCE_FIELDS = ['client_contract_id', 'sub_contract_id', 'invoice_id', 'payment_certificate_id'];

// The documents that hold retention for this project and party, locked. The held amount is the document's own retention
// (already computed from the contract's percentage, the business rule and the project cap when it was certified), and it
// only counts while the document's posting stands; the memo rows are never the source of the figure.
async function lockHeldDocuments(q, projectId, partyType) {
  const client = partyType === 'client';
  const { contract, document } = SCOPE_COLUMNS[partyType];
  const rows = (await q(
    `SELECT d.id, d.${contract} AS contract_id, d.${client ? 'retention_amount' : 'retention_held'} AS retention${client ? ', d.payment_certificate_id' : ''}
       FROM ${client ? 'invoices' : 'payment_certificates'} d
      WHERE d.project_id = $1 AND d.${client ? 'retention_amount' : 'retention_held'} > 0${client ? '' : " AND d.party_type = 'subcontractor'"}
        AND EXISTS (SELECT 1 FROM retention_ledger rl WHERE rl.source_type = $2 AND rl.source_id = d.id AND rl.direction = 'held')
        AND EXISTS (SELECT 1 FROM journal_entries je WHERE je.reference_type = $3 AND je.reference_id = d.id)
        AND NOT EXISTS (SELECT 1 FROM journal_entries je WHERE je.reference_type = $3 || '_void' AND je.reference_id = d.id)
      ORDER BY d.id FOR UPDATE OF d`,
    [projectId, client ? 'client_invoice' : 'payment_certificate', client ? 'client_invoice' : 'subcontractor_certificate']
  )).rows;
  return rows.map((row) => ({
    id: Number(row.id), certificateId: client ? row.payment_certificate_id : row.id, retention: money.toMinor(row.retention),
    column: row.contract_id == null ? document : contract, value: Number(row.contract_id == null ? row.id : row.contract_id),
  }));
}

// Resolves the caller's reference to one scope that really holds retention. With no reference, the project's only holder is
// used; when several hold retention the caller has to say which.
function resolveScope(documents, partyType, input) {
  const named = REFERENCE_FIELDS.filter((field) => input[field] != null);
  if (named.length > 1) throw fail(400, 'retention_reference_ambiguous', 'Name one contract, invoice or certificate, not several');
  if (named.length) {
    const field = named[0]; const id = Number(input[field]);
    const match = documents.find((d) => (field === SCOPE_COLUMNS[partyType].contract && d.column === field && d.value === id)
      || (field === 'invoice_id' && partyType === 'client' && d.id === id)
      || (field === 'payment_certificate_id' && Number(d.certificateId) === id));
    if (!match) throw fail(404, 'retention_reference_not_found', 'That contract, invoice or certificate holds no posted retention in this project', { field, id });
    return { column: match.column, value: match.value };
  }
  const scopes = new Map(documents.map((d) => [`${d.column}:${d.value}`, { column: d.column, value: d.value }]));
  if (scopes.size > 1) {
    throw fail(400, 'retention_reference_required', 'Several contracts hold retention in this project: say which one the release belongs to',
      { references: [...scopes.values()].map((s) => ({ [s.column]: s.value })) });
  }
  return scopes.size ? [...scopes.values()][0] : null;
}

// What can still be released for one scope: what it holds less what it released, and never more than the project as a whole
// still holds (releases recorded before references existed belong to no scope, so they only show there).
async function releasableBalance(q, documents, scope, { projectId, partyType, exceptId = null, countRequests }) {
  const directions = countRequests ? ['released', 'release_requested'] : ['released'];
  const out = (await q(
    `SELECT COALESCE(SUM(amount), 0)::text AS project_out, COALESCE(SUM(amount) FILTER (WHERE ${scope.column} = $4), 0)::text AS scope_out
       FROM retention_ledger
      WHERE project_id = $1 AND party_type = $2 AND source_type = 'retention_release' AND voided_at IS NULL
        AND direction = ANY($3::text[]) AND ($5::int IS NULL OR id <> $5)`,
    [projectId, partyType, directions, scope.value, exceptId]
  )).rows[0];
  const scopeLeft = money.sum(documents.filter((d) => d.column === scope.column && d.value === scope.value).map((d) => d.retention)) - money.toMinor(out.scope_out);
  const projectLeft = money.sum(documents.map((d) => d.retention)) - money.toMinor(out.project_out);
  return scopeLeft < projectLeft ? scopeLeft : projectLeft;
}

function assertReleasable(left, amount) {
  if (amount > left) {
    throw fail(409, 'retention_release_exceeds_balance', 'Retention release exceeds the posted retention balance',
      { held: Number(money.format(left > 0n ? left : 0n)), requested: Number(money.format(amount)) });
  }
}

// NO KEY UPDATE serialises releases of one project without blocking the foreign-key check of a posting in progress.
const lockProject = async (q, id) => (await q('SELECT id FROM projects WHERE id = $1 FOR NO KEY UPDATE', [id])).rows[0];

// Records the request only: no balance moves and nothing is posted until another person approves it.
async function createRetentionRelease(q, input, user) {
  const { project_id, party_type } = input;
  const key = String(input.idempotency_key || '').toLowerCase();
  let amount;
  try { amount = money.toMinor(input.amount); } catch (e) { amount = 0n; }
  if (amount <= 0n) throw fail(400, 'retention_release_amount_invalid', 'Release amount must be positive with no more than two decimal places');
  if (!(await lockProject(q, project_id))) throw fail(404, 'project_not_found', `Project #${project_id} not found`, { project_id });
  const existing = (await q('SELECT * FROM retention_ledger WHERE idempotency_key = $1', [key])).rows[0];
  if (existing) {
    if (Number(existing.project_id) !== Number(project_id) || existing.party_type !== party_type || money.toMinor(existing.amount) !== amount) {
      throw fail(409, 'idempotency_key_reuse', 'This idempotency key was already used for a different release');
    }
    return { ...existing, reused: true };
  }
  const documents = await lockHeldDocuments(q, project_id, party_type);
  const scope = resolveScope(documents, party_type, input);
  if (!scope) assertReleasable(0n, amount);
  assertReleasable(await releasableBalance(q, documents, scope, { projectId: project_id, partyType: party_type, countRequests: true }), amount);
  return (await q(
    `INSERT INTO retention_ledger (project_id, party_type, source_type, direction, amount, idempotency_key, created_by, ${scope.column})
     VALUES ($1, $2, 'retention_release', 'release_requested', $3, $4, $5, $6) RETURNING *`,
    [project_id, party_type, money.format(amount), key, user.id, scope.value]
  )).rows[0];
}

async function approveRetentionRelease(q, id, user) {
  const found = (await q("SELECT project_id FROM retention_ledger WHERE id = $1 AND source_type = 'retention_release'", [id])).rows[0];
  if (!found) throw fail(404, 'retention_release_not_found', `Retention release #${id} not found`, { id });
  await lockProject(q, found.project_id);
  const release = (await q('SELECT * FROM retention_ledger WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (release.voided_at || release.direction !== 'release_requested') {
    throw fail(409, 'retention_release_not_pending', 'Only a requested retention release can be approved', { id });
  }
  await assertNotMaker(q, release.created_by, user.id, 'retention release');
  const documents = await lockHeldDocuments(q, release.project_id, release.party_type);
  const column = REFERENCE_FIELDS.find((field) => release[field] != null);
  assertReleasable(await releasableBalance(q, documents, { column, value: Number(release[column]) },
    { projectId: release.project_id, partyType: release.party_type, exceptId: release.id, countRequests: false }), money.toMinor(release.amount));
  const approved = (await q(
    "UPDATE retention_ledger SET direction = 'released', approved_by = $2, approved_at = NOW() WHERE id = $1 RETURNING *", [release.id, user.id]
  )).rows[0];
  await glPosting.postRetentionRelease(q, approved, { userId: user.id });
  return approved;
}

async function voidRetentionRelease(q, id, user, reason) {
  if (String(reason || '').trim().length < 3) throw fail(400, 'reason_required', 'A reason is required to void a retention release');
  const release = (await q(
    "SELECT * FROM retention_ledger WHERE id = $1 AND source_type = 'retention_release' FOR UPDATE", [id]
  )).rows[0];
  if (!release) throw fail(404, 'retention_release_not_found', `Retention release #${id} not found`, { id });
  if (release.voided_at) throw fail(409, 'retention_release_already_void', 'This retention release is already void');
  // A request that was never approved moved nothing: voiding it only closes it (a rejection or a withdrawal).
  if (release.direction !== 'release_requested') await reversePostedRelease(q, release, user);
  return (await q(
    `UPDATE retention_ledger SET voided_by = $2, voided_at = NOW(), void_reason = $3 WHERE id = $1 RETURNING *`,
    [release.id, user.id, String(reason).trim()]
  )).rows[0];
}

async function reversePostedRelease(q, release, user) {
  const reversed = await glPosting.reverseRetentionRelease(q, release, { userId: user.id });
  if (!reversed) throw fail(409, 'retention_release_not_posted', 'This retention release has no journal posting to reverse');
  await q(
    `INSERT INTO retention_ledger (project_id, party_type, source_type, source_id, direction, amount, created_by)
     VALUES ($1, $2, 'retention_release_void', $3, 'held', $4, $5)`,
    [release.project_id, release.party_type, release.id, release.amount, user.id]
  );
}

async function listRetentionReleases(q, projectId) {
  return (await q(
    `SELECT * FROM retention_ledger WHERE project_id = $1 AND source_type = 'retention_release'
     ORDER BY created_at DESC, id DESC LIMIT 200`, [projectId]
  )).rows;
}

module.exports = { SYSTEM_SOURCE_TYPES, createRetentionRelease, approveRetentionRelease, voidRetentionRelease, listRetentionReleases };
