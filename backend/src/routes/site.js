const express = require('express');
const { nextNumber } = require('../services/numbering');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { queryPaginated, paginateRows } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { idempotency, requireIdempotencyKey } = require('../middleware/v1');
const { logActivity, fireEvent } = require('../utils/activity');
const { auditedTransaction } = require('../utils/auditedTransaction');
const { auditedMutation } = require('../utils/auditedMutation');
const quantityEngine = require('../services/quantityEngine');
const progressEngine = require('../services/progressEngine');
const actionService = require('../services/actionService');
const { routeFail } = require('../utils/typedRoute');

// Mounted at /api/projects — provides /:projectId/site-reports, /:projectId/instructions, /:projectId/site-visits

// ============ DAILY SITE REPORTS ============

router.get('/:projectId/site-reports', authenticate, authorize(), async (req, res) => {
  try {
    const { from, to } = req.query;
    let conditions = ['sdr.project_id = $1']; let params = [req.params.projectId]; let idx = 2;
    if (from) { conditions.push(`sdr.report_date >= $${idx++}`); params.push(from); }
    if (to) { conditions.push(`sdr.report_date <= $${idx++}`); params.push(to); }
    const result = await queryPaginated(req, res, query, {
      sql: `SELECT sdr.*, u.name as created_by_name FROM site_daily_reports sdr
       LEFT JOIN users u ON sdr.created_by = u.id
       WHERE ${conditions.join(' AND ')}`,
      params,
      orderBy: [{ column: 'sdr.report_date', direction: 'DESC' }, { column: 'sdr.id', direction: 'DESC' }],
    });
    res.json({ success: true, data: result.rows });
  } catch (error) { routeFail(res, error, 'site.GET /:projectId/site-reports', req); }
});

router.get('/:projectId/site-reports/:date', authenticate, authorize(), async (req, res) => {
  try {
    const result = await query(
      `SELECT sdr.*, u.name as created_by_name FROM site_daily_reports sdr
       LEFT JOIN users u ON sdr.created_by = u.id
       WHERE sdr.project_id = $1 AND sdr.report_date = $2`,
      [req.params.projectId, req.params.date]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Report not found' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'site.GET /:projectId/site-reports/:date', req); }
});

// Quantities reported on site (closeout A2.6). Each line becomes a pending quantity_measurements row with source
// 'daily_report' and the report as source_id: it feeds the reviewers' queue, and once reviewed it moves the
// allocation, the quantity-driven schedule activities and the project's derived progress (services/progressEngine
// onMeasurementsChanged). Pending quantities do not count as executed, like every other measurement source.
const measurementLine = Joi.object({
  project_location_id: Joi.number().integer().required(),
  boq_item_id: Joi.number().integer().required(),
  work_package_id: Joi.number().integer().optional().allow(null),
  quantity: Joi.number().min(0).required(),
  unit: Joi.string().optional().allow('', null),
});
const measurementsSchema = Joi.array().items(measurementLine).default([]);

async function recordReportMeasurements(q, report, lines, userId) {
  const touched = new Set();
  for (const line of lines) {
    await quantityEngine.recordMeasurement(q, {
      project_id: report.project_id, project_location_id: line.project_location_id, boq_item_id: line.boq_item_id,
      work_package_id: line.work_package_id || null, measured_date: report.report_date, quantity: line.quantity, unit: line.unit || null,
      source_type: 'daily_report', source_id: report.id, measured_by: userId,
    });
    touched.add(line.boq_item_id);
  }
  for (const boqItemId of touched) await progressEngine.onMeasurementsChanged(q, { boqItemId, projectId: report.project_id });
  return touched.size;
}

router.post('/:projectId/site-reports', authenticate, authorize(), requireIdempotencyKey, idempotency, async (req, res) => {
  try {
    const schema = Joi.object({
      report_date: Joi.date().iso().required(),
      weather: Joi.string().allow('').optional(),
      temperature: Joi.string().allow('').optional(),
      workers_count: Joi.number().integer().min(0).default(0),
      work_summary: Joi.string().required(),
      material_received: Joi.string().allow('').optional(),
      equipment_on_site: Joi.string().allow('').optional(),
      issues_notes: Joi.string().allow('').optional(),
      photos: Joi.array().items(Joi.object().unknown(true)).default([]),
      measurements: measurementsSchema,
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    // The report, its measurements, everything derived from them and its created event commit together; the event goes through the outbox (it used to be emitted
    // straight on the in-process bus, outside any transaction).
    const result = await transaction(async (client) => {
      const q = client.query.bind(client);
      const inserted = await q(
        `INSERT INTO site_daily_reports (project_id, report_date, weather, temperature, workers_count, work_summary, material_received, equipment_on_site, issues_notes, photos, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) RETURNING *`,
        [req.params.projectId, value.report_date, value.weather, value.temperature, value.workers_count,
         value.work_summary, value.material_received, value.equipment_on_site, value.issues_notes,
         JSON.stringify(value.photos), req.user.id]
      );
      await recordReportMeasurements(q, inserted.rows[0], value.measurements, req.user.id);
      await fireEvent({
        eventType: 'site_report.created', entityType: 'site_daily_report', entityId: inserted.rows[0].id,
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        payload: { project_id: parseInt(req.params.projectId, 10), report_date: value.report_date, measurements: value.measurements.length },
      }, { query: q });
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'site', description: `Filed daily site report for project #${req.params.projectId}`, entityId: inserted.rows[0].id, entityType: 'site_daily_report' }, { query: q });
      return inserted;
    });

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, error: 'A report already exists for this project and date' });
    if (error.error_code) return res.status(error.status || 400).json({ success: false, error: error.message, error_code: error.error_code, error_params: error.error_params || {} });
    routeFail(res, error, 'site.POST /:projectId/site-reports', req);
  }
});

