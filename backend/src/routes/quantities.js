const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { queryPaginated, paginateRows } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { logActivity, fireEvent } = require('../utils/activity');
const { auditedMutation } = require('../utils/auditedMutation');
const engine = require('../services/quantityEngine');
const materialDemand = require('../services/materialDemand');
const progressEngine = require('../services/progressEngine');
const costView = require('../services/costView');
const { routeFail } = require('../utils/typedRoute');

// Phase 8 — quantity surface. Executed quantity is NEVER edited on a summary
// row: it only enters the system as a quantity_measurements row. Allocation
// summaries and boq_items.completed_quantity are recomputed from measurements
// by the engine after every mutation.

const MEASUREMENT_SOURCES = ['work_completion', 'daily_report', 'manual', 'import'];
const APPROVAL_STATES = ['pending', 'approved', 'rejected', 'certified'];
// What a review may turn a measurement into. Back to pending reopens a rejected one, so its daily report can be corrected.
const REVIEW_STEPS = { pending: ['approved', 'rejected', 'certified'], approved: ['certified', 'rejected'], rejected: ['pending', 'approved'], certified: ['approved'] };
const refuseReview = (status, error_code, message, error_params = {}) => Object.assign(new Error(message), { status, error_code, error_params });

function parseJson(v) {
  if (v == null) return [];
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return []; }
}

const getOrCreateAllocation = engine.getOrCreateAllocation;

// ---------------------------------------------------------------------------
// Allocations — planned/approved_design quantities are PLANNED data (editable);
// executed/consultant_approved/certified are derived (read-only here).
// ---------------------------------------------------------------------------

// GET /api/quantities/allocations/:boqItemId — allocations with derived values.
router.get('/allocations/:boqItemId', authenticate, authorize(), async (req, res) => {
  try {
    const allocs = (await query(
      `SELECT a.*, pl.name AS location_name, pl.code AS location_code
       FROM boq_location_allocations a
       LEFT JOIN project_locations pl ON pl.id = a.project_location_id
       WHERE a.boq_item_id = $1 ORDER BY pl.sort_order, pl.id`,
      [req.params.boqItemId]
    )).rows;
    const measurements = (await query(
      'SELECT * FROM quantity_measurements WHERE boq_item_id = $1',
      [req.params.boqItemId]
    )).rows;
    const data = allocs.map((a) => {
      const mine = measurements.filter((m) => m.project_location_id === a.project_location_id);
      const sums = engine.sumMeasurements(mine);
      return {
        ...a,
        executed_derived: sums.executed,
        consultant_approved_derived: sums.consultant_approved,
        certified_derived: sums.certified,
        remaining_derived: engine.remainingQuantity(a.planned_quantity, sums.executed),
        physical_progress: engine.physicalProgress(sums.executed, a.planned_quantity),
        approved_progress: engine.approvedProgress(sums.consultant_approved, a.planned_quantity),
        certified_progress: engine.certifiedProgress(sums.certified, a.planned_quantity),
      };
    });
    res.json({ success: true, data: paginateRows(req, res, data, { orderBy: [{ column: 'location_name' }, { column: 'id' }] }).rows });
  } catch (e) { routeFail(res, e, 'quantities.GET /allocations/:boqItemId', req); }
});

