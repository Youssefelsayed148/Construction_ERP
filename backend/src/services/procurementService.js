// Phase 12 — the full PR → RFQ → PO → GRN procurement chain.
//
// Approval runs through the Phase 6 workflow engine with the catalog's exact
// states (workflow-engine-migration.js):
//   PR: Draft → Submit → Budget Check → Authority Approval → Procurement
//   PO: Draft → Commercial/Procurement Approval → Financial Authority →
//       Issued → Acknowledged → Partially/Fully Delivered → Closed
// The source row's status mirrors the workflow's current step key, so the
// document state and the workflow state can never drift.
//
// Calculations (implemented exactly):
//   PO Line Net = Qty × Unit Rate − Discount
//   PO Total    = Σ(Line Net) + Taxes + Freight + Approved Charges
//
// GRN constraint (Phase 10 tie-in):
//   Accepted cumulative ≤ Delivered cumulative ≤ Ordered × (1 + tolerance)
//   A GRN can only be created for MIR-accepted quantities: deliveries enter
//   the ledger as 'quarantine' movements, an accepted MIR posts
//   'quarantine_release' (the stock becomes usable), and the GRN documents
//   the accepted cumulative — it never double-counts stock.
//
// Three-way match flags exceptions (price/quantity variance, missing GRN,
// duplicate invoice, tax mismatch) instead of silently accepting.

'use strict';

const workflowEngine = require('./workflowEngine');
const { isTopRole } = require('./roles');
const numbering = require('./numbering');
const inventoryEngine = require('./inventoryEngine');
const inventoryLots = require('./inventoryLots');
const costAccrual = require('./costAccrual');
const costView = require('./costView');
const policy = require('./policy');
const { svcError } = require('../utils/serviceErrors');

const PRICE_VARIANCE_TOLERANCE = 0.02;   // 2% line-price tolerance
const TAX_MATCH_TOLERANCE = 1.0;         // absolute currency tolerance

// Goods can only be received against a PO that has been issued: a draft or in-approval PO has not been authorised to buy.
const PO_OPEN_STATUSES = ['issued', 'acknowledged', 'partially_fully_delivered', 'partially_delivered', 'fully_delivered'];

function toNum(v) {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(n) {
  return Math.round((toNum(n) + Number.EPSILON) * 100) / 100;
}

function round3(n) {
  return Math.round((toNum(n) + Number.EPSILON) * 1000) / 1000;
}

async function nextNumber(q, table, column, prefix) {
  return numbering.nextNumber(q, { table, column, prefix, pad: 5 });
}

// ---------------------------------------------------------------------------
// Formulas (pure)
// ---------------------------------------------------------------------------

function poLineNet(quantity, unitRate, discount) {
  return round2(toNum(quantity) * toNum(unitRate) - toNum(discount));
}

function poTotal(lines, { taxes = 0, freight = 0, approvedCharges = null, approved_charges = null } = {}) {
  const net = (lines || []).reduce((s, l) => s + toNum(l.line_net != null ? l.line_net : poLineNet(l.quantity, l.unit_rate, l.discount)), 0);
  // The PO row stores snake_case; the pure-formula surface uses camelCase.
  const charges = approvedCharges != null ? approvedCharges : approved_charges;
  return round2(net + toNum(taxes) + toNum(freight) + toNum(charges));
}

// GRN constraint: accepted ≤ delivered ≤ ordered × (1 + tolerance)
function grnConstraintOk({ ordered, deliveredCumulative, acceptedCumulative, tolerancePct }) {
  const maxAllowed = round3(toNum(ordered) * (1 + toNum(tolerancePct) / 100));
  return toNum(acceptedCumulative) <= round3(maxAllowed)
    && toNum(deliveredCumulative) <= round3(maxAllowed)
    && toNum(acceptedCumulative) <= toNum(deliveredCumulative) + 1e-9;
}

class NotFoundError extends Error {
  constructor(message) { super(message); this.status = 404; }
}
class ConflictError extends Error {
  constructor(message) { super(message); this.status = 409; }
}
// A business-rule refusal that is the caller's fault (bad input, invalid combination), never the
// server's: routeFail/typedFail (utils/typedRoute.js) only answer 400 for an error that already
// carries .status itself - a plain Error falls through to a generic, misleading 500.
class BadRequestError extends Error {
  constructor(message) { super(message); this.status = 400; }
}
// A requisition cannot pass the budget check: carries the stable code and the figures for the caller.
class OverrideError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.error_code = code; this.error_params = {}; }
}
class BudgetExceededError extends Error {
  constructor(message, params) { super(message); this.status = 400; this.error_code = 'pr_over_budget'; this.error_params = params; }
}

// Undelivered value of open orders counts as committed against the project budget; drafts do not.
const COMMITTED_PO_STATUSES = ['approved', 'confirmed', 'issued', 'acknowledged', 'partially_delivered', 'partially_fully_delivered'];

// The automated budget check of the PR workflow (plan 3.3). A requisition is within budget when its estimated
// amount fits what is left of the project budget after what was spent (project_costs) and what is committed
// (undelivered open orders). No project, no budget, or no price (amount 0) cannot be judged: they are
// flagged, not blocked. Run on submission (stored on the PR) and again when the budget step is approved.
async function computeBudgetCheck(q, pr) {
  const requested = round2(toNum(pr.amount));
  const checked_at = new Date().toISOString();
  if (pr.project_id == null) return { status: 'no_project', requested, checked_at };
  const project = (await q('SELECT budget FROM projects WHERE id = $1', [pr.project_id])).rows[0];
  const budget = round2(toNum(project && project.budget));
  if (budget <= 0) return { status: 'no_budget', requested, budget, checked_at };
  const spent = round2(await costView.projectTotal(q, pr.project_id));
  const committed = round2(toNum((await q(
    `SELECT COALESCE(SUM(GREATEST(l.quantity - COALESCE(l.delivered_quantity, 0), 0) * COALESCE(l.unit_rate, 0)), 0) AS c
       FROM purchase_order_lines l JOIN purchase_orders po ON po.id = l.purchase_order_id
      WHERE po.project_id = $1 AND po.status = ANY($2::text[])`,
    [pr.project_id, COMMITTED_PO_STATUSES]
  )).rows[0].c));
  const remaining = round2(budget - spent - committed);
  const status = requested <= 0 ? 'unpriced' : (requested <= remaining ? 'ok' : 'over_budget');
  return { status, budget, spent, committed, requested, remaining, checked_at };
}

// ---------------------------------------------------------------------------
// Workflow glue — source status mirrors the workflow's current step
// ---------------------------------------------------------------------------

function documentStatusFromWorkflow(wf, entityType) {
  if (!wf) return null;
  if (wf.status === 'rejected') return 'rejected';
  if (wf.status === 'approved') return entityType === 'purchase_request' ? 'procurement' : 'closed';
  return wf.current_step_key;
}