router.put('/:projectId/site-reports/:id', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      weather: Joi.string().allow(''), temperature: Joi.string().allow(''),
      workers_count: Joi.number().integer().min(0), work_summary: Joi.string().allow(''),
      material_received: Joi.string().allow(''), equipment_on_site: Joi.string().allow(''),
      issues_notes: Joi.string().allow(''), photos: Joi.array().items(Joi.object().unknown(true)),
      measurements: Joi.array().items(measurementLine),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const { measurements, ...fields } = value;
    const sets = []; const params = []; let idx = 1;
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined) continue;
      if (k === 'photos') { sets.push(`photos = $${idx++}::jsonb`); params.push(JSON.stringify(v)); }
      else { sets.push(`${k} = $${idx++}`); params.push(v); }
    }
    sets.push('updated_at = NOW()');
    params.push(req.params.id, req.params.projectId);
    // Fields and measurements change together. Resending measurements REPLACES the report's pending ones; once a
    // reviewer has acted on any of them the report's quantities are fixed (409).
    const audited = await auditedMutation(req, { action: 'update', module: 'site', entityType: 'site_daily_report' }, async (q) => {
      const before = (await q('SELECT * FROM site_daily_reports WHERE id = $1 AND project_id = $2 FOR UPDATE', [req.params.id, req.params.projectId])).rows[0];
      if (!before) return { skipAudit: true, rows: [] };
      const updated = await q(`UPDATE site_daily_reports SET ${sets.join(', ')} WHERE id = $${idx++} AND project_id = $${idx} RETURNING *`, params);
      const done = () => ({ rows: updated.rows, entityId: before.id, projectId: before.project_id, before, after: updated.rows[0], description: `Updated daily report ${before.report_date || before.id}` });
      if (updated.rows.length === 0 || measurements === undefined) return done();
      const existing = (await q("SELECT id, boq_item_id, approval_state FROM quantity_measurements WHERE source_type = 'daily_report' AND source_id = $1 FOR UPDATE", [updated.rows[0].id])).rows;
      if (existing.some((m) => m.approval_state !== 'pending')) {
        const err = new Error('A reviewer has already acted on this report\'s measurements: they can no longer be replaced');
        err.status = 409; err.error_code = 'measurements_already_reviewed'; err.error_params = {};
        throw err;
      }
      await q("DELETE FROM quantity_measurements WHERE source_type = 'daily_report' AND source_id = $1", [updated.rows[0].id]);
      await recordReportMeasurements(q, updated.rows[0], measurements, req.user.id);
      // Items whose pending lines were removed recompute too.
      for (const boqItemId of new Set(existing.map((m) => m.boq_item_id))) {
        await progressEngine.onMeasurementsChanged(q, { boqItemId, projectId: updated.rows[0].project_id });
      }
      return done();
    });
    if (audited.rows.length === 0) return res.status(404).json({ success: false, error: 'Report not found' });
    res.json({ success: true, data: audited.rows[0] });
  } catch (error) {
    if (error.error_code) return res.status(error.status || 400).json({ success: false, error: error.message, error_code: error.error_code, error_params: error.error_params || {} });
    routeFail(res, error, 'site.PUT /:projectId/site-reports/:id', req);
  }
});