// POST /api/quantities/allocations — upsert an allocation's planned fields.
router.post('/allocations', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      boq_item_id: Joi.number().integer().required(),
      project_location_id: Joi.number().integer().required(),
      planned_quantity: Joi.number().min(0).default(0),
      approved_design_quantity: Joi.number().min(0).default(0),
      unit_cost: Joi.number().min(0).default(0),
      // Phase 9 — the activity the allocation plans (e.g. 'concrete_pour');
      // drives activity-type recipe resolution for material demand.
      activity_type: Joi.string().max(50).optional().allow(null, ''),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const out = await auditedMutation(req, { action: 'set_allocation', module: 'quantities', entityType: 'boq_location_allocation' }, async (q) => {
      const alloc = await getOrCreateAllocation(q, value.boq_item_id, value.project_location_id);
      const before = (await q('SELECT * FROM boq_location_allocations WHERE id = $1 FOR UPDATE', [alloc.id])).rows[0];
      const r = await q(
        `UPDATE boq_location_allocations
         SET planned_quantity = $1, approved_design_quantity = $2, unit_cost = $3,
             activity_type = COALESCE($4, activity_type), updated_at = NOW()
         WHERE id = $5 RETURNING *`,
        [value.planned_quantity, value.approved_design_quantity, value.unit_cost, value.activity_type || null, alloc.id]
      );
      // The durable event is part of the same transaction as the change.
      await fireEvent({
        eventType: 'allocation.quantity_changed', entityType: 'boq_location_allocation', entityId: alloc.id,
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        payload: { boq_item_id: value.boq_item_id, project_location_id: value.project_location_id, planned_quantity: value.planned_quantity },
      }, { query: q });
      return { data: r.rows[0], entityId: alloc.id, before, after: r.rows[0], description: `Set allocation planned quantity ${value.planned_quantity} (BOQ item ${value.boq_item_id}, location ${value.project_location_id})` };
    });
    const r = { rows: [out.data] };

    // Phase 9 — planned quantity drives material demand: re-derive the
    // allocation's material_requirements (derived data; idempotent, after commit).
    await materialDemand.recomputeAllocation(query, r.rows[0].id, {}).catch((e) =>
      console.error('[MATERIAL_DEMAND] allocation recompute failed:', e.message));

    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (e) { routeFail(res, e, 'quantities.POST /allocations', req); }
});

