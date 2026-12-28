// Phase 17 — client portal engine.
//
// Core rule: a client NEVER sees internal cost or vendor pricing. The gate is
// SERVER-SIDE: policy.visibilityFlags() (Phase 4) is consulted on every
// dashboard/assembly call and internal-only fields are stripped from the
// response — the UI hiding alone is never trusted.
//
// Zero-client requirement: every read works before a client organization or
// portal user is assigned — the response carries setup_actions instead of
// erroring.
//
// Preview-as-Client: an authorized internal admin/PM reuses the Phase 4
// preview-token mechanism (POST /api/users/preview/client) — read-only and
// audited (audit_events) — no fake account is created.

'use strict';

const { canExternalViewDocument, hasApprovedRevision } = require('./documentVisibility');

const { query: defaultQuery } = require('../config/database');
const { portalFamily } = require('./portalFamily');

// Fields a client must never receive, whatever the UI does. Stripped
// server-side from every portal payload.
const INTERNAL_ONLY_FIELDS = [
  'budget', 'original_budget', 'current_budget', 'committed_cost', 'actual_cost',
  'accrued_cost', 'etc', 'eac', 'internal_profit', 'forecast_profit',
  'unit_cost', 'cost_rate', 'supplier_price', 'subcontract_price',
  'purchase_orders', 'commitments', 'payroll', 'expenses',
  'internal_cost', 'estimated_cost', 'margin', 'recommended_amount',
];

// What a client sees of a variation. The internal steps before theirs (estimate, commercial review, authority
// approval, consultant recommendation) stay internal: only one waiting for the client or already incorporated shows.
const clientVariation = (v) => ({
  id: v.id, project_id: toNum(v.project_id), variation_number: v.variation_number, title: v.title,
  description: v.description ?? null, amount: toNum(v.amount), time_impact_days: v.time_impact_days ?? null,
  status: v.status, created_at: v.created_at, decided_at: v.decided_at ?? null,
});

// Quality and safety evidence is stored with the progress photos but is not published to the client.
const INTERNAL_PHOTO_LINK = /^(observation|ncr|incident|hse|safety)/i;