// ============ ENGINEER INSTRUCTIONS ============

const INSTRUCTION_TRANSITIONS = {
  issued: ['acknowledged'],
  acknowledged: ['implemented'],
  implemented: ['closed'],
};

router.get('/:projectId/instructions', authenticate, authorize(), async (req, res) => {
  try {
    const { status, priority } = req.query;
    let conditions = ['ei.project_id = $1']; let params = [req.params.projectId]; let idx = 2;
    if (status) { conditions.push(`ei.status = $${idx++}`); params.push(status); }
    if (priority) { conditions.push(`ei.priority = $${idx++}`); params.push(priority); }
    const result = await queryPaginated(req, res, query, { sql: `SELECT ei.*, iu.name as issued_by_name, cu.name as closed_by_name FROM engineer_instructions ei
       LEFT JOIN users iu ON ei.issued_by = iu.id LEFT JOIN users cu ON ei.closed_by = cu.id
       WHERE ${conditions.join(' AND ')} ORDER BY ei.created_at DESC`, params: params, orderBy: [{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: result.rows });
  } catch (error) { routeFail(res, error, 'site.GET /:projectId/instructions', req); }
});

router.post('/:projectId/instructions', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      title: Joi.string().required(),
      description: Joi.string().allow('').optional(),
      priority: Joi.string().valid('low', 'normal', 'high', 'urgent').default('normal'),
      issued_date: Joi.date().iso().optional(),
      assigned_to_user_id: Joi.number().integer().optional().allow(null),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const result = await auditedTransaction(async (q) => {
      const instructionNumber = await nextNumber(q, { table: 'engineer_instructions', column: 'instruction_number', prefix: `EI-${req.params.projectId}`, pad: 3 });
      const inserted = await q(
      `INSERT INTO engineer_instructions (instruction_number, project_id, title, description, priority, issued_by, issued_date, assigned_to_user_id)
       VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7, CURRENT_DATE),$8) RETURNING *`,
      [instructionNumber, req.params.projectId, value.title, value.description, value.priority, req.user.id, value.issued_date, value.assigned_to_user_id || null]
      );
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'site', description: `Issued instruction ${instructionNumber}: ${value.title}`, entityId: inserted.rows[0].id, entityType: 'engineer_instruction' }, { query: q });
      return { instruction: inserted.rows[0], instructionNumber };
    }, () => null); // the activity row is written inside the work, on the same client
    const { instruction, instructionNumber } = result;

    // Phase 7 wiring: the issued instruction becomes an action item in the
    // assignee's "My Actions" queue (not only visible inside site.js).
    try {
      const assignee = value.assigned_to_user_id || req.user.id;
      const actionItem = await actionService.createActionItem({
        source_type: 'engineer_instruction',
        source_id: instruction.id,
        project_id: parseInt(req.params.projectId, 10),
        title: `Acknowledge instruction ${instructionNumber}: ${value.title.slice(0, 120)}`,
        description: value.description || null,
        assigned_user_id: assignee,
        priority: value.priority === 'urgent' ? 'high' : value.priority === 'high' ? 'high' : 'medium',
        due_date: null,
        created_by: req.user.id,
      });
      await query('UPDATE engineer_instructions SET action_item_id = $1 WHERE id = $2', [actionItem.id, instruction.id]);
    } catch (e) {
      console.error('[SITE] instruction action-item sync failed:', e.message);
    }

    await fireEvent({
      eventType: 'instruction.issued',
      entityType: 'engineer_instruction',
      entityId: instruction.id,
      userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      payload: { project_id: parseInt(req.params.projectId, 10), instruction_number: instructionNumber },
    });

    res.status(201).json({ success: true, data: (await query('SELECT * FROM engineer_instructions WHERE id = $1', [instruction.id])).rows[0] });
  } catch (error) { routeFail(res, error, 'site.POST /:projectId/instructions', req); }
});