// PUT /api/quantities/allocations/:id — planned/design only; derived columns
// are explicitly rejected so a summary row can never be hand-edited.
router.put('/allocations/:id', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      planned_quantity: Joi.number().min(0),
      approved_design_quantity: Joi.number().min(0),
      unit_cost: Joi.number().min(0),
      activity_type: Joi.string().max(50).allow(null, ''),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    for (const forbidden of ['executed_quantity', 'certified_quantity', 'consultant_approved_quantity']) {
      if (req.body[forbidden] !== undefined) {
        return res.status(400).json({ success: false, error: `${forbidden} is derived from quantity_measurements and cannot be edited directly` });
      }
    }
    const sets = []; const p = []; let i = 1;
    for (const [k, v] of Object.entries(value)) { if (v !== undefined) { sets.push(`${k} = $${i++}`); p.push(v); } }
    p.push(req.params.id);
    const out = await auditedMutation(req, { action: 'update', module: 'quantities', entityType: 'boq_location_allocation' }, async (q) => {
      const before = (await q('SELECT * FROM boq_location_allocations WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!before) return { skipAudit: true };
      const updated = await q(`UPDATE boq_location_allocations SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${i} RETURNING *`, p);
      if (value.planned_quantity !== undefined) {
        await fireEvent({
          eventType: 'allocation.quantity_changed', entityType: 'boq_location_allocation', entityId: updated.rows[0].id,
          userId: req.user.id, userName: req.user.name, userRole: req.user.role,
          payload: { boq_item_id: updated.rows[0].boq_item_id, planned_quantity: value.planned_quantity },
        }, { query: q });
      }
      return { data: updated.rows[0], entityId: before.id, before, after: updated.rows[0], description: `Updated allocation #${before.id}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Allocation not found' });
    const r = { rows: [out.data] };

    // Phase 9 — only a planned_quantity change moves demand, but the
    // recompute is idempotent and cheap; keep summaries convergent (derived data, after commit).
    if (value.planned_quantity !== undefined) {
      await materialDemand.recomputeAllocation(query, r.rows[0].id, {}).catch((e) =>
        console.error('[MATERIAL_DEMAND] allocation recompute failed:', e.message));
    }
    res.json({ success: true, data: r.rows[0] });
  } catch (e) { routeFail(res, e, 'quantities.PUT /allocations/:id', req); }
});

// ---------------------------------------------------------------------------
// Measurements — the single source of truth for executed quantity.
// ---------------------------------------------------------------------------

// GET /api/quantities/measurements?project_id=&location_id=&boq_item_id=&state=&reviewable=1
// reviewable: the pending ones the caller could review: not recorded by them, and not a work completion, which is
// verified on its work order.
router.get('/measurements', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, location_id, boq_item_id, state } = req.query;
    let conds = []; const p = []; let i = 1;
    if (project_id) { conds.push(`qm.project_id = $${i++}`); p.push(parseInt(project_id)); }
    if (location_id) { conds.push(`qm.project_location_id = $${i++}`); p.push(parseInt(location_id)); }
    if (boq_item_id) { conds.push(`qm.boq_item_id = $${i++}`); p.push(parseInt(boq_item_id)); }
    if (state && APPROVAL_STATES.includes(state)) { conds.push(`qm.approval_state = $${i++}`); p.push(state); }
    if (req.query.reviewable === '1') {
      conds.push(`qm.approval_state = 'pending' AND qm.source_type IS DISTINCT FROM 'work_completion' AND qm.measured_by IS DISTINCT FROM $${i++}`); p.push(req.user.id);
    }
    const where = conds.length ? ' WHERE ' + conds.join(' AND ') : '';
    const r = await queryPaginated(req, res, query, {
      sql: `SELECT qm.*, pl.name AS location_name, pl.code AS location_code,
              bi.code AS boq_item_code, bi.description AS boq_item_description,
              bi.unit AS boq_unit, pl.name_en AS location_name_en, pl.name_ar AS location_name_ar,
              u.name AS measured_by_name, rv.name AS reviewed_by_name, pr.code AS project_code,
              pr.name AS project_name, pr.name_en AS project_name_en, pr.name_ar AS project_name_ar,
              sdr.report_date AS report_date, wc.work_order_id
       FROM quantity_measurements qm
       LEFT JOIN projects pr ON pr.id = qm.project_id
       LEFT JOIN users u ON u.id = qm.measured_by
       LEFT JOIN users rv ON rv.id = qm.reviewed_by
       LEFT JOIN site_daily_reports sdr ON qm.source_type = 'daily_report' AND sdr.id = qm.source_id
       LEFT JOIN work_completions wc ON qm.source_type = 'work_completion' AND wc.id = qm.source_id
       LEFT JOIN project_locations pl ON pl.id = qm.project_location_id
       LEFT JOIN boq_items bi ON bi.id = qm.boq_item_id
       ${where}`,
      params: p,
      orderBy: [{ column: 'qm.measured_date', direction: 'DESC' }, { column: 'qm.id', direction: 'DESC' }],
    });
    res.json({ success: true, data: r.rows });
  } catch (e) { routeFail(res, e, 'quantities.GET /measurements', req); }
});

// POST /api/quantities/measurements — insert ONLY. Executed roll-ups move.
router.post('/measurements', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      project_location_id: Joi.number().integer().required(),
      boq_item_id: Joi.number().integer().required(),
      work_package_id: Joi.number().integer().optional().allow(null),
      measured_date: Joi.date().iso().required(),
      quantity: Joi.number().min(0).required(),
      unit: Joi.string().optional(),
      source_type: Joi.string().valid(...MEASUREMENT_SOURCES).default('manual'),
      source_id: Joi.number().integer().optional().allow(null),
      photos: Joi.array().items(Joi.string()).default([]),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);

    // The measurement and everything derived from it (allocations, completed quantity, quantity-driven activities,
    // project progress) commit together. Inserts only: executed roll-ups are derived, never hand-edited.
    const r = await transaction(async (client) => {
      const q = client.query.bind(client);
      const inserted = await engine.recordMeasurement(q, {
        project_id: authorizedProjectId(req, value), project_location_id: value.project_location_id, boq_item_id: value.boq_item_id,
        work_package_id: value.work_package_id, measured_date: value.measured_date, quantity: value.quantity, unit: value.unit,
        source_type: value.source_type, source_id: value.source_id, measured_by: req.user.id, photos: value.photos,
      });
      await progressEngine.onMeasurementsChanged(q, { boqItemId: value.boq_item_id, projectId: authorizedProjectId(req, value) });
      await logActivity({
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        action: 'create', module: 'quantities',
        description: `Measured ${value.quantity} on BOQ #${value.boq_item_id}`,
        entityId: inserted.id, entityType: 'quantity_measurement',
      }, { query: q });
      return { rows: [inserted] };
    });
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (e) {
    if (e.error_code) return res.status(e.status || 400).json({ success: false, error: e.message, error_code: e.error_code, error_params: e.error_params || {} });
    routeFail(res, e, 'quantities.POST /measurements', req);
  }
});