function toNum(v) {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

async function safeAll(q, sql, params) {
  try {
    return (await q(sql, params)).rows;
  } catch (e) {
    console.error(`[CLIENT] ${e.message}`);
    return [];
  }
}

// Server-side gate: for a client-role viewer the internal-cost flags are
// ALWAYS false (the Phase 4 legacy fallback grants external roles nothing),
// and stripInternalFields removes every internal-only key from the payload.
function clientVisibilityFlags(user, policyFlags) {
  // Defense in depth: even if policy somehow returned true for an external
  // role, a client portal viewer is forced to the safest flags.
  return {
    see_internal_cost: false,
    see_client_price: true,
    see_subcontractor_price: false,
    see_supplier_price: false,
    ...policyFlags,
    see_internal_cost: false, // never for the client portal, enforced here
    see_subcontractor_price: false,
    see_supplier_price: false,
  };
}

function stripInternalFields(obj) {
  if (obj == null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(stripInternalFields);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (INTERNAL_ONLY_FIELDS.includes(k)) continue;
    out[k] = stripInternalFields(v);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Scoped project resolution
// ---------------------------------------------------------------------------

async function resolveClientProjects(q, userId, { previewProjectId = null } = {}) {
  if (previewProjectId != null) {
    const project = (await q('SELECT id FROM projects WHERE id = $1', [previewProjectId])).rows[0];
    return project ? [toNum(project.id)] : [];
  }
  const orgLinks = (await safeAll(q, 'SELECT organization_id, is_active FROM organization_users WHERE user_id = $1', [userId]))
    .filter((link) => link.is_active !== false);
  const projects = [];
  const now = new Date();
  for (const link of orgLinks) {
    const participants = await safeAll(q,
      'SELECT id, project_id, participant_type, portal_access_enabled, active_from, active_to FROM project_participants WHERE organization_id = $1',
      [link.organization_id]);
    for (const p of participants) {
      if (p.participant_type !== 'client') continue;
      if (p.portal_access_enabled === false) continue;
      if (p.active_from != null && new Date(p.active_from) > now) continue;
      if (p.active_to != null && new Date(p.active_to) < now) continue;
      const assignedUsers = await safeAll(q, 'SELECT user_id FROM project_participant_users WHERE project_participant_id = $1', [p.id]);
      if (assignedUsers.length > 0 && !assignedUsers.some((u) => toNum(u.user_id) === toNum(userId))) continue;
      const id = toNum(p.project_id);
      if (!projects.includes(id)) projects.push(id);
    }
  }
  return projects.sort((a, b) => a - b);
}

async function assignedClientOrganizations(q, userId, projectId) {
  return (await q(
    `SELECT DISTINCT ou.organization_id
       FROM organization_users ou
       JOIN project_participants pp ON pp.organization_id = ou.organization_id
      WHERE ou.user_id = $1 AND ou.is_active IS DISTINCT FROM false
        AND pp.project_id = $2 AND pp.participant_type = 'client'
        AND pp.portal_access_enabled IS DISTINCT FROM false
        AND (pp.active_from IS NULL OR pp.active_from <= NOW())
        AND (pp.active_to IS NULL OR pp.active_to >= NOW())
        AND (NOT EXISTS (SELECT 1 FROM project_participant_users pu WHERE pu.project_participant_id = pp.id)
             OR EXISTS (SELECT 1 FROM project_participant_users pu WHERE pu.project_participant_id = pp.id AND pu.user_id = $1))`,
    [userId, projectId]
  )).rows.map((row) => toNum(row.organization_id));
}

async function decideClientVariation(q, variationId, user, decision, comment = null) {
  if (portalFamily(user.role) !== 'client') throw Object.assign(new Error('Client role required'), { status: 403, error_code: 'forbidden' });
  const variation = (await q('SELECT * FROM variations WHERE id = $1 FOR UPDATE', [variationId])).rows[0];
  if (!variation) throw Object.assign(new Error('Variation not found'), { status: 404, error_code: 'record_not_found' });
  const assigned = await assignedClientOrganizations(q, user.id, variation.project_id);
  if (!assigned.length) throw Object.assign(new Error('Variation not found'), { status: 404, error_code: 'record_not_found' });
  if (variation.variation_type !== 'client' || variation.status !== 'client_approval_reject') {
    throw Object.assign(new Error('Variation is not awaiting client response'), { status: 409, error_code: 'invalid_workflow_transition' });
  }
  if (variation.client_contract_id != null) {
    const contractParties = await q(
      "SELECT organization_id FROM contract_parties WHERE client_contract_id = $1 AND party_role = 'employer' AND organization_id IS NOT NULL",
      [variation.client_contract_id]
    );
    if (contractParties.rows.length && !contractParties.rows.some((party) => assigned.includes(toNum(party.organization_id)))) {
      throw Object.assign(new Error('Variation not found'), { status: 404, error_code: 'record_not_found' });
    }
  }
  const workflow = (await q('SELECT status, current_step_key FROM workflow_instances WHERE id = $1 FOR UPDATE', [variation.workflow_instance_id])).rows[0];
  if (!workflow || workflow.status !== 'active' || workflow.current_step_key !== 'client_approval_reject') {
    throw Object.assign(new Error('Variation workflow is not awaiting client response'), { status: 409, error_code: 'invalid_workflow_transition' });
  }
  try {
    // The workflow detail (internal reviewers, their comments, context) is not the client's to see.
    const { workflow, ...outcome } = await require('./commercialEngine').decideVariation(q, variationId, user, decision, comment);
    return { id: variation.id, ...outcome };
  } catch (error) {
    throw Object.assign(error, { status: error.status || 409, error_code: error.error_code || 'invalid_workflow_transition' });
  }
}

async function acknowledgeClientDocument(q, documentId, user, comment = null) {
  if (portalFamily(user.role) !== 'client') throw Object.assign(new Error('Client role required'), { status: 403, error_code: 'forbidden' });
  const document = (await q('SELECT * FROM project_documents WHERE id = $1 FOR UPDATE', [documentId])).rows[0];
  if (!document) throw Object.assign(new Error('Document not found'), { status: 404, error_code: 'record_not_found' });
  const assigned = await assignedClientOrganizations(q, user.id, document.project_id);
  if (!assigned.length || (document.recipient_organization_id != null && !assigned.includes(toNum(document.recipient_organization_id)))) {
    throw Object.assign(new Error('Document not found'), { status: 404, error_code: 'record_not_found' });
  }
  if (document.portal_visibility !== 'client') throw Object.assign(new Error('Document is not visible to clients'), { status: 404, error_code: 'record_not_found' });
  if (!canExternalViewDocument(document, 'client')) throw Object.assign(new Error('Document is not visible to clients'), { status: 404, error_code: 'record_not_found' });
  const existing = await q('SELECT id FROM client_document_acknowledgements WHERE document_id = $1', [documentId]);
  if (existing.rows.length) throw Object.assign(new Error('Document is already acknowledged'), { status: 409, error_code: 'already_acknowledged' });
  if (document.status !== 'awaiting_acknowledgement') {
    throw Object.assign(new Error('Document is not awaiting acknowledgement'), { status: 409, error_code: 'invalid_workflow_transition' });
  }
  const organizationId = document.recipient_organization_id == null ? assigned[0] : toNum(document.recipient_organization_id);
  const acknowledgement = (await q(
    `INSERT INTO client_document_acknowledgements (document_id, client_user_id, client_organization_id, comment)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [documentId, user.id, organizationId, comment || null]
  )).rows[0];
  const updated = (await q(
    "UPDATE project_documents SET status = 'acknowledged', updated_at = NOW() WHERE id = $1 RETURNING *", [documentId]
  )).rows[0];
  return { ...acknowledgement, document: updated };
}

// ---------------------------------------------------------------------------
// Dashboard assembly (client-safe values only)
// ---------------------------------------------------------------------------

// Certified / billed / paid / outstanding from the Phase 13/14 commercial and
// finance engines' client-facing figures — never cost breakdowns.
async function clientFinancials(q, projectId) {
  const invoices = (await safeAll(q, 'SELECT * FROM invoices WHERE project_id = $1', [projectId]))
    .filter((i) => !['cancelled', 'void'].includes(i.status));
  // A draft is not billed yet: it counts as certified work, never as an amount the client owes.
  const issued = invoices.filter((i) => i.status !== 'draft');
  const billed = issued.reduce((s, i) => s + toNum(i.net_amount != null && toNum(i.net_amount) > 0 ? i.net_amount : i.amount), 0);
  let paid = 0;
  let certified = 0;
  try {
    const allocs = (await safeAll(q, "SELECT * FROM payment_allocations WHERE target_type = 'client_invoice' AND voided_at IS NULL", []));
    const byInvoice = new Map();
    for (const a of allocs) {
      byInvoice.set(toNum(a.invoice_id), (byInvoice.get(toNum(a.invoice_id)) || 0) + toNum(a.amount));
    }
    for (const inv of invoices) certified += toNum(inv.certified_gross);
    for (const inv of issued) paid += toNum(byInvoice.get(toNum(inv.id)) || 0);
  } catch (e) { /* allocations absent — zeros */ }
  const outstanding = Math.round((billed - paid) * 100) / 100;
  return { certified: Math.round(certified * 100) / 100, billed: Math.round(billed * 100) / 100, paid: Math.round(paid * 100) / 100, outstanding };
}

async function clientDashboard(q, user, { project_id = null, preview_project_id = null, now = new Date() } = {}) {
  const projectIds = await resolveClientProjects(q, user.id, { previewProjectId: preview_project_id });
  const scoped = project_id != null && projectIds.includes(toNum(project_id)) ? [toNum(project_id)] : projectIds;

  const projects = [];
  for (const pid of scoped) {
    const p = (await q('SELECT id, name, name_en, status, completion_percentage, client_id FROM projects WHERE id = $1', [pid])).rows[0];
    if (p) projects.push(p);
  }

  // Zero-client: no assignment yet → setup actions, not an error.
  if (scoped.length === 0) {
    return {
      setup_actions: ['Assign a client to preview this portal'],
      setup_action_keys: ['portals.dashboard.setup.assignClient'],
      projects: [], portfolio: { items: [] },
      note: 'No client is assigned to your account yet.',
      note_key: 'portals.dashboard.notes.noClientAccount',
    };
  }

  const dashboard = { projects, project_ids: scoped, setup_actions: [], setup_action_keys: [] };
  if (preview_project_id != null) {
    const participants = await safeAll(q, 'SELECT * FROM project_participants WHERE project_id = $1', [preview_project_id]);
    const nowMs = now.getTime();
    const hasClient = projects.some((p) => p.client_id != null)
      || participants.some((p) => p.participant_type === 'client' && p.portal_access_enabled !== false
        && (p.active_from == null || new Date(p.active_from).getTime() <= nowMs)
        && (p.active_to == null || new Date(p.active_to).getTime() >= nowMs));
    if (!hasClient) {
      dashboard.setup_actions.push('Assign a client to preview this portal');
      dashboard.setup_action_keys.push('portals.dashboard.setup.assignClient');
      dashboard.note = 'No client is assigned to this project yet.';
      dashboard.note_key = 'portals.dashboard.notes.noClientProject';
    }
  }
  const forProjects = (rows) => rows.filter((r) => scoped.includes(toNum(r.project_id)));

  // Project health / progress.
  const health = [];
  for (const p of projects) {
    const boqRows = await safeAll(q, 'SELECT quantity FROM boq_items WHERE project_id = $1', [p.id]);
    const measRows = await safeAll(q, 'SELECT quantity, approval_state FROM quantity_measurements WHERE project_id = $1', [p.id]);
    const planned = boqRows.reduce((s, b) => s + toNum(b.quantity), 0);
    const executed = measRows
      .filter((m) => m.approval_state === 'approved')
      .reduce((s, m) => s + toNum(m.quantity), 0);
    health.push({
      project_id: p.id, name: p.name || p.name_en, status: p.status,
      progress_percent: toNum(p.completion_percentage) || (planned > 0 ? Math.round((executed / planned) * 10000) / 100 : 0),
      planned_quantity: Math.round(planned * 1000) / 1000,
      executed_quantity: Math.round(executed * 1000) / 1000,
    });
  }
  dashboard.project_health = health;

  // High-level schedule + milestones.
  const milestones = forProjects(await safeAll(q, 'SELECT * FROM project_milestones', []));
  dashboard.milestones = {
    items: milestones.map((m) => ({ id: m.id, title: m.title || m.title_en, target_date: m.target_date, achieved_date: m.achieved_date, status: m.status })),
    planned: milestones.length,
    achieved: milestones.filter((m) => m.achieved_date != null).length,
    empty_label: 'No milestones defined yet',
  };
  const orders = forProjects(await safeAll(q, 'SELECT * FROM work_orders', []));
  dashboard.schedule = {
    items: orders.map((w) => ({ id: w.id, title: w.title, planned_start_date: w.planned_start_date, planned_end_date: w.planned_end_date, status: w.status, completion_percentage: toNum(w.completion_percentage) })),
    planned: orders.length,
    started: orders.filter((w) => w.actual_start_date != null).length,
    completed: orders.filter((w) => w.actual_end_date != null).length,
    empty_label: 'No scheduled activities yet',
  };

  // Latest progress photos (Phase 15 model).
  const photos = forProjects((await safeAll(q, 'SELECT * FROM photos ORDER BY uploaded_at DESC', [])))
    .filter((p) => !INTERNAL_PHOTO_LINK.test(p.linked_entity_type || ''));
  dashboard.latest_photos = {
    items: photos.slice(0, 8).map((p) => ({ id: p.id, caption: p.caption, file_url: p.file_url, uploaded_at: p.uploaded_at })),
    count: photos.length,
    empty_label: 'No progress photos yet',
  };

  // Variations: approved vs pending (client-facing values only).
  const variations = forProjects(await safeAll(q, "SELECT * FROM variations WHERE variation_type = 'client'", []));
  const approvedVariations = variations.filter((v) => v.status === 'incorporated').map(clientVariation);
  const pendingVariations = variations.filter((v) => v.status === 'client_approval_reject').map(clientVariation);
  dashboard.variations = {
    approved: approvedVariations,
    pending: pendingVariations,
    approved_count: approvedVariations.length,
    pending_count: pendingVariations.length,
    empty_label: 'No variations raised yet',
  };

  // Client approvals required (variations at the client-approval step + issued
  // payment certificates awaiting client countersign are out of scope here).
  const approvalRequests = (await safeAll(q, "SELECT * FROM approval_requests WHERE status = 'pending'", []))
    .filter((a) => a.project_id != null && scoped.includes(toNum(a.project_id)));
  dashboard.client_approvals_required = {
    items: approvalRequests.map((a) => ({ id: a.id, title: a.title || a.module || 'Approval', requested_at: a.created_at })),
    count: approvalRequests.length,
    empty_label: 'No client approvals pending',
  };

  // Financials (client-facing): certified/billed/paid/outstanding.
  const financials = [];
  for (const p of projects) {
    const f = await clientFinancials(q, p.id);
    financials.push({ project_id: p.id, ...f });
  }
  dashboard.financials = financials;

  // Owner-facing documents.
  const documents = forProjects(await safeAll(q,
    "SELECT * FROM project_documents WHERE portal_visibility IN ('client','all_external')", []))
    .filter((document) => hasApprovedRevision(document) && canExternalViewDocument(document, 'client'));
  dashboard.owner_documents = {
    items: documents.slice(0, 10).map((d) => ({ id: d.id, title: d.title || d.file_name, file_url: d.file_url })),
    count: documents.length,
    empty_label: 'No owner-facing documents yet',
  };

  // Future phases (24 weekly/monthly reports, 25 handover readiness) — the
  // widgets exist now and degrade to their empty state until those phases ship.
  dashboard.periodic_reports = { items: [], count: 0, empty_label: 'Weekly/monthly reports arrive with Phase 24' };
  // Phase 25 — handover readiness (percent of package items complete).
  try {
    const handoverEngine = require('./handoverEngine');
    dashboard.handover_readiness = await handoverEngine.handoverReadiness(q, projectId);
  } catch (e) {
    dashboard.handover_readiness = { percent: 0, open_punch_items: 0 };
  }

  return dashboard;
}

// ---------------------------------------------------------------------------
// Portfolio view — when the client organization has multiple projects the
// portal lands here.
// ---------------------------------------------------------------------------

async function clientPortfolio(q, user, { preview_project_id = null } = {}) {
  const projectIds = await resolveClientProjects(q, user.id, { previewProjectId: preview_project_id });
  const items = [];
  for (const pid of projectIds) {
    const p = (await q('SELECT id, name, name_en, status, completion_percentage FROM projects WHERE id = $1', [pid])).rows[0];
    if (!p) continue;
    const planned = (await safeAll(q, 'SELECT quantity FROM boq_items WHERE project_id = $1', [pid]))
      .reduce((s, b) => s + toNum(b.quantity), 0);
    const executed = (await safeAll(q, 'SELECT quantity, approval_state FROM quantity_measurements WHERE project_id = $1', [pid]))
      .filter((m) => m.approval_state === 'approved')
      .reduce((s, m) => s + toNum(m.quantity), 0);
    const f = await clientFinancials(q, pid);
    items.push({
      project_id: pid, name: p.name || p.name_en, status: p.status,
      progress_percent: toNum(p.completion_percentage) || (planned > 0 ? Math.round((executed / planned) * 10000) / 100 : 0),
      outstanding: f.outstanding,
    });
  }
  return { items, is_portfolio: items.length > 1, empty_label: items.length === 0 ? 'Assign a client to preview this portal' : null };
}

// ---------------------------------------------------------------------------
// Action center — approvals, variation responses, document acknowledgements,
// overdue owner inputs.
// ---------------------------------------------------------------------------

async function clientActionCenter(q, user, { project_id = null, preview_project_id = null } = {}) {
  const projectIds = await resolveClientProjects(q, user.id, { previewProjectId: preview_project_id });
  const scoped = project_id != null && projectIds.includes(toNum(project_id)) ? [toNum(project_id)] : projectIds;
  // approval_requests rows have no project link — they are client-scoped by
  // nature; records WITH a project_id are project-filtered.
  const forProjects = (rows) => rows.filter((r) => r.project_id != null && scoped.includes(toNum(r.project_id)));
  const now = new Date();

  const pendingApprovals = forProjects((await safeAll(q, "SELECT * FROM approval_requests WHERE status = 'pending'", [])));
  const variationResponses = forProjects((await safeAll(q, "SELECT * FROM variations WHERE variation_type = 'client' AND status = 'client_approval_reject'", [])));
  const documentAckRows = await safeAll(q, `SELECT d.* FROM project_documents d
    LEFT JOIN client_document_acknowledgements a ON a.document_id = d.id
    WHERE d.status = 'awaiting_acknowledgement' AND a.id IS NULL`, []);
  const documentAcks = forProjects(documentAckRows).filter((document) => canExternalViewDocument(document, 'client'));
  const overdueInputs = pendingApprovals.filter((a) => a.due_date && new Date(a.due_date) < now);

  return {
    approvals: { items: pendingApprovals.map((a) => ({ id: a.id, title: a.title || 'Approval request', requested_at: a.created_at })), count: pendingApprovals.length, empty_label: 'No client approvals pending' },
    variation_responses: { items: variationResponses.map((v) => ({ id: v.id, project_id: toNum(v.project_id), variation_number: v.variation_number, title: v.title, amount: toNum(v.amount) })), count: variationResponses.length, empty_label: 'No variations awaiting your response' },
    document_acknowledgements: { items: documentAcks.map((d) => ({ id: d.id, project_id: toNum(d.project_id), title: d.title || d.file_name, file_url: d.file_url })), count: documentAcks.length, empty_label: 'No documents awaiting acknowledgement' },
    overdue_inputs: { items: overdueInputs.map((a) => ({ id: a.id, due_date: a.due_date })), count: overdueInputs.length, empty_label: 'No overdue owner inputs' },
  };
}

module.exports = {
  INTERNAL_ONLY_FIELDS,
  clientVisibilityFlags,
  stripInternalFields,
  resolveClientProjects,
  assignedClientOrganizations,
  decideClientVariation,
  acknowledgeClientDocument,
  clientFinancials,
  clientDashboard,
  clientPortfolio,
  clientActionCenter,
};