router.put('/:projectId/instructions/:id', authenticate, authorize(), async (req, res) => {
  try {
    const existing = await query('SELECT * FROM engineer_instructions WHERE id = $1 AND project_id = $2', [req.params.id, req.params.projectId]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Instruction not found' });
    if (existing.rows[0].status === 'closed') return res.status(400).json({ success: false, error: 'Closed instructions are read-only' });

    const schema = Joi.object({
      title: Joi.string(), description: Joi.string().allow(''),
      priority: Joi.string().valid('low', 'normal', 'high', 'urgent'),
      response: Joi.string().allow(''),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const sets = []; const params = []; let idx = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) { sets.push(`${k} = $${idx++}`); params.push(v); }
    }
    params.push(req.params.id);
    const out = await auditedMutation(req, { action: 'update', module: 'site', entityType: 'engineer_instruction' }, async (q) => {
      const before = (await q('SELECT * FROM engineer_instructions WHERE id = $1 AND project_id = $2 FOR UPDATE', [req.params.id, req.params.projectId])).rows[0];
      if (!before) return { skipAudit: true };
      if (before.status === 'closed') return { skipAudit: true, closed: true };
      const result = await q(`UPDATE engineer_instructions SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${idx} RETURNING *`, params);
      return { data: result.rows[0], entityId: before.id, projectId: before.project_id, before, after: result.rows[0], description: `Updated instruction ${before.instruction_number || before.id}` };
    });
    if (out.closed) return res.status(400).json({ success: false, error: 'Closed instructions are read-only' });
    if (!out.data) return res.status(404).json({ success: false, error: 'Instruction not found' });
    res.json({ success: true, data: out.data });
  } catch (error) { routeFail(res, error, 'site.PUT /:projectId/instructions/:id', req); }
});

// Status transitions: acknowledge → implement → close
router.post('/:projectId/instructions/:id/:action(acknowledge|implement|close)', authenticate, authorize(), async (req, res) => {
  try {
    const actionToStatus = { acknowledge: 'acknowledged', implement: 'implemented', close: 'closed' };
    const newStatus = actionToStatus[req.params.action];

    const existing = await query('SELECT * FROM engineer_instructions WHERE id = $1 AND project_id = $2', [req.params.id, req.params.projectId]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Instruction not found' });

    const current = existing.rows[0].status;
    if (!INSTRUCTION_TRANSITIONS[current] || !INSTRUCTION_TRANSITIONS[current].includes(newStatus)) {
      return res.status(400).json({ success: false, error: `Cannot transition from '${current}' to '${newStatus}'` });
    }

    const response = req.body?.response;
    const stampColumn = { acknowledge: 'acknowledged_at', implement: 'implemented_at', close: null }[req.params.action];
    const result = await auditedTransaction(async (q) => {
      const updated = newStatus === 'closed'
      ? await q(
          `UPDATE engineer_instructions SET status = $1, response = COALESCE($2, response),
             closed_by = $3, closed_at = NOW(), updated_at = NOW()
           WHERE id = $4 RETURNING *`,
          [newStatus, response, req.user.id, req.params.id]
        )
      : stampColumn
        ? await q(
            `UPDATE engineer_instructions SET status = $1, response = COALESCE($2, response),
               ${stampColumn} = NOW(), updated_at = NOW()
             WHERE id = $3 RETURNING *`,
            [newStatus, response, req.params.id]
          )
        : await q(
            `UPDATE engineer_instructions SET status = $1, response = COALESCE($2, response), updated_at = NOW()
             WHERE id = $3 RETURNING *`,
          [newStatus, response, req.params.id]
        );
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'site', description: `Instruction ${existing.rows[0].instruction_number} → ${newStatus}`, entityId: req.params.id, entityType: 'engineer_instruction' }, { query: q });
      return updated;
    }, () => null); // The attributed audit above already uses the work client.

    // Phase 7 wiring: a lifecycle event per transition; the spawned action
    // item is completed when the instruction is acknowledged/implemented so
    // it drops off the assignee's "My Actions" queue.
    await fireEvent({
      eventType: `instruction.${req.params.action}d`.replace('implementedd', 'implemented'),
      entityType: 'engineer_instruction',
      entityId: parseInt(req.params.id, 10),
      userId: req.user.id, userName: req.user.name, userRole: req.user.role,
      payload: { project_id: parseInt(req.params.projectId, 10), from: current, to: newStatus },
    });

    try {
      const instruction = existing.rows[0];
      if (instruction.action_item_id != null) {
        if (newStatus === 'acknowledged') {
          await actionService.acknowledge(instruction.action_item_id, req.user.id, { bySource: true }).catch(() => {});
        } else {
          await actionService.complete(instruction.action_item_id, req.user.id, { bySource: true }).catch(() => {});
        }
      }
    } catch (e) {
      console.error('[SITE] instruction action-item sync failed:', e.message);
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'site.POST /:projectId/instructions/:id/:action(acknowledge|implement|close)', req); }
});