// POST /api/quantities/measurements/:id/review — approve/reject/certify.
router.post('/measurements/:id/review', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({ state: Joi.string().valid(...APPROVAL_STATES).required() });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const out = await auditedMutation(req, { action: 'review', module: 'quantities', entityType: 'quantity_measurement' }, async (q) => {
      const existing = (await q('SELECT * FROM quantity_measurements WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!existing) return { skipAudit: true };
      // Segregation of duties: whoever recorded a measurement cannot approve/reject it (decision 2026-11-02).
      if (existing.measured_by != null && Number(existing.measured_by) === Number(req.user.id)) {
        throw Object.assign(new Error('You cannot review a measurement you recorded'), { status: 403, error_code: 'self_approval_forbidden', error_params: {} });
      }
      const from = existing.approval_state || 'pending';
      if (!(REVIEW_STEPS[from] || []).includes(value.state)) {
        throw refuseReview(409, 'measurement_state_conflict', `A ${from} measurement cannot become ${value.state}`, { from, to: value.state });
      }
      // Verifying the completion on its work order approves this measurement and books its cost; doing only half here would not.
      // Its refusal stands too: reviving the quantity here would leave the completion refused and its cost out.
      if (['pending', 'rejected'].includes(from) && existing.source_type === 'work_completion') {
        throw refuseReview(409, 'measurement_reviewed_in_work_order', 'This quantity is verified on its work order');
      }
      // A certified quantity can be claimed for payment; it stays certified while a live application claims it.
      if (from === 'certified' && (await q(
        `SELECT 1 FROM payment_application_quantity_lines l JOIN payment_applications a ON a.id = l.payment_application_id
          WHERE l.quantity_measurement_id = $1 AND a.status NOT IN ('rejected', 'withdrawn') LIMIT 1`, [existing.id])).rows.length) {
        throw refuseReview(409, 'measurement_already_claimed', 'A payment application claims this quantity');
      }
      const r = await q(
        `UPDATE quantity_measurements SET approval_state = $1, reviewed_by = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
        [value.state, value.state === 'pending' ? null : req.user.id, req.params.id]
      );
      // The review is a measurement change: allocations, activities and derived progress follow.
      await progressEngine.onMeasurementsChanged(q, { boqItemId: existing.boq_item_id, projectId: existing.project_id });
      return { data: r.rows[0], entityId: existing.id, projectId: existing.project_id, before: existing, after: r.rows[0], oldStatus: existing.approval_state, newStatus: value.state, description: `Measurement #${existing.id} ${value.state}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Measurement not found' });
    res.json({ success: true, data: out.data });
  } catch (e) { routeFail(res, e, 'quantities.POST /measurements/:id/review', req); }
});

// ---------------------------------------------------------------------------
// Progress roll-ups (floor / building / project reconcile via one code path)
// ---------------------------------------------------------------------------

// GET /api/quantities/progress/project/:projectId?weight_policy=
router.get('/progress/project/:projectId', authenticate, authorize(), async (req, res) => {
  try {
    const policy = req.query.weight_policy || 'boq_value';
    const data = await engine.projectProgress(query, parseInt(req.params.projectId, 10), policy);
    res.json({ success: true, data });
  } catch (e) { routeFail(res, e, 'quantities.GET /progress/project/:projectId', req); }
});

// GET /api/quantities/progress/location/:locationId
router.get('/progress/location/:locationId', authenticate, authorize(), async (req, res) => {
  try {
    const data = await engine.locationProgress(query, parseInt(req.params.locationId, 10));
    if (!data) return res.status(404).json({ success: false, error: 'Location not found' });
    res.json({ success: true, data });
  } catch (e) { routeFail(res, e, 'quantities.GET /progress/location/:locationId', req); }
});

// ---------------------------------------------------------------------------
// Location dashboard — planned/executed/approved/remaining, activities,
// material readiness, documents, QHSE counters, photos, cost/budget. Sections
// appear only when the viewer's permission flags allow it.
// ---------------------------------------------------------------------------

const PRIVILEGED_ROLES = ['owner', 'admin'];

function canSee(user, flag) {
  if (!user) return false;
  if (PRIVILEGED_ROLES.includes(user.role)) return true;
  const perms = Array.isArray(user.module_permissions) ? user.module_permissions : [];
  return perms.includes(flag);
}

router.get('/locations/:locationId/dashboard', authenticate, authorize(), async (req, res) => {
  try {
    const locationId = parseInt(req.params.locationId, 10);
    const progress = await engine.locationProgress(query, locationId);
    if (!progress) return res.status(404).json({ success: false, error: 'Location not found' });
    const projectId = progress.location.project_id;
    const user = req.user;

    // A failed query fails the dashboard (logged with its context); it never shows as an empty section (closeout A2.4).
    const safe = (promise) => promise.catch((e) => { console.error(`[QUANTITIES] location dashboard ${locationId} query failed:`, e.message); throw e; });

    // Active activities: work orders + completions touching this subtree is
    // future work (work orders are not location-scoped yet); surface the
    // project's active work orders plus completions measured here.
    const completions = await safe(query(
      `SELECT wc.*, bi.code AS boq_item_code, bi.description AS boq_item_description
       FROM quantity_measurements qm
       JOIN work_completions wc ON wc.id = qm.source_id AND qm.source_type = 'work_completion'
       LEFT JOIN boq_items bi ON bi.id = qm.boq_item_id
       WHERE qm.project_id = $1`,
      [projectId]
    ));

    const measurements = await safe(query(
      `SELECT * FROM quantity_measurements WHERE project_id = $1 AND project_location_id = $2 ORDER BY measured_date DESC LIMIT 20`,
      [projectId, locationId]
    ));

    const sections = {
      rollup: {
        planned_quantity: progress.planned_quantity,
        executed_quantity: progress.executed_quantity,
        consultant_approved_quantity: progress.consultant_approved_quantity,
        certified_quantity: progress.certified_quantity,
        remaining_quantity: progress.remaining_quantity,
        physical_progress: progress.physical_progress,
        approved_progress: progress.approved_progress,
        certified_progress: progress.certified_progress,
      },
      measurements: measurements.rows,
      completions: completions.rows.slice(0, 10),
    };

    // Permission-flagged sections. Everything below is best-effort: modules
    // that later phases build simply appear when their tables exist.
    if (canSee(user, 'documents')) {
      const docs = await safe(query(
        "SELECT COUNT(*) AS c FROM project_documents WHERE project_id = $1",
        [projectId]
      ));
      sections.documents = { count: Number(docs.rows[0]?.c || 0) };
    }
    if (canSee(user, 'qhse')) {
      const ncr = await safe(query(
        "SELECT COUNT(*) AS c FROM ncrs WHERE project_id = $1",
        [projectId]
      ));
      const obs = await safe(query(
        "SELECT COUNT(*) AS c FROM observations WHERE project_id = $1",
        [projectId]
      ));
      sections.qhse = { ncr: Number(ncr.rows[0]?.c || 0), observations: Number(obs.rows[0]?.c || 0) };
    }
    if (canSee(user, 'costing')) {
      const spent = await safe(costView.projectTotal(query, projectId));
      const proj = await safe(query(
        'SELECT budget, contract_value FROM projects WHERE id = $1',
        [projectId]
      ));
      sections.cost = {
        spent,
        budget: Number(proj.rows[0]?.budget || 0),
        contract_value: Number(proj.rows[0]?.contract_value || 0),
      };
    }
    if (canSee(user, 'hr')) {
      const labor = await safe(query(
        `SELECT COALESCE(SUM(lp.total_amount), 0) AS total, COALESCE(SUM(lp.days_worked), 0) AS days
         FROM labor_payments lp JOIN work_orders wo ON lp.work_order_id = wo.id
         WHERE wo.project_id = $1`,
        [projectId]
      ));
      sections.labour = {
        total_paid: Number(labor.rows[0]?.total || 0),
        man_days: Number(labor.rows[0]?.days || 0),
      };
    }

    res.json({ success: true, data: sections });
  } catch (e) { routeFail(res, e, 'quantities.GET /locations/:locationId/dashboard', req); }
});

module.exports = router;