async function syncStatusFromWorkflow(q, entityType, entityId, { extra = {} } = {}) {
  const table = entityType === 'purchase_request' ? 'purchase_requests' : 'purchase_orders';
  const wf = (await q(
    'SELECT * FROM workflow_instances WHERE entity_type = $1 AND entity_id = $2 ORDER BY id DESC LIMIT 1',
    [entityType, entityId]
  )).rows[0];
  if (!wf) return null;
  const status = documentStatusFromWorkflow(wf, entityType);
  const sets = ['status = $1', 'updated_at = $2'];
  const params = [status, new Date()];
  for (const [k, v] of Object.entries(extra)) { sets.push(`${k} = $${params.length + 1}`); params.push(v); }
  params.push(entityId);
  await q(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  return status;
}

async function decideOnDocument(q, entityType, entityId, user, decision, comment, opts = {}) {
  const table = entityType === 'purchase_request' ? 'purchase_requests' : 'purchase_orders';
  const doc = (await q(`SELECT * FROM ${table} WHERE id = $1`, [entityId])).rows[0];
  if (!doc) throw svcError(404, 'record_not_found', `${entityType} #${entityId} not found`);
  if (doc.workflow_instance_id == null) throw svcError(409, 'invalid_state', `${entityType} #${entityId} has no active workflow — submit it first`);

  // The budget step approves only a requisition that fits the project budget (rejecting stays possible), unless an
  // owner/admin overrides it with a reason.
  let budgetOverride = null;
  if (entityType === 'purchase_request' && decision === 'approve') {
    const wf = (await q('SELECT current_step_key FROM workflow_instances WHERE id = $1', [doc.workflow_instance_id])).rows[0];
    if (wf && wf.current_step_key === 'budget_check') {
      const check = await computeBudgetCheck(q, doc);
      await q('UPDATE purchase_requests SET budget_check = $1 WHERE id = $2', [JSON.stringify(check), entityId]);
      if (check.status === 'over_budget' && opts.overrideOverBudget) {
        // Owner/admin override with a written reason (closeout answer 2): recorded on the requisition, audited by the route.
        if (!isTopRole(user.role)) throw new OverrideError('Only an owner or admin can override an over-budget requisition', 403, 'pr_override_forbidden');
        const reason = String(opts.overrideReason || '').trim();
        if (reason.length < 10) throw new OverrideError('A written reason (at least 10 characters) is required to override the budget', 400, 'pr_override_reason_required');
        budgetOverride = { by: user.id, role: user.role, reason, at: new Date().toISOString(), check };
        await q('UPDATE purchase_requests SET budget_override = $1 WHERE id = $2', [JSON.stringify(budgetOverride), entityId]);
      } else if (check.status === 'over_budget') {
        throw new BudgetExceededError(
          `Requisition ${doc.request_number} (${check.requested}) exceeds the remaining project budget (${check.remaining})`,
          { requested: check.requested, remaining: check.remaining, budget: check.budget, spent: check.spent, committed: check.committed });
      }
    }
  }

  const result = await workflowEngine.recordDecision(doc.workflow_instance_id, null, user.id, decision, comment || opts.overrideReason || null, {
    query: q, role: user.role, userName: user.name,
  });
  if (!result.ok) throw workflowEngine.decisionError(result);

  // Operational refinement: the delivered state depends on real quantities.
  let status = await syncStatusFromWorkflow(q, entityType, entityId);
  if (entityType === 'purchase_order' && status === 'partially_fully_delivered') {
    const totals = await poDeliveryTotals(q, entityId);
    status = totals.delivered > 0
      ? (totals.delivered >= totals.ordered && totals.ordered > 0 ? 'fully_delivered' : 'partially_delivered')
      : 'partially_fully_delivered';
    await q('UPDATE purchase_orders SET status = $1, updated_at = $2 WHERE id = $3', [status, new Date(), entityId]);
  }
  return { ...result, status, budget_override: budgetOverride };
}

// ---------------------------------------------------------------------------
// Purchase requisition
// ---------------------------------------------------------------------------

async function createPurchaseRequest(q, {
  title, project_id = null, priority = 'normal', needed_by = null,
  lines = [], created_by = null, source_type = 'manual', source_id = null, source_key = null,
  policy_mode = null, location_id = null, cost_code_id = null, work_package_id = null, notes = null,
}) {
  if (!Array.isArray(lines) || lines.length === 0) throw svcError(400, 'invalid_input', 'A requisition needs at least one line');
  const requestNumber = await nextNumber(q, 'purchase_requests', 'request_number', 'PR');
  const amount = round2(lines.reduce((s, l) => s + toNum(l.quantity) * toNum(l.estimated_unit_price), 0));
  const r = await q(
    `INSERT INTO purchase_requests
       (request_number, project_id, material_id, quantity, unit, needed_by, status, source_type, source_id, source_key, policy_mode, title, amount, priority, created_by,
        location_id, cost_code_id, work_package_id, notes)
     VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING *`,
    [requestNumber, project_id, null, lines.reduce((s, l) => s + toNum(l.quantity), 0), null,
     needed_by || (lines[0] && lines[0].needed_by) || null, source_type, source_id, source_key, policy_mode,
     title, amount, priority, created_by, location_id, cost_code_id, work_package_id, notes]
  );
  const pr = r.rows[0];
  for (const line of lines) {
    await q(
      `INSERT INTO purchase_request_lines
         (purchase_request_id, material_id, description, quantity, unit, estimated_unit_price, needed_by, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [pr.id, line.material_id || null, line.description || null, line.quantity, line.unit || null,
       line.estimated_unit_price || 0, line.needed_by || null, line.notes || null]
    );
  }
  return pr;
}

async function submitPurchaseRequest(q, prId, user) {
  const pr = (await q('SELECT * FROM purchase_requests WHERE id = $1', [prId])).rows[0];
  if (!pr) throw svcError(404, 'record_not_found', `Purchase requisition #${prId} not found`);
  if (pr.status !== 'draft') throw svcError(409, 'invalid_state', `Requisition is in state ${pr.status} — only Draft can be submitted`);

  // The replenishment sweep submits as the 'system' actor: no user row, only the requester steps (Draft,
  // Submit) are completed on its behalf; the budget check and approvals still wait for people.
  const system = user.role === 'system';
  const instance = await workflowEngine.startWorkflow('purchase_requisition', 'purchase_request', pr.id, {
    module_name: 'purchase_request',
    requester_id: user.id,
    project_id: pr.project_id,
    amount: toNum(pr.amount),
    request_type: 'material_requisition',
  }, { query: q });

  await q(
    'UPDATE purchase_requests SET status = $1, workflow_instance_id = $2, updated_at = $3 WHERE id = $4',
    ['submitted', instance.instance.id, new Date(), prId]
  );

  // The submission itself is the requester's action on the Draft → Submit
  // steps: the document lands in the Budget Check state.
  for (const stepKey of ['draft', 'submit']) {
    const stepInstance = (await q(
      "SELECT id FROM workflow_step_instances WHERE instance_id = $1 AND step_key = $2 AND status = 'pending'",
      [instance.instance.id, stepKey]
    )).rows[0];
    if (!stepInstance) break;
    const r = await workflowEngine.recordDecision(instance.instance.id, stepInstance.id, user.id, 'approve', 'Submitted', {
      query: q, role: user.role, userName: user.name, system,
    });
    if (!r.ok) throw new Error(r.error);
  }
  const status = await syncStatusFromWorkflow(q, 'purchase_request', prId);
  const budgetCheck = await computeBudgetCheck(q, pr);
  await q('UPDATE purchase_requests SET budget_check = $1 WHERE id = $2', [JSON.stringify(budgetCheck), prId]);
  return { workflow: instance, status, budget_check: budgetCheck };
}

// ---------------------------------------------------------------------------
// RFQ + quotations + comparison
// ---------------------------------------------------------------------------

async function createRfq(q, { purchase_request_id = null, project_id = null, title, due_date = null, lines = [], created_by = null }) {
  if (!Array.isArray(lines) || lines.length === 0) throw svcError(400, 'invalid_input', 'An RFQ needs at least one line');
  const rfqNumber = await nextNumber(q, 'rfqs', 'rfq_number', 'RFQ');
  const r = await q(
    `INSERT INTO rfqs (rfq_number, purchase_request_id, project_id, title, due_date, status, created_by)
     VALUES ($1, $2, $3, $4, $5, 'draft', $6) RETURNING *`,
    [rfqNumber, purchase_request_id, project_id, title, due_date, created_by]
  );
  const rfq = r.rows[0];
  for (const line of lines) {
    await q(
      `INSERT INTO rfq_lines (rfq_id, material_id, description, quantity, unit)
       VALUES ($1, $2, $3, $4, $5)`,
      [rfq.id, line.material_id || null, line.description || null, line.quantity, line.unit || null]
    );
  }
  return rfq;
}

async function inviteVendors(q, rfqId, supplierIds) {
  const existing = (await q('SELECT * FROM rfq_vendors WHERE rfq_id = $1', [rfqId])).rows;
  const have = new Set(existing.map((v) => v.supplier_id));
  for (const supplierId of supplierIds) {
    if (have.has(supplierId)) continue;
    await q(
      'INSERT INTO rfq_vendors (rfq_id, supplier_id, status) VALUES ($1, $2, $3)',
      [rfqId, supplierId, 'invited']
    );
  }
  return (await q('SELECT * FROM rfq_vendors WHERE rfq_id = $1 ORDER BY id', [rfqId])).rows;
}

async function submitQuotation(q, {
  rfq_id, supplier_id, lines = [], tax_pct = 0, payment_terms = null, delivery_terms = null,
  lead_time_days = null, warranty_months = null, valid_until = null, compliant = true,
  deviations = [], technical_score = null, commercial_score = null, created_by = null,
}) {
  const rfq = (await q('SELECT * FROM rfqs WHERE id = $1', [rfq_id])).rows[0];
  if (!rfq) throw new NotFoundError(`RFQ #${rfq_id} not found`);
  if (['awarded', 'closed', 'cancelled', 'void'].includes(rfq.status)) throw new ConflictError('RFQ is no longer open for quotations');
  if (rfq.due_date && new Date(rfq.due_date).getTime() < Date.now() - 86400000) throw new BadRequestError('RFQ quotation deadline has passed');
  const invited = (await q('SELECT * FROM rfq_vendors WHERE rfq_id = $1', [rfq_id])).rows
    .some((v) => toNum(v.supplier_id) === toNum(supplier_id));
  if (!invited) throw new BadRequestError('Supplier was not invited to this RFQ');
  const duplicate = (await q(
    'SELECT * FROM supplier_quotations WHERE rfq_id = $1 AND supplier_id = $2',
    [rfq_id, supplier_id]
  )).rows[0];
  if (duplicate) throw new ConflictError('This vendor already quoted on the RFQ');

  const rfqLines = (await q('SELECT * FROM rfq_lines WHERE rfq_id = $1', [rfq_id])).rows;
  const expected = new Set(rfqLines.map((line) => toNum(line.id)));
  const offered = lines.map((line) => toNum(line.rfq_line_id));
  if (offered.length !== expected.size || new Set(offered).size !== expected.size || offered.some((id) => !expected.has(id))) {
    throw new BadRequestError('Quotation must cover each line of this RFQ exactly once');
  }
  for (const line of lines) {
    const source = rfqLines.find((r) => toNum(r.id) === toNum(line.rfq_line_id));
    if (line.material_id != null && toNum(line.material_id) !== toNum(source.material_id)) {
      throw new BadRequestError('Quotation material does not match its RFQ line');
    }
  }
  const subtotal = round2(lines.reduce((s, l) => s + toNum(l.quantity) * toNum(l.unit_price), 0));
  const tax = round2(subtotal * toNum(tax_pct) / 100);
  const quotationNumber = await nextNumber(q, 'supplier_quotations', 'quotation_number', 'Q');

  const r = await q(
    `INSERT INTO supplier_quotations
       (quotation_number, rfq_id, supplier_id, total_price, tax_pct, tax_amount, payment_terms,
        delivery_terms, lead_time_days, warranty_months, valid_until, compliant, deviations,
        technical_score, commercial_score, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'submitted', $16) RETURNING *`,
    [quotationNumber, rfq_id, supplier_id, round2(subtotal + tax), tax_pct, tax,
     payment_terms, delivery_terms, lead_time_days, warranty_months, valid_until,
     compliant !== false, JSON.stringify(deviations || []), technical_score, commercial_score, created_by]
  );
  const quotation = r.rows[0];
  for (const line of lines) {
    const rfqLine = rfqLines.find((rl) => rl.id === toNum(line.rfq_line_id)) || null;
    await q(
      `INSERT INTO supplier_quotation_lines
         (quotation_id, rfq_line_id, material_id, quantity, unit_price, total_price, delivery_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [quotation.id, line.rfq_line_id || null,
       line.material_id || (rfqLine ? rfqLine.material_id : null),
       line.quantity, line.unit_price || 0, round2(toNum(line.quantity) * toNum(line.unit_price)),
       line.delivery_days || null]
    );
  }
  await q("UPDATE rfq_vendors SET status = 'quoted' WHERE rfq_id = $1 AND supplier_id = $2", [rfq_id, supplier_id]);
  return quotation;
}

// The commercial comparison matrix. Columns: compliant, lead time, unit
// price, total price, payment/delivery terms, tax, warranty, deviations,
// technical/commercial score.
async function buildBidComparison(q, rfqId, opts = {}) {
  const rfq = (await q('SELECT * FROM rfqs WHERE id = $1', [rfqId])).rows[0];
  if (!rfq) throw svcError(404, 'record_not_found', `RFQ #${rfqId} not found`);
  const quotations = (await q('SELECT * FROM supplier_quotations WHERE rfq_id = $1 ORDER BY id', [rfqId])).rows;

  const rows = [];
  for (const quotation of quotations) {
    const supplier = (await q('SELECT * FROM suppliers WHERE id = $1', [quotation.supplier_id])).rows[0];
    const qlines = (await q('SELECT * FROM supplier_quotation_lines WHERE quotation_id = $1', [quotation.id])).rows;
    const lineCount = qlines.length || 1;
    rows.push({
      quotation_id: quotation.id,
      supplier_id: quotation.supplier_id,
      supplier_name: supplier ? (supplier.name_en || supplier.name_ar || supplier.code) : `supplier #${quotation.supplier_id}`,
      quotation_number: quotation.quotation_number,
      compliant: quotation.compliant !== false,
      lead_time_days: quotation.lead_time_days,
      unit_price: qlines.length ? round2(qlines.reduce((s, l) => s + toNum(l.unit_price), 0) / lineCount) : null,
      total_price: quotation.total_price,
      payment_terms: quotation.payment_terms,
      delivery_terms: quotation.delivery_terms,
      tax_amount: quotation.tax_amount,
      warranty_months: quotation.warranty_months,
      deviations: quotation.deviations,
      technical_score: quotation.technical_score,
      commercial_score: quotation.commercial_score,
    });
  }

  // Recommendation: best compliant quote — commercial score first, then the
  // lowest total price as the tiebreak.
  const compliantRows = rows.filter((r) => r.compliant);
  const best = compliantRows.slice().sort((a, b) => {
    const ac = toNum(a.commercial_score);
    const bc = toNum(b.commercial_score);
    if (ac !== bc) return bc - ac;
    return toNum(a.total_price) - toNum(b.total_price);
  })[0] || null;

  const comparison = { rfq_id: rfqId, rfq_number: rfq.rfq_number, rows };
  const recommendation = best ? {
    quotation_id: best.quotation_id, supplier_id: best.supplier_id, supplier_name: best.supplier_name, total_price: best.total_price,
    reason: 'highest commercial score among compliant quotes; lowest total price as tiebreak',
    reason_code: 'highest_commercial_score_lowest_price_tiebreak', reason_params: {},
  } : null;

  if (opts.persist !== false) {
    await q(
      'INSERT INTO bid_comparisons (rfq_id, comparison, recommendation, created_by) VALUES ($1, $2, $3, $4)',
      [rfqId, JSON.stringify(comparison), JSON.stringify(recommendation || {}), opts.createdBy || null]
    );
  }
  return { ...comparison, recommendation };
}

// Vendor-scoped view: a vendor's portal may NEVER see a competitor's quote —
// only its own quotation and the comparison metadata stripped of competitors.
async function quotationsForVendor(q, rfqId, supplierId) {
  const mine = (await q(
    'SELECT * FROM supplier_quotations WHERE rfq_id = $1 AND supplier_id = $2',
    [rfqId, supplierId]
  )).rows;
  return mine;
}

async function awardRfq(q, rfqId, quotationId, user) {
  const rfq = (await q('SELECT * FROM rfqs WHERE id = $1', [rfqId])).rows[0];
  if (!rfq) throw svcError(404, 'record_not_found', `RFQ #${rfqId} not found`);
  const quotation = (await q('SELECT * FROM supplier_quotations WHERE id = $1 AND rfq_id = $2', [quotationId, rfqId])).rows[0];
  if (!quotation) throw svcError(400, 'invalid_input', `Quotation #${quotationId} is not on RFQ #${rfqId}`);
  if (quotation.compliant === false) throw svcError(400, 'invalid_input', 'A non-compliant quotation cannot be awarded');

  await q('UPDATE supplier_quotations SET awarded = $1, status = $2 WHERE id = $3', [true, 'awarded', quotationId]);
  await q('UPDATE supplier_quotations SET status = $1 WHERE rfq_id = $2 AND id != $3', ['not_awarded', rfqId, quotationId]);
  await q('UPDATE rfqs SET status = $1, awarded_quotation_id = $2, updated_at = $3 WHERE id = $4', ['awarded', quotationId, new Date(), rfqId]);
  return (await q('SELECT * FROM supplier_quotations WHERE id = $1', [quotationId])).rows[0];
}

// ---------------------------------------------------------------------------
// Purchase order
// ---------------------------------------------------------------------------

async function createPurchaseOrder(q, {
  supplier_id, purchase_request_id = null, project_id = null, warehouse_id = null,
  needed_by = null, tolerance_pct = 5, taxes = 0, freight = 0, approved_charges = 0,
  payment_terms = null, delivery_terms = null, lines = [], created_by = null, source_key = null,
}) {
  if (!Array.isArray(lines) || lines.length === 0) throw svcError(400, 'invalid_input', 'A purchase order needs at least one line');
  const orderNumber = await nextNumber(q, 'purchase_orders', 'order_number', 'PO');
  const r = await q(
    `INSERT INTO purchase_orders
       (order_number, supplier_id, project_id, material_id, quantity, unit_price, total_amount, unit,
        status, needed_by, source_type, source_key, purchase_request_id, taxes, freight, approved_charges,
        tolerance_pct, payment_terms, delivery_terms, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'draft', $9, 'manual', $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING *`,
    [orderNumber, supplier_id, project_id, null, 0, 0, 0, null, needed_by || null, source_key,
     purchase_request_id, taxes, freight, approved_charges, tolerance_pct, payment_terms, delivery_terms, created_by]
  );
  const po = r.rows[0];
  for (const line of lines) {
    await q(
      `INSERT INTO purchase_order_lines
         (purchase_order_id, material_id, description, quantity, unit, unit_rate, discount, needed_by, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [po.id, line.material_id || null, line.description || null, line.quantity, line.unit || null,
       line.unit_rate || 0, line.discount || 0, line.needed_by || null, line.notes || null]
    );
  }
  const enriched = await recomputePoTotals(q, po.id);
  return enriched;
}

// PO Line Net = Qty × Unit Rate − Discount; PO Total = Σ(Line Net) + Taxes +
// Freight + Approved Charges. The stored total is ALWAYS derived here.
async function recomputePoTotals(q, poId) {
  const lines = (await q('SELECT * FROM purchase_order_lines WHERE purchase_order_id = $1 ORDER BY id', [poId])).rows;
  const po = (await q('SELECT * FROM purchase_orders WHERE id = $1', [poId])).rows[0];
  const total = poTotal(lines, po || {});
  const poTotalQty = lines.reduce((s, l) => s + toNum(l.quantity), 0);
  await q(
    'UPDATE purchase_orders SET quantity = $1, unit_price = $2, total_amount = $3, updated_at = $4 WHERE id = $5',
    [round3(poTotalQty), lines.length ? round2(total / Math.max(poTotalQty, 1e-9)) : 0, total, new Date(), poId]
  );
  return { ...po, quantity: round3(poTotalQty), total_amount: total, lines };
}

async function issuePurchaseOrder(q, poId, user) {
  // Issue = start the approval chain: the workflow state machine runs
  // Draft → Commercial/Procurement Approval → Financial Authority → Issued.
  const po = (await q('SELECT * FROM purchase_orders WHERE id = $1', [poId])).rows[0];
  if (!po) throw svcError(404, 'record_not_found', `Purchase order #${poId} not found`);
  if (po.status !== 'draft') throw svcError(409, 'invalid_state', `PO is in state ${po.status} — only Draft can enter approval`);
  if (po.workflow_instance_id != null) throw svcError(409, 'invalid_state', 'PO already has a workflow');

  const instance = await workflowEngine.startWorkflow('po', 'purchase_order', po.id, {
    module_name: 'purchase_order',
    requester_id: user.id,
    project_id: po.project_id,
    amount: toNum(po.total_amount),
    supplier_id: po.supplier_id,
    request_type: 'purchase_order',
  }, { query: q });

  await q('UPDATE purchase_orders SET workflow_instance_id = $1, updated_at = $2 WHERE id = $3',
    [instance.instance.id, new Date(), poId]);
  // The workflow sits at the Draft step — the requester's decision moves the
  // PO into the Commercial/Procurement Approval state.
  const status = await syncStatusFromWorkflow(q, 'purchase_order', poId);
  return { ...instance, status };
}

async function poDeliveryTotals(q, poId) {
  const poLines = (await q('SELECT * FROM purchase_order_lines WHERE purchase_order_id = $1', [poId])).rows;
  let ordered = 0;
  let delivered = 0;
  let accepted = 0;
  for (const l of poLines) {
    ordered += toNum(l.quantity);
    delivered += toNum(l.delivered_quantity);
    accepted += toNum(l.accepted_quantity);
  }
  return { ordered: round3(ordered), delivered: round3(delivered), accepted: round3(accepted) };
}

// ---------------------------------------------------------------------------
// Deliveries → MIR → GRN (the Phase 10 gate)
// ---------------------------------------------------------------------------

async function createDelivery(q, {
  purchase_order_id, warehouse_id, delivery_date = null, lines = [], received_by = null,
}) {
  // The PO row and its lines are locked for the rest of the transaction: concurrent deliveries against the
  // same PO queue here, so the cumulative check below reads the true delivered quantity.
  const po = (await q('SELECT * FROM purchase_orders WHERE id = $1 FOR UPDATE', [purchase_order_id])).rows[0];
  if (!po) throw svcError(404, 'record_not_found', `Purchase order #${purchase_order_id} not found`);
  if (!PO_OPEN_STATUSES.includes(po.status)) throw svcError(409, 'invalid_state', `PO is ${po.status} — deliveries require an issued/open PO`);

  const poLines = (await q('SELECT * FROM purchase_order_lines WHERE purchase_order_id = $1 ORDER BY id FOR UPDATE', [purchase_order_id])).rows;
  // Several delivery lines may hit one PO line: check the sum, not each line on its own.
  const requested = new Map();
  for (const line of lines) {
    const poLine = poLines.find((pl) => pl.id === toNum(line.purchase_order_line_id));
    if (!poLine) throw svcError(400, 'invalid_input', `Delivery line does not reference a PO line of PO #${purchase_order_id}`);
    requested.set(poLine.id, round3((requested.get(poLine.id) || 0) + toNum(line.quantity)));
  }
  for (const [poLineId, qty] of requested) {
    const poLine = poLines.find((pl) => pl.id === poLineId);
    const deliveredCum = round3(toNum(poLine.delivered_quantity) + qty);
    const maxAllowed = round3(toNum(poLine.quantity) * (1 + toNum(po.tolerance_pct) / 100));
    if (deliveredCum > maxAllowed + 1e-9) {
      throw svcError(400, 'amount_exceeds_limit', `Delivered cumulative ${deliveredCum} exceeds ordered ${toNum(poLine.quantity)} + tolerance ${toNum(po.tolerance_pct)}% for PO line #${poLineId}`);
    }
  }

  const deliveryNumber = await nextNumber(q, 'deliveries', 'delivery_number', 'DLV');
  const r = await q(
    `INSERT INTO deliveries (delivery_number, purchase_order_id, supplier_id, warehouse_id, delivery_date, status, received_by)
     VALUES ($1, $2, $3, $4, $5, 'received', $6) RETURNING *`,
    [deliveryNumber, purchase_order_id, po.supplier_id, warehouse_id, delivery_date || new Date().toISOString().slice(0, 10), received_by]
  );
  const delivery = r.rows[0];
  const deliveredNow = new Map(poLines.map((pl) => [pl.id, toNum(pl.delivered_quantity)]));
  for (const line of lines) {
    const poLine = poLines.find((pl) => pl.id === toNum(line.purchase_order_line_id));
    const lineMaterial = line.material_id || (poLine ? poLine.material_id : null);
    // Lots (5.3): lot data on the line, or any lot-tracked material, opens a lot for this receipt.
    let lotId = null;
    if (lineMaterial != null && (line.lot_number || line.expiry_date || (await inventoryLots.isLotTracked(q, lineMaterial)))) {
      const lot = await inventoryLots.getOrCreateLot(q, {
        warehouse_id, material_id: lineMaterial, lot_number: line.lot_number || `DLV-${deliveryNumber}`,
        batch_number: line.batch_number || null, supplier_id: po.supplier_id, manufactured_date: line.manufactured_date || null,
        received_date: delivery.delivery_date, expiry_date: line.expiry_date || null, created_by: received_by,
      });
      lotId = lot.id;
    }
    await q(
      `INSERT INTO delivery_lines (delivery_id, purchase_order_line_id, material_id, quantity, notes, lot_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [delivery.id, line.purchase_order_line_id, lineMaterial, line.quantity, line.notes || null, lotId]
    );
    // Ledger: received-but-uninspected → quarantine bucket (Phase 10 gate).
    await inventoryEngine.createMovement(q, {
      lot_id: lotId,
      warehouse_id, material_id: lineMaterial,
      movement_type: 'quarantine', quantity: line.quantity,
      // The receipt is valued at the PO line's committed rate, so the weighted average (and every later issue)
      // carries a cost. Without it the stock entered at 0 and issued at 0.
      unit_cost: poLine ? poLine.unit_rate : null,
      reference_type: 'delivery', reference_id: delivery.id, created_by: received_by,
    });
    deliveredNow.set(poLine.id, round3(deliveredNow.get(poLine.id) + toNum(line.quantity)));
    await q(
      'UPDATE purchase_order_lines SET delivered_quantity = $1 WHERE id = $2',
      [deliveredNow.get(poLine.id), line.purchase_order_line_id]
    );
  }
  // The delivered states of the catalog are driven by real quantities.
  const totals = await poDeliveryTotals(q, purchase_order_id);
  const deliveryStatus = totals.delivered >= totals.ordered && totals.ordered > 0 ? 'fully_delivered' : 'partially_delivered';
  await q('UPDATE purchase_orders SET status = $1, updated_at = $2 WHERE id = $3', [deliveryStatus, new Date(), purchase_order_id]);
  return delivery;
}

async function createMir(q, { delivery_id, lines = null, created_by = null }) {
  const delivery = (await q(
    `SELECT d.*, po.project_id AS purchase_project_id FROM deliveries d
      JOIN purchase_orders po ON po.id = d.purchase_order_id WHERE d.id = $1`, [delivery_id]
  )).rows[0];
  if (!delivery) throw svcError(404, 'record_not_found', `Delivery #${delivery_id} not found`);
  const existing = (await q('SELECT * FROM material_inspection_requests WHERE delivery_id = $1', [delivery_id])).rows[0];
  if (existing) throw svcError(409, 'invalid_state', `Delivery #${delivery_id} already has MIR #${existing.mir_number}`);

  const deliveryLines = (await q('SELECT * FROM delivery_lines WHERE delivery_id = $1', [delivery_id])).rows;
  const mirNumber = await nextNumber(q, 'material_inspection_requests', 'mir_number', 'MIR');
  const r = await q(
    `INSERT INTO material_inspection_requests
       (mir_number, purchase_order_id, delivery_id, supplier_id, warehouse_id, project_id, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7) RETURNING *`,
    [mirNumber, delivery.purchase_order_id, delivery_id, delivery.supplier_id, delivery.warehouse_id, delivery.purchase_project_id, created_by]
  );
  const mir = r.rows[0];
  const sourceLines = Array.isArray(lines) && lines.length ? lines
    : deliveryLines.map((dl) => ({ delivery_line_id: dl.id, purchase_order_line_id: dl.purchase_order_line_id, material_id: dl.material_id, quantity: dl.quantity }));
  for (const line of sourceLines) {
    await q(
      `INSERT INTO mir_lines (mir_id, delivery_line_id, purchase_order_line_id, material_id, quantity, accepted_quantity, rejected_quantity)
       VALUES ($1, $2, $3, $4, $5, 0, 0)`,
      [mir.id, line.delivery_line_id || null, line.purchase_order_line_id || null, line.material_id || null, line.quantity]
    );
  }
  return mir;
}

// MIR decision — ties directly into Phase 10's quarantine gate: accepted
// quantities post quarantine_release movements (usable stock); rejected
// quantities are written off from quarantine (never usable).
async function decideMir(q, mirId, user, decision, { accepted = null, notes = null } = {}) {
  const mir = (await q('SELECT * FROM material_inspection_requests WHERE id = $1', [mirId])).rows[0];
  if (!mir) throw svcError(404, 'record_not_found', `MIR #${mirId} not found`);
  if (mir.status !== 'pending') throw svcError(409, 'invalid_state', `MIR is already ${mir.status}`);
  if (!['accept', 'reject'].includes(decision)) throw svcError(400, 'invalid_input', `Invalid MIR decision: ${decision}`);

  const mirLines = (await q('SELECT * FROM mir_lines WHERE mir_id = $1 ORDER BY id', [mirId])).rows;
  if (mirLines.length === 0) throw new Error('MIR has no lines');

  // 1. Work out the outcome without writing anything.
  const plan = [];
  let acceptedQty = 0;
  let inspectedQty = 0;
  for (const line of mirLines) {
    const inspected = toNum(line.quantity);
    const lineAccepted = decision === 'reject'
      ? 0
      : round3(accepted && accepted[line.id] != null ? toNum(accepted[line.id]) : inspected);
    if (lineAccepted < 0 || lineAccepted > inspected + 1e-9) {
      throw svcError(400, 'amount_exceeds_limit', `Accepted quantity ${lineAccepted} is outside MIR line #${line.id} quantity ${inspected}`);
    }
    plan.push({ line, lineAccepted, rejected: round3(inspected - lineAccepted) });
    inspectedQty = round3(inspectedQty + inspected);
    acceptedQty = round3(acceptedQty + lineAccepted);
  }
  const status = acceptedQty === 0 ? 'rejected'
    : acceptedQty < inspectedQty ? 'partially_accepted' : 'accepted';

  // 2. Lock the PO lines (same order as createDelivery), then claim the MIR. Only the caller whose UPDATE
  //    returns the row posts movements, so two decisions can never both release the same quarantined stock.
  const poLineIds = [...new Set(plan.map((p) => p.line.purchase_order_line_id).filter((id) => id != null))].sort((x, y) => x - y);
  if (poLineIds.length) await q('SELECT id FROM purchase_order_lines WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [poLineIds]);
  const claimed = (await q(
    `UPDATE material_inspection_requests SET status = $1, inspected_by = $2, decided_at = $3, notes = $4,
            supplier_collection_status = $6
      WHERE id = $5 AND status = 'pending' RETURNING *`,
    // C-PROC-002: any rejected quantity leaves a minimal "supplier to collect" record on the MIR (no return document).
    [status, user ? user.id : null, new Date(), notes, mirId, acceptedQty < inspectedQty ? 'pending_collection' : null]
  )).rows[0];
  if (!claimed) throw new ConflictError('MIR is already decided');

  // 3. Post the movements and bookkeeping.
  for (const { line, lineAccepted, rejected } of plan) {
    // The decision acts on the lot the delivery line opened (5.3), so the lot's own quarantine clears.
    const lotRow = line.delivery_line_id == null ? null
      : (await q('SELECT lot_id FROM delivery_lines WHERE id = $1', [line.delivery_line_id])).rows[0];
    const lotId = lotRow ? lotRow.lot_id : null;
    if (lineAccepted > 0) {
      await inventoryEngine.createMovement(q, {
        warehouse_id: mir.warehouse_id, material_id: line.material_id,
        movement_type: 'quarantine_release', quantity: lineAccepted, lot_id: lotId,
        reference_type: 'mir', reference_id: mirId, created_by: user ? user.id : null,
      });
    }
    if (rejected > 0) {
      await inventoryEngine.createMovement(q, {
        warehouse_id: mir.warehouse_id, material_id: line.material_id,
        movement_type: 'quarantine_reject', quantity: rejected, lot_id: lotId,
        reference_type: 'mir', reference_id: mirId, created_by: user ? user.id : null,
      });
    }
    await q(
      'UPDATE mir_lines SET accepted_quantity = $1, rejected_quantity = $2 WHERE id = $3',
      [lineAccepted, rejected, line.id]
    );
    if (line.purchase_order_line_id != null && lineAccepted > 0) {
      const poLine = (await q('SELECT * FROM purchase_order_lines WHERE id = $1', [line.purchase_order_line_id])).rows[0];
      if (poLine) {
        await q(
          'UPDATE purchase_order_lines SET accepted_quantity = $1 WHERE id = $2',
          [round3(toNum(poLine.accepted_quantity) + lineAccepted), line.purchase_order_line_id]
        );
      }
    }
  }
  return (await q('SELECT * FROM material_inspection_requests WHERE id = $1', [mirId])).rows[0];
}

// C-PROC-002: the supplier has collected the rejected goods. Stock-neutral (the write-off already happened at
// the MIR decision) and no GL effect - it only closes the "supplier to collect" record, with an optional note.
async function markSupplierCollected(q, mirId, user, { note = null } = {}) {
  const mir = (await q('SELECT * FROM material_inspection_requests WHERE id = $1 FOR UPDATE', [mirId])).rows[0];
  if (!mir) throw svcError(404, 'record_not_found', `MIR #${mirId} not found`);
  if (mir.supplier_collection_status !== 'pending_collection') {
    throw svcError(409, 'invalid_state', 'This MIR has no rejected goods awaiting supplier collection');
  }
  return (await q(
    `UPDATE material_inspection_requests
        SET supplier_collection_status = 'collected', supplier_collection_note = $2,
            supplier_collection_updated_at = NOW(), supplier_collection_updated_by = $3
      WHERE id = $1 RETURNING *`,
    [mirId, note, user ? user.id : null]
  )).rows[0];
}

// GRN — only for MIR-accepted quantities. Documents the acceptance; the
// usable stock already moved at MIR accept (quarantine_release), so the GRN
// posts no second movement (accepted-cumulative bookkeeping only).
async function createGrn(q, { mir_id, warehouse_id, created_by = null, received_by = null }) {
  // The MIR row lock serialises concurrent GRN creation for the same MIR.
  const mir = (await q('SELECT * FROM material_inspection_requests WHERE id = $1 FOR UPDATE', [mir_id])).rows[0];
  if (!mir) throw svcError(404, 'record_not_found', `MIR #${mir_id} not found`);
  if (!['accepted', 'partially_accepted'].includes(mir.status)) {
    throw svcError(409, 'invalid_state', `MIR ${mir.status} — a GRN can only be created for MIR-accepted quantities`);
  }
  const existingGrn = (await q('SELECT * FROM goods_receipt_notes WHERE mir_id = $1', [mir_id])).rows[0];
  if (existingGrn) throw svcError(409, 'invalid_state', `MIR #${mir_id} already has GRN #${existingGrn.grn_number}`);

  const mirLines = (await q('SELECT * FROM mir_lines WHERE mir_id = $1', [mir_id])).rows;
  const acceptedLines = mirLines.filter((l) => toNum(l.accepted_quantity) > 0);
  if (acceptedLines.length === 0) throw svcError(409, 'invalid_state', 'MIR has no accepted quantities');

  // Enforce: accepted cumulative ≤ delivered cumulative ≤ ordered + tolerance.
  const po = (await q('SELECT * FROM purchase_orders WHERE id = $1', [mir.purchase_order_id])).rows[0];
  for (const line of acceptedLines) {
    const poLine = (await q('SELECT * FROM purchase_order_lines WHERE id = $1', [line.purchase_order_line_id])).rows[0];
    const ok = grnConstraintOk({
      ordered: poLine.quantity,
      deliveredCumulative: poLine.delivered_quantity,
      acceptedCumulative: toNum(poLine.accepted_quantity),
      tolerancePct: po ? po.tolerance_pct : 5,
    });
    if (!ok) {
      throw new Error(`GRN constraint violated on PO line #${line.purchase_order_line_id}: accepted ${poLine.accepted_quantity} > delivered ${poLine.delivered_quantity} or ordered ${poLine.quantity} + tolerance`);
    }
  }

  const grnNumber = await nextNumber(q, 'goods_receipt_notes', 'grn_number', 'GRN');
  const r = await q(
    `INSERT INTO goods_receipt_notes
       (grn_number, purchase_order_id, delivery_id, mir_id, warehouse_id, status, received_by, created_by)
     VALUES ($1, $2, $3, $4, $5, 'posted', $6, $7) RETURNING *`,
    [grnNumber, mir.purchase_order_id, mir.delivery_id, mir.id, mir.warehouse_id, received_by || created_by, created_by]
  );
  const grn = r.rows[0];
  for (const line of acceptedLines) {
    await q(
      `INSERT INTO grn_lines (grn_id, mir_line_id, purchase_order_line_id, material_id, quantity, unit)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [grn.id, line.id, line.purchase_order_line_id, line.material_id, line.accepted_quantity, null]
    );
  }
  // Phase 3.1 accrual rule: stocked materials accrue their cost HERE, at the GRN, inside this same
  // transaction (idempotent on (source_type, source_id) — migration 0018). Service lines accrue when
  // their supplier invoice is approved, never here.
  await costAccrual.accrueGrnCost(q, grn, { userId: created_by });
  return grn;
}

// Supplier invoice approval (Phase 3.1): the accrual point for services. The claim is atomic
// (UPDATE ... WHERE status = 'received' RETURNING) so two concurrent approvals cannot both accrue;
// the accrual and its ledger entry commit or roll back with the approval. An invoice whose goods
// already accrued at the GRN accrues nothing here (no double count).
async function approveSupplierInvoice(q, invoiceId, user, { overrideReason = null } = {}) {
  const invoice = (await q('SELECT * FROM supplier_invoices WHERE id = $1 FOR UPDATE', [invoiceId])).rows[0];
  if (!invoice) throw new NotFoundError(`Supplier invoice #${invoiceId} not found`);
  if (invoice.status === 'approved') throw new ConflictError('Supplier invoice is already approved');
  if (invoice.status === 'received') await assertNotRejected(q, invoice);
  const matchOverride = invoice.status === 'received' ? await requireMatchOrOverride(q, invoice, user, overrideReason) : null;
  const claimed = (await q(
    `UPDATE supplier_invoices
        SET status = 'approved', approved_by = $2, approved_at = NOW()
      WHERE id = $1 AND status = 'received' RETURNING *`,
    [invoiceId, user ? user.id : null]
  )).rows[0];
  if (!claimed) {
    if (invoice.status === 'received') throw new ConflictError('Supplier invoice is already approved');
    throw new ConflictError(`Supplier invoice is ${invoice.status} — only a received invoice can be approved`);
  }
  const accrual = await costAccrual.accrueSupplierInvoiceCost(q, claimed, { userId: user ? user.id : null });
  return { invoice: claimed, accrual, match_override: matchOverride };
}

// A rejection in the invoice workflow is final: the invoice is neither approved nor paid until it is resubmitted
// (POST /invoices/:id/workflow/start, which opens a new review).
async function assertNotRejected(q, invoice) {
  if (invoice.workflow_instance_id == null) return;
  const workflow = (await q('SELECT status FROM workflow_instances WHERE id = $1', [invoice.workflow_instance_id])).rows[0];
  if (workflow && workflow.status === 'rejected') {
    throw svcError(409, 'supplier_invoice_rejected', `Supplier invoice ${invoice.invoice_number} was rejected; resubmit it before approving or paying it`, { supplier_invoice_id: invoice.id });
  }
}

// Who may approve an invoice that does not match its order and receipts, and only with a written reason.
const MATCH_OVERRIDE_ROLES = new Set(['owner', 'admin', 'owner_ceo', 'coo', 'finance_manager']);

// The match is worked out again here (goods may have arrived or gone back since the invoice was recorded). An exception
// cleared in the AP review queue is resolved; any other blocks the approval. Returns the override, or null.
async function requireMatchOrOverride(q, invoice, user, overrideReason) {
  const { exceptions } = await threeWayMatch(q, invoice.id);
  const cleared = new Set((await q("SELECT exception_type FROM ap_review_queue WHERE supplier_invoice_id = $1 AND status = 'cleared'", [invoice.id])).rows.map((r) => r.exception_type));
  const open = exceptions.filter((e) => !cleared.has(e.type));
  if (!open.length) return null;
  const types = [...new Set(open.map((e) => e.type))];
  const reason = String(overrideReason || '').trim();
  if (reason.length < 3) {
    throw svcError(409, 'supplier_invoice_match_exception', `Supplier invoice ${invoice.invoice_number} does not match its order and receipts: ${open.map((e) => e.detail).join('; ')}`, { supplier_invoice_id: invoice.id, exceptions: types });
  }
  const po = invoice.purchase_order_id == null ? null : (await q('SELECT project_id FROM purchase_orders WHERE id = $1', [invoice.purchase_order_id])).rows[0];
  const projectId = po ? po.project_id : null;
  const holdsRole = user && (MATCH_OVERRIDE_ROLES.has(user.role) || (await policy.loadUserPolicy(user.id, q))
    .some((g) => MATCH_OVERRIDE_ROLES.has(g.role_key) && (g.project_id == null || Number(g.project_id) === Number(projectId))));
  if (!holdsRole) {
    throw svcError(403, 'supplier_invoice_override_forbidden', 'Only the owner, the COO or the finance manager can approve an invoice that does not match', { supplier_invoice_id: invoice.id, exceptions: types });
  }
  await policy.recordAuditEvent({ entity: 'supplier_invoice', entityId: invoice.id, action: 'match_override', after: { reason, exceptions: open }, userId: user.id, projectId }, { query: q });
  return { reason, exceptions: types };
}

// Supplier return — draws the material back out of stock (Phase 10 ledger). A return is checked against what
// the GRN accepted and not yet returned, and decrements it (grn_lines.returned_quantity) and the PO line's
// accepted quantity, all under row locks.
async function createSupplierReturn(q, { grn_id, reason = null, lines = [], created_by = null }) {
  const grn = (await q('SELECT * FROM goods_receipt_notes WHERE id = $1', [grn_id])).rows[0];
  if (!grn) throw Object.assign(new Error(`GRN #${grn_id} not found`), { status: 404, error_code: 'grn_not_found' });
  const po = (await q('SELECT * FROM purchase_orders WHERE id = $1', [grn.purchase_order_id])).rows[0];

  // Lock the PO lines first (the order every other flow uses), then the GRN lines.
  const grnLines = (await q('SELECT * FROM grn_lines WHERE grn_id = $1 ORDER BY id', [grn_id])).rows;
  const poLineIds = [...new Set(grnLines.map((l) => l.purchase_order_line_id).filter((id) => id != null))].sort((x, y) => x - y);
  if (poLineIds.length) await q('SELECT id FROM purchase_order_lines WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [poLineIds]);
  const locked = (await q(`SELECT gl.*, dl.lot_id
      FROM grn_lines gl
      LEFT JOIN mir_lines ml ON ml.id = gl.mir_line_id
      LEFT JOIN delivery_lines dl ON dl.id = ml.delivery_line_id
      WHERE gl.grn_id = $1 ORDER BY gl.id FOR UPDATE OF gl`, [grn_id])).rows;

  // Allocate each requested quantity across the GRN lines of that material.
  const returnedNow = new Map(locked.map((l) => [l.id, toNum(l.returned_quantity)]));
  const allocations = [];
  for (const line of lines) {
    let remaining = round3(toNum(line.quantity));
    const tracked = await inventoryLots.isLotTracked(q, line.material_id);
    if (tracked && line.grn_line_id == null) {
      throw Object.assign(new Error('Lot-tracked supplier returns must name the GRN line being returned'), { status: 400, error_code: 'return_grn_line_required' });
    }
    const candidates = locked.filter((l) => toNum(l.material_id) === toNum(line.material_id)
      && (line.grn_line_id == null || toNum(l.id) === toNum(line.grn_line_id))
      && (line.lot_id == null || toNum(l.lot_id) === toNum(line.lot_id)));
    if (tracked && candidates.some((l) => l.lot_id == null)) {
      throw Object.assign(new Error('The selected GRN line has no recorded stock lot'), { status: 409, error_code: 'return_source_lot_missing' });
    }
    const returnable = round3(candidates.reduce((sum, l) => sum + toNum(l.quantity) - returnedNow.get(l.id), 0));
    if (remaining > returnable + 1e-9) {
      throw Object.assign(new Error(`Cannot return ${remaining} of material #${line.material_id}: only ${returnable} accepted on GRN #${grn_id} is returnable`), {
        status: 400, error_code: 'supplier_return_exceeds_returnable',
        error_params: { material_id: line.material_id, requested: remaining, returnable, grn_id },
      });
    }
    for (const gl of candidates) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, round3(toNum(gl.quantity) - returnedNow.get(gl.id)));
      if (take <= 0) continue;
      returnedNow.set(gl.id, round3(returnedNow.get(gl.id) + take));
      allocations.push({ grnLine: gl, quantity: round3(take), material_id: line.material_id, notes: line.notes || null });
      remaining = round3(remaining - take);
    }
  }

  const returnNumber = await nextNumber(q, 'supplier_returns', 'return_number', 'SRN');
  const r = await q(
    `INSERT INTO supplier_returns (return_number, purchase_order_id, grn_id, supplier_id, warehouse_id, reason, status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'returned', $7) RETURNING *`,
    [returnNumber, grn.purchase_order_id, grn_id, po ? po.supplier_id : null, grn.warehouse_id, reason, created_by]
  );
  const supplierReturn = r.rows[0];
  for (const allocation of allocations) {
    await q(
      `INSERT INTO supplier_return_lines (supplier_return_id, material_id, quantity, notes, grn_line_id, lot_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [supplierReturn.id, allocation.material_id, allocation.quantity, allocation.notes, allocation.grnLine.id, allocation.grnLine.lot_id]
    );
    await inventoryEngine.createMovement(q, {
      warehouse_id: grn.warehouse_id, material_id: allocation.material_id,
      movement_type: 'supplier_return', quantity: allocation.quantity, lot_id: allocation.grnLine.lot_id,
      reference_type: 'supplier_return', reference_id: supplierReturn.id, created_by,
    });
  }
  for (const { grnLine, quantity } of allocations) {
    await q('UPDATE grn_lines SET returned_quantity = $1 WHERE id = $2', [returnedNow.get(grnLine.id), grnLine.id]);
    if (grnLine.purchase_order_line_id != null) {
      const poLine = (await q('SELECT * FROM purchase_order_lines WHERE id = $1', [grnLine.purchase_order_line_id])).rows[0];
      if (poLine) {
        await q(
          'UPDATE purchase_order_lines SET accepted_quantity = $1 WHERE id = $2',
          [round3(Math.max(0, toNum(poLine.accepted_quantity) - quantity)), grnLine.purchase_order_line_id]
        );
      }
    }
  }
  // Decision 2: the return reverses its share of the GRN's accrued cost, in this same transaction.
  await costAccrual.reverseGrnCostForReturn(q, supplierReturn, allocations, { userId: created_by });
  return supplierReturn;
}

// ---------------------------------------------------------------------------
// Three-way match: invoice vs PO vs GRN
// ---------------------------------------------------------------------------

function matchInvoiceLine({ poLine = null, grnQuantity = 0, invoiceQuantity, invoiceUnitPrice, poUnitRate }) {
  const exceptions = [];
  if (!poLine) {
    exceptions.push({ type: 'missing_po_line', detail: 'invoice line does not reference a PO line' });
    return exceptions;
  }
  if (toNum(grnQuantity) <= 0) {
    exceptions.push({ type: 'missing_grn', detail: `no GRN acceptance for PO line #${poLine.id}` });
  }
  if (toNum(invoiceQuantity) > toNum(grnQuantity) + 1e-6) {
    exceptions.push({
      type: 'quantity_variance',
      detail: `invoiced ${toNum(invoiceQuantity)} exceeds GRN-accepted ${toNum(grnQuantity)}`,
    });
  }
  const poRate = toNum(poUnitRate != null ? poUnitRate : poLine.unit_rate);
  const variance = poRate > 0 ? Math.abs(toNum(invoiceUnitPrice) - poRate) / poRate : 0;
  if (variance > PRICE_VARIANCE_TOLERANCE) {
    exceptions.push({
      type: 'price_variance',
      detail: `invoice ${toNum(invoiceUnitPrice)} vs PO ${poRate} (${(variance * 100).toFixed(1)}% off)`,
    });
  }
  return exceptions;
}

async function recordSupplierInvoice(q, {
  supplier_id, purchase_order_id, invoice_number, invoice_date = null,
  total_amount = 0, tax_amount = 0, vat_recoverable = true, lines = [], created_by = null,
}) {
  const duplicate = (await q(
    'SELECT * FROM supplier_invoices WHERE supplier_id = $1 AND invoice_number = $2',
    [supplier_id, invoice_number]
  )).rows[0];
  if (duplicate) throw new ConflictError('Duplicate invoice: this supplier already submitted this invoice number');

  const r = await q(
    `INSERT INTO supplier_invoices
       (invoice_number, supplier_id, purchase_order_id, invoice_date, total_amount, tax_amount, status, created_by, vat_recoverable)
     VALUES ($1, $2, $3, $4, $5, $6, 'received', $7, $8) RETURNING *`,
    [invoice_number, supplier_id, purchase_order_id, invoice_date || new Date().toISOString().slice(0, 10),
     total_amount, tax_amount, created_by, vat_recoverable]
  );
  const invoice = r.rows[0];
  for (const line of lines) {
    await q(
      `INSERT INTO supplier_invoice_lines (supplier_invoice_id, purchase_order_line_id, material_id, quantity, unit_price, line_total)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [invoice.id, line.purchase_order_line_id || null, line.material_id || null,
       line.quantity, line.unit_price || 0, round2(toNum(line.quantity) * toNum(line.unit_price))]
    );
  }
  const match = await threeWayMatch(q, invoice.id);
  return { invoice, match };
}

async function threeWayMatch(q, invoiceId) {
  const invoice = (await q('SELECT * FROM supplier_invoices WHERE id = $1', [invoiceId])).rows[0];
  if (!invoice) throw svcError(404, 'record_not_found', `Supplier invoice #${invoiceId} not found`);
  const invLines = (await q('SELECT * FROM supplier_invoice_lines WHERE supplier_invoice_id = $1', [invoiceId])).rows;
  let grnLines = [];
  if (invoice.purchase_order_id != null) {
    // Only this PO's GRN lines, fetched by id (it used to load every GRN line and filter in JS).
    const grnIds = (await q('SELECT id FROM goods_receipt_notes WHERE purchase_order_id = $1', [invoice.purchase_order_id])).rows.map((r) => r.id);
    if (grnIds.length) grnLines = (await q('SELECT * FROM grn_lines WHERE grn_id = ANY($1::int[])', [grnIds])).rows;
  }
  // What can be billed is what was accepted and kept: goods sent back are not invoiceable.
  const grnQtyFor = (poLineId) => grnLines
    .filter((r) => r.purchase_order_line_id === poLineId)
    .reduce((s, r) => s + toNum(r.quantity) - toNum(r.returned_quantity), 0);

  const exceptions = [];
  const lineResults = [];
  let linesAtPoRate = 0;   // what the invoice's PO-linked lines are worth at the PO's own rates
  let hasPoLines = false;
  for (const line of invLines) {
    let poLine = null;
    if (line.purchase_order_line_id != null) {
      poLine = (await q('SELECT * FROM purchase_order_lines WHERE id = $1', [line.purchase_order_line_id])).rows[0] || null;
    }
    const ex = matchInvoiceLine({
      poLine,
      grnQuantity: poLine ? grnQtyFor(poLine.id) : 0,
      invoiceQuantity: line.quantity,
      invoiceUnitPrice: line.unit_price,
      poUnitRate: poLine ? poLine.unit_rate : null,
    });
    if (poLine && toNum(line.quantity) > toNum(poLine.delivered_quantity) + 1e-6 && !ex.some((e) => e.type === 'quantity_variance')) {
      ex.push({ type: 'quantity_variance', detail: `invoiced ${toNum(line.quantity)} exceeds delivered ${toNum(poLine.delivered_quantity)}` });
    }
    if (poLine) { hasPoLines = true; linesAtPoRate += toNum(line.quantity) * toNum(poLine.unit_rate); }
    lineResults.push({ line_id: line.id, exceptions: ex });
    exceptions.push(...ex);
  }

  // Tax mismatch: invoice tax vs PO taxes (2% tolerance).
  const po = invoice.purchase_order_id != null
    ? (await q('SELECT * FROM purchase_orders WHERE id = $1', [invoice.purchase_order_id])).rows[0]
    : null;
  if (po && toNum(po.taxes) > 0 && Math.abs(toNum(invoice.tax_amount) - toNum(po.taxes)) > Math.max(round2(toNum(po.taxes) * 0.02), 0.01)) {
    exceptions.push({
      type: 'tax_mismatch',
      detail: `invoice tax ${toNum(invoice.tax_amount)} vs PO taxes ${toNum(po.taxes)}`,
    });
  }
  // Invoice net vs what its lines are worth at the PO's rates (2% tolerance). Closeout A2.7: this used to compare the
  // invoice total with the WHOLE PO total, so every partial invoice (a partial delivery, goods returned, the second of
  // two invoices) was flagged as a price variance and sent to the AP review queue. Quantity over-billing is the line
  // check's job (invoiced > received and kept); this check is about money. An invoice with no PO-linked line falls
  // back to the PO total, as before.
  if (po) {
    const invoiceNet = hasPoLines ? toNum(invoice.total_amount) - toNum(invoice.tax_amount) : toNum(invoice.total_amount);
    const expected = hasPoLines ? round2(linesAtPoRate) : toNum(po.total_amount);
    if (Math.abs(invoiceNet - expected) > Math.max(round2(expected * 0.02), 0.01)) {
      exceptions.push({
        type: 'price_variance',
        detail: hasPoLines
          ? `invoice net ${round2(invoiceNet)} vs its lines at PO rates ${expected}`
          : `invoice total ${toNum(invoice.total_amount)} vs PO total ${toNum(po.total_amount)}`,
      });
    }
  }

  const matchStatus = exceptions.length === 0 ? 'matched' : 'exception';
  await q(
    'UPDATE supplier_invoices SET exceptions = $1, match_status = $2 WHERE id = $3',
    [JSON.stringify(exceptions), matchStatus, invoiceId]
  );
  return { match_status: matchStatus, exceptions, line_results: lineResults };
}

// ---------------------------------------------------------------------------
// Issue to a work package (the chain's last mile into Phase 8/10 execution)
// ---------------------------------------------------------------------------

async function issueMaterialToWorkPackage(q, {
  work_order_id, material_id, boq_item_id = null, quantity, warehouse_id, created_by = null,
}) {
  const balances = await inventoryEngine.getBalances(q, warehouse_id, material_id);
  if (balances.available < toNum(quantity)) {
    throw svcError(400, 'insufficient_stock', `Insufficient stock: ${balances.available} available, ${quantity} requested`);
  }
  const wom = await q(
    `INSERT INTO work_order_materials
       (work_order_id, item_id, boq_item_id, planned_quantity, actual_quantity, warehouse_id, issued_by)
     VALUES ($1, $2, $3, 0, $4, $5, $6) RETURNING *`,
    [work_order_id, material_id, boq_item_id, quantity, warehouse_id, created_by]
  );
  const movement = await inventoryEngine.createMovement(q, {
    warehouse_id, material_id, movement_type: 'issue', quantity,
    reference_type: 'work_order_material', reference_id: wom.rows[0].id, created_by,
  });
  return { work_order_material: wom.rows[0], movement };
}

module.exports = {
  PRICE_VARIANCE_TOLERANCE,
  PO_OPEN_STATUSES,
  toNum,
  round2,
  round3,
  poLineNet,
  poTotal,
  grnConstraintOk,
  createPurchaseRequest,
  computeBudgetCheck,
  BudgetExceededError,
  submitPurchaseRequest,
  decideOnDocument,
  createRfq,
  inviteVendors,
  submitQuotation,
  buildBidComparison,
  quotationsForVendor,
  awardRfq,
  createPurchaseOrder,
  recomputePoTotals,
  issuePurchaseOrder,
  poDeliveryTotals,
  createDelivery,
  createMir,
  decideMir,
  markSupplierCollected,
  createGrn,
  createSupplierReturn,
  matchInvoiceLine,
  recordSupplierInvoice,
  approveSupplierInvoice,
  assertNotRejected,
  threeWayMatch,
  issueMaterialToWorkPackage,
};