// ============ SITE VISITS ============

router.get('/:projectId/site-visits', authenticate, authorize(), async (req, res) => {
  try {
    const result = await queryPaginated(req, res, query, { sql: `SELECT sv.*, u.name as logged_by_name FROM site_visits sv
       LEFT JOIN users u ON sv.logged_by = u.id
       WHERE sv.project_id = $1 ORDER BY sv.visit_date DESC`, params: [req.params.projectId], orderBy: [{"column":"visit_date","direction":"DESC"}] });
    res.json({ success: true, data: result.rows });
  } catch (error) { routeFail(res, error, 'site.GET /:projectId/site-visits', req); }
});

router.post('/:projectId/site-visits', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      visit_date: Joi.date().iso().required(),
      visitor_name: Joi.string().required(),
      visitor_role: Joi.string().allow('').optional(),
      visitor_organization_id: Joi.number().integer().optional().allow(null),
      visitor_user_id: Joi.number().integer().optional().allow(null),
      visit_type: Joi.string().default('inspection'),
      attendees: Joi.array().items(Joi.object().unknown(true)).default([]),
      purpose: Joi.string().allow('').optional(),
      inspected_activities: Joi.array().items(Joi.object().unknown(true)).default([]),
      referenced_document_ids: Joi.array().items(Joi.number().integer()).default([]),
      notes: Joi.string().allow('').optional(),
      photos: Joi.array().items(Joi.object().unknown(true)).default([]),
      action_items: Joi.array().items(Joi.object({ text: Joi.string().required(), done: Joi.boolean().default(false) })).default([]),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const result = await auditedTransaction((q) => q(
      `INSERT INTO site_visits (project_id, visit_date, visitor_name, visitor_role, visitor_organization_id, visitor_user_id, visit_type, attendees, purpose, inspected_activities, referenced_document_ids, notes, photos, action_items, logged_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::jsonb,$11::jsonb,$12,$13::jsonb,$14::jsonb,$15) RETURNING *`,
      [req.params.projectId, value.visit_date, value.visitor_name, value.visitor_role, value.visitor_organization_id || null, value.visitor_user_id || null,
       value.visit_type, JSON.stringify(value.attendees), value.purpose || null, JSON.stringify(value.inspected_activities),
       JSON.stringify(value.referenced_document_ids), value.notes, JSON.stringify(value.photos), JSON.stringify(value.action_items), req.user.id]
    ), (r) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'site', description: `Logged site visit by ${value.visitor_name}`, entityId: r.rows[0].id, entityType: 'site_visit' }));
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'site.POST /:projectId/site-visits', req); }
});

router.put('/:projectId/site-visits/:id', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      visit_date: Joi.date().iso(), visitor_name: Joi.string(), visitor_role: Joi.string().allow(''),
      notes: Joi.string().allow(''), photos: Joi.array().items(Joi.object().unknown(true)),
      action_items: Joi.array().items(Joi.object({ text: Joi.string().required(), done: Joi.boolean().default(false) })),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const sets = []; const params = []; let idx = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      if (k === 'photos' || k === 'action_items') { sets.push(`${k} = $${idx++}::jsonb`); params.push(JSON.stringify(v)); }
      else { sets.push(`${k} = $${idx++}`); params.push(v); }
    }
    params.push(req.params.id, req.params.projectId);
    const out = await auditedMutation(req, { action: 'update', module: 'site', entityType: 'site_visit' }, async (q) => {
      const before = (await q('SELECT * FROM site_visits WHERE id = $1 AND project_id = $2 FOR UPDATE', [req.params.id, req.params.projectId])).rows[0];
      if (!before) return { skipAudit: true };
      const result = await q(`UPDATE site_visits SET ${sets.join(', ')} WHERE id = $${idx++} AND project_id = $${idx} RETURNING *`, params);
      return { data: result.rows[0], entityId: before.id, projectId: before.project_id, before, after: result.rows[0], description: `Updated site visit by ${before.visitor_name}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Visit not found' });
    res.json({ success: true, data: out.data });
  } catch (error) { routeFail(res, error, 'site.PUT /:projectId/site-visits/:id', req); }
});

router.delete('/:projectId/site-visits/:id', authenticate, authorize(), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'delete', module: 'site', entityType: 'site_visit' }, async (q) => {
      const result = await q('DELETE FROM site_visits WHERE id = $1 AND project_id = $2 RETURNING *', [req.params.id, req.params.projectId]);
      if (result.rows.length === 0) return { skipAudit: true };
      return { data: result.rows[0], entityId: result.rows[0].id, projectId: result.rows[0].project_id, before: result.rows[0], description: `Deleted site visit by ${result.rows[0].visitor_name}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Visit not found' });
    res.json({ success: true, message: 'Visit deleted' });
  } catch (error) { routeFail(res, error, 'site.DELETE /:projectId/site-visits/:id', req); }
});

// ============ PHASE 15 — WORKSPACE + SELF-ASSEMBLING DAILY REPORT ============

const siteEngine = require('../services/siteEngine');

// The site-engineer home screen: today's activities, inspections due, material
// readiness, manpower, equipment, deliveries, safety, open instructions, photos.
router.get('/:projectId/workspace', authenticate, authorize(), async (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().slice(0, 10);
    const data = await siteEngine.getWorkspace(query, parseInt(req.params.projectId, 10), date);
    res.json({ success: true, data });
  } catch (error) { routeFail(res, error, 'site.GET /:projectId/workspace', req); }
});

// Generate (or refresh) the day's report from the source records — the
// engineer types only narrative/issues/blockers/next-day plan.
router.post('/:projectId/site-reports/assemble', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      report_date: Joi.date().iso().optional(),
      narrative: Joi.string().allow('').optional(),
      issues_blockers: Joi.string().allow('').optional(),
      next_day_plan: Joi.string().allow('').optional(),
      weather: Joi.string().allow('').optional(),
      temperature: Joi.string().allow('').optional(),
    });
    const { error, value } = schema.validate(req.body || {});
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const { report } = await auditedTransaction((q) => siteEngine.assembleDailyReport(
      q, parseInt(req.params.projectId, 10),
      value.report_date || new Date().toISOString().slice(0, 10), req.user, value
    ), (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'site', description: `Assembled daily site report from source records`, entityId: result.report.id, entityType: 'site_daily_report' }));
    res.status(201).json({ success: true, data: report });
  } catch (error) { routeFail(res, error, 'site.POST /:projectId/site-reports/assemble', req); }
});

// ============ PHOTOS (shared metadata model) ============

router.post('/:projectId/photos', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      location_id: Joi.number().integer().optional().allow(null),
      linked_entity_type: Joi.string().allow('', null),
      linked_entity_id: Joi.number().integer().optional().allow(null),
      file_name: Joi.string().allow('', null),
      file_url: Joi.string().allow('', null),
      organization_id: Joi.number().integer().optional().allow(null),
      captured_at: Joi.date().iso().optional().allow(null),
      gps_lat: Joi.number().optional().allow(null),
      gps_lng: Joi.number().optional().allow(null),
      caption: Joi.string().allow('', null),
      annotations: Joi.array().default([]),
    });
    const { error, value } = schema.validate(req.body || {});
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const photo = await auditedTransaction((q) => siteEngine.addPhoto(q, {
      ...value, project_id: parseInt(req.params.projectId, 10), uploader_user_id: req.user.id,
    }), (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'site', description: 'Captured site photo', entityId: result.id, entityType: 'photo' }));
    res.status(201).json({ success: true, data: photo });
  } catch (error) { routeFail(res, error, 'site.POST /:projectId/photos', req); }
});

router.get('/:projectId/photos', authenticate, authorize(), async (req, res) => {
  try {
    const photos = await siteEngine.getPhotos(query, {
      project_id: parseInt(req.params.projectId, 10),
      linked_entity_type: req.query.linked_entity_type || null,
      linked_entity_id: req.query.linked_entity_id ? parseInt(req.query.linked_entity_id, 10) : null,
    });
    res.json({ success: true, data: paginateRows(req, res, photos, { orderBy: [{ column: 'created_at', direction: 'DESC' }] }).rows });
  } catch (error) { routeFail(res, error, 'site.GET /:projectId/photos', req); }
});

// ============ STICKY NOTES ============

router.get('/:projectId/sticky-notes', authenticate, authorize(), async (req, res) => {
  try {
    const notes = await siteEngine.listStickyNotes(query, {
      project_id: parseInt(req.params.projectId, 10),
      owner_user_id: req.user.id,
    });
    res.json({ success: true, data: paginateRows(req, res, notes, { orderBy: [{ column: 'created_at', direction: 'DESC' }] }).rows });
  } catch (error) { routeFail(res, error, 'site.GET /:projectId/sticky-notes', req); }
});

router.post('/:projectId/sticky-notes', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      scope: Joi.string().valid(...siteEngine.STICKY_SCOPES).default('personal'),
      location_id: Joi.number().integer().optional().allow(null),
      linked_entity_type: Joi.string().allow('', null),
      linked_entity_id: Joi.number().integer().optional().allow(null),
      text: Joi.string().required(),
      color: Joi.string().default('yellow'),
      reminder_at: Joi.date().iso().optional().allow(null),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const note = await auditedTransaction((q) => siteEngine.createStickyNote(q, {
      ...value, project_id: parseInt(req.params.projectId, 10), owner_user_id: req.user.id,
    }), (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'site', description: 'Added sticky note', entityId: result.id, entityType: 'sticky_note' }));
    res.status(201).json({ success: true, data: note });
  } catch (error) { routeFail(res, error, 'site.POST /:projectId/sticky-notes', req); }
});

// "Convert to action" — the only way a sticky note leaves the workspace: it
// feeds Phase 7's action_items, never formal correspondence.
router.post('/:projectId/sticky-notes/:id/convert-to-action', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      assigned_user_id: Joi.number().integer().optional().allow(null),
      assigned_role: Joi.string().allow('', null),
      priority: Joi.string().valid('low', 'medium', 'high').default('medium'),
      due_date: Joi.date().iso().optional().allow(null),
    });
    const { error, value } = schema.validate(req.body || {});
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const result = await auditedTransaction((q) => siteEngine.convertStickyToAction(q, parseInt(req.params.id, 10), req.user, value), () => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'site', description: `Converted sticky note #${req.params.id} to action item`, entityId: req.params.id, entityType: 'sticky_note' }));
    res.status(201).json({ success: true, data: result });
  } catch (error) { routeFail(res, error, 'site.POST /:projectId/sticky-notes/:id/convert-to-action', req); }
});

module.exports = router;
