const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
// Phase 24 — reporting engine routes (mounted at /api/reports).
//
// The catalog, permission-aware filtered data + export per report, saved
// views, scheduled report jobs with distribution, the ~20-section automatic
// project report (each section pulling live from its phase's data), and the
// pre-configured commercial / procurement / management packs.

const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query, queryCancellable, transaction } = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');
const { auditedMutation } = require('../utils/auditedMutation');
const { REPORTS, REPORT_PACKS, parseListQuery, toCsv, visibleColumns, csvField } = require('../utils/reporting');
const { queryPaginated } = require('../utils/pagination');
const { renderDocument } = require('../utils/procurementPdf');
const { arabicProjectReport } = require('../utils/projectReportArabic');
const sweepLeader = require('../services/sweepLeader');
const policy = require('../services/policy');
const { routeFail } = require('../utils/typedRoute');
const { isExternalPortalRole } = require('../services/portalFamily');
const { TOP_ROLES } = require('../services/roles');
const { seesProjectMoney } = require('../services/projectMoneyVisibility');

const PORTAL_ROLES = ['consultant', 'client', 'subcontractor', 'supplier'];

async function projectNameFor(q, projectId, lang = 'en') {
  try {
    const r = await q('SELECT name_en, name_ar FROM projects WHERE id = $1', [projectId]);
    const { name_en: en, name_ar: ar } = r.rows[0] || {};
    return (lang === 'ar' ? ar || en : en || ar) || `Project #${projectId}`;
  } catch (e) { return `Project #${projectId}`; }
}

function sendCsv(res, csv, filename) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}
function sendPdf(res, buffer, filename) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}

async function reportScope(req, spec) {
  const requested = req.query.project_id == null ? null : Number(req.query.project_id);
  if (requested != null && (!Number.isSafeInteger(requested) || requested <= 0)) return { denied: true };
  const decision = await policy.evaluate({ user: req.user, module: spec.module, action: 'view', projectId: requested });
  if (requested != null) return decision.allowed ? { projectIds: null, projectId: requested } : { denied: true };
  if (decision.company_wide) return { projectIds: null, projectId: null };
  return decision.scoped_project_ids && decision.scoped_project_ids.length
    ? { projectIds: decision.scoped_project_ids, projectId: null }
    : { denied: true };
}

function listQueryFor(req, spec, columns, scope) {
  const allowed = columns.map(([key]) => key);
  const filters = { ...req.query };
  delete filters.project_id;
  const parsed = parseListQuery(filters, {
    allowedFilters: allowed,
    allowedSorts: columns.map(([key]) => key),
    defaultSort: 'id', defaultOrder: 'DESC',
  });
  if (scope.projectIds || scope.projectId != null) {
    const scopeColumn = spec.table === 'projects' ? 'id' : 'project_id';
    if (scopeColumn === 'project_id' && spec.table === 'employees') return null;
    const bind = parsed.params.length + 1;
    if (scope.projectIds) {
      parsed.where += `${parsed.where ? ' AND' : ' WHERE'} ${scopeColumn} = ANY($${bind}::int[])`;
      parsed.params.push(scope.projectIds);
    } else {
      parsed.where += `${parsed.where ? ' AND' : ' WHERE'} ${scopeColumn} = $${bind}`;
      parsed.params.push(scope.projectId);
    }
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

router.get('/catalog', authenticate, authorize(), async (req, res) => {
  try {
    const reports = Object.entries(REPORTS).map(([key, r]) => ({
      key, module: r.module, label: r.label,
      columns: visibleColumns(r.columns, req.user).map(([k, label, tag]) => ({ key: k, label, internal: tag === 'internal' })),
    }));
    res.json({ success: true, data: { reports, packs: REPORT_PACKS } });
  } catch (error) { routeFail(res, error, 'reports.GET /catalog', req); }
});

// ---------------------------------------------------------------------------
// Filtered data + export per report (same filtered set for UI and export)
// ---------------------------------------------------------------------------

router.get('/data/:reportKey', authenticate, authorize(), async (req, res, next) => {
  try {
    const spec = REPORTS[req.params.reportKey];
    if (!spec) return res.status(404).json({ success: false, error: 'Unknown report' });
    const scope = await reportScope(req, spec);
    if (scope.denied) return res.status(403).json({ success: false, error: 'Report access denied', error_code: 'report_scope_denied' });
    const selectedColumns = visibleColumns(spec.columns, req.user);
    const list = listQueryFor(req, spec, selectedColumns, scope);
    if (!list) return res.status(403).json({ success: false, error: 'Report requires a project-scoped assignment', error_code: 'report_scope_denied' });
    const { where, params, page, pageSize, sort, direction } = list;
    // A query error is an error, never an empty report.
    let rows = (await queryPaginated(req, res, (sql, values) => queryCancellable(req, res, sql, values), {
      sql: `SELECT ${selectedColumns.map(([key]) => key).join(', ')} FROM ${spec.from || spec.table}${where}`,
      params, orderBy: [{ column: sort, direction }],
    })).rows;
    // Scoped portal roles only see their participants' rows.
    if (PORTAL_ROLES.includes(req.user.role) && rows.length) {
      try {
        const ids = (await query(
          `SELECT pp.project_id AS pid FROM project_participants pp
           JOIN project_participant_users ppu ON ppu.project_participant_id = pp.id WHERE ppu.user_id = $1`,
          [req.user.id]
        )).rows.map((r) => Number(r.pid));
        rows = rows.filter((r) => ids.includes(Number(r.project_id)));
      } catch (e) { /* participants absent → keep */ }
    }
    const columns = selectedColumns.map(([k, label, tag]) => ({ key: k, label, internal: tag === 'internal' }));
    res.json({ success: true, data: { report: spec.label, columns, rows, page, page_size: pageSize } });
  } catch (error) {
    if (error.error_code) return next(error);
    routeFail(res, error, 'reports.GET /data/:reportKey', req);
  }
});

router.get('/export/:reportKey', authenticate, authorize(), async (req, res, next) => {
  try {
    const spec = REPORTS[req.params.reportKey];
    if (!spec) return res.status(404).json({ success: false, error: 'Unknown report' });
    const scope = await reportScope(req, spec);
    if (scope.denied) return res.status(403).json({ success: false, error: 'Report access denied', error_code: 'report_scope_denied' });
    const columns = visibleColumns(spec.columns, req.user);
    const list = listQueryFor(req, spec, columns, scope);
    if (!list) return res.status(403).json({ success: false, error: 'Report requires a project-scoped assignment', error_code: 'report_scope_denied' });
    const { where, params, order } = list;
    let rows = (await queryCancellable(req, res, `SELECT ${columns.map(([key]) => key).join(', ')} FROM ${spec.from || spec.table}${where}${order}`, params)).rows;
    if (PORTAL_ROLES.includes(req.user.role) && rows.length) {
      try {
        const ids = (await query(
          `SELECT pp.project_id AS pid FROM project_participants pp
           JOIN project_participant_users ppu ON ppu.project_participant_id = pp.id WHERE ppu.user_id = $1`,
          [req.user.id]
        )).rows.map((r) => Number(r.pid));
        rows = rows.filter((r) => ids.includes(Number(r.project_id)));
      } catch (e) { /* keep */ }
    }
    const format = (req.query.format || 'csv').toLowerCase();
    if (format === 'pdf') {
      const name = req.query.project_id ? await projectNameFor(query, req.query.project_id) : null;
      const pdf = await require('../utils/reporting').toPdf({
        reportKey: req.params.reportKey, label: spec.label, columns, rows, user: req.user, projectName: name,
      });
      return sendPdf(res, pdf, `${req.params.reportKey}-report.pdf`);
    }
    return sendCsv(res, toCsv(rows, columns), `${req.params.reportKey}-report.csv`);
  } catch (error) { if (error.error_code) return next(error); routeFail(res, error, 'reports.GET /export/:reportKey', req); }
});

// ---------------------------------------------------------------------------
// Saved views (per user, per module)
// ---------------------------------------------------------------------------

router.get('/saved-views', authenticate, authorize(), async (req, res) => {
  try {
    const { module } = req.query;
    let conditions = ['user_id = $1']; let params = [req.user.id]; let idx = 2;
    if (module) { conditions.push(`module = $${idx++}`); params.push(module); }
    const r = await queryPaginated(req, res, query, { sql: `SELECT * FROM saved_views v WHERE ${conditions.join(' AND ')} ORDER BY v.created_at DESC`, params: params, orderBy: [{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: r.rows });
  } catch (error) { routeFail(res, error, 'reports.GET /saved-views', req); }
});

router.post('/saved-views', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      module: Joi.string().required(),
      name: Joi.string().required(),
      params: Joi.object().unknown(true).default({}),
      is_shared: Joi.boolean().default(false),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const r = await transaction(async (client) => {
      const q = client.query.bind(client);
      const saved = await q(
        `INSERT INTO saved_views (user_id, module, name, params, is_shared) VALUES ($1,$2,$3,$4::jsonb,$5) RETURNING *`,
        [req.user.id, value.module, value.name, JSON.stringify(value.params), value.is_shared]);
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'reports', description: `Saved view "${value.name}" for ${value.module}`, entityId: saved.rows[0].id, entityType: 'saved_view' }, { query: q });
      return saved;
    });
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (error) { routeFail(res, error, 'reports.POST /saved-views', req); }
});

router.delete('/saved-views/:id', authenticate, authorize(), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'delete', module: 'reports', entityType: 'saved_view' }, async (q) => {
      const r = await q('DELETE FROM saved_views WHERE id = $1 AND user_id = $2 RETURNING *', [req.params.id, req.user.id]);
      if (r.rows.length === 0) return { skipAudit: true };
      return { data: r.rows[0], entityId: r.rows[0].id, before: r.rows[0], description: `Deleted saved view #${r.rows[0].id}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Saved view not found' });
    res.json({ success: true, message: 'Saved view deleted' });
  } catch (error) { routeFail(res, error, 'reports.DELETE /saved-views/:id', req); }
});

// ---------------------------------------------------------------------------
// Scheduled reports + distribution
// ---------------------------------------------------------------------------

router.get('/scheduled', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) { conditions.push(`s.project_id = $${idx++}`); params.push(project_id); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await queryPaginated(req, res, query, { sql: `SELECT s.*, u.name as created_by_name,
              (SELECT COUNT(*) FROM scheduled_report_runs run WHERE run.scheduled_report_id = s.id)::int AS run_count,
              EXISTS (SELECT 1 FROM scheduled_report_runs run WHERE run.scheduled_report_id = s.id AND run.output IS NOT NULL) AS has_output
       FROM scheduled_reports s LEFT JOIN users u ON s.created_by = u.id ${where} ORDER BY s.created_at DESC`, params: params, orderBy: [{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: r.rows });
  } catch (error) { routeFail(res, error, 'reports.GET /scheduled', req); }
});

// The latest stored output of a scheduled report, rendered with the columns THIS viewer may see.
router.get('/scheduled/:id/latest', authenticate, authorize(), async (req, res) => {
  try {
    const job = (await query('SELECT * FROM scheduled_reports WHERE id = $1', [req.params.id])).rows[0];
    const spec = job && REPORTS[job.report_key];
    if (!spec) return res.status(404).json({ success: false, error: 'Scheduled report not found', error_code: 'scheduled_report_not_found', error_params: {} });
    const decision = await policy.evaluate({ user: req.user, module: spec.module, action: 'view', projectId: job.project_id });
    if (!decision.allowed || (job.project_id == null && !decision.company_wide)) {
      return res.status(403).json({ success: false, error: 'Report access denied', error_code: 'report_scope_denied', error_params: {} });
    }
    const run = (await query(
      'SELECT output FROM scheduled_report_runs WHERE scheduled_report_id = $1 AND output IS NOT NULL ORDER BY id DESC LIMIT 1', [job.id]
    )).rows[0];
    if (!run) return res.status(404).json({ success: false, error: 'This report has not been generated yet', error_code: 'scheduled_report_no_output', error_params: {} });
    const columns = visibleColumns(spec.columns, req.user);
    const { rows } = run.output;
    if (job.format === 'pdf') {
      const projectName = job.project_id ? await projectNameFor(query, job.project_id) : null;
      const pdf = await require('../utils/reporting').toPdf({ reportKey: job.report_key, label: spec.label, columns, rows, user: req.user, projectName });
      return sendPdf(res, pdf, `${job.report_key}-report.pdf`);
    }
    return sendCsv(res, toCsv(rows, columns), `${job.report_key}-report.csv`);
  } catch (error) { routeFail(res, error, 'reports.GET /scheduled/:id/latest', req); }
});

router.post('/scheduled', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      report_key: Joi.string().required(),
      name: Joi.string().required(),
      frequency: Joi.string().valid('weekly', 'monthly').default('weekly'),
      recipients: Joi.array().items(Joi.number().integer()).default([]),
      format: Joi.string().valid('pdf', 'csv').default('pdf'),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);
    if (!REPORTS[value.report_key]) return res.status(400).json({ success: false, error: 'Unknown report' });
    const r = await transaction(async (client) => {
      const q = client.query.bind(client);
      const scheduled = await q(
        `INSERT INTO scheduled_reports (project_id, report_key, name, frequency, recipients, format, created_by)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7) RETURNING *`,
        [authorizedProjectId(req, value), value.report_key, value.name, value.frequency, JSON.stringify(value.recipients), value.format, req.user.id]);
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'reports', description: `Scheduled report "${value.name}" (${value.frequency})`, entityId: scheduled.rows[0].id, entityType: 'scheduled_report' }, { query: q });
      return scheduled;
    });
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (error) { routeFail(res, error, 'reports.POST /scheduled', req); }
});

router.delete('/scheduled/:id', authenticate, authorize(), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'delete', module: 'reports', entityType: 'scheduled_report' }, async (q) => {
      const r = await q('DELETE FROM scheduled_reports WHERE id = $1 AND created_by = $2 RETURNING *', [req.params.id, req.user.id]);
      if (r.rows.length === 0) return { skipAudit: true };
      return { data: r.rows[0], entityId: r.rows[0].id, before: r.rows[0], description: `Removed scheduled report #${r.rows[0].id}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Scheduled report not found' });
    res.json({ success: true, message: 'Scheduled report removed' });
  } catch (error) { routeFail(res, error, 'reports.DELETE /scheduled/:id', req); }
});

// ---------------------------------------------------------------------------
// The automatic project report — ~20 sections, each pulling live data
// ---------------------------------------------------------------------------

router.get('/project-report/:projectId', authenticate, authorize(), async (req, res, next) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const cancellableQuery = (sql, params) => queryCancellable(req, res, sql, params);
    const projectName = await projectNameFor(cancellableQuery, projectId);
    const sections = await autoProjectReport(cancellableQuery, projectId, { showMoney: await seesProjectMoney(req) });
    res.json({ success: true, data: { project_id: projectId, project_name: projectName, generated_at: new Date().toISOString(), sections } });
  } catch (error) { if (error.error_code) return next(error); res.status(500).json({ success: false, error: error.message }); }
});

// ?lang=ar gives the Arabic, right-to-left document; anything else the English one.
router.get('/project-report/:projectId/pdf', authenticate, authorize(), async (req, res, next) => {
  try {
    const projectId = parseInt(req.params.projectId, 10);
    const lang = req.query.lang === 'ar' ? 'ar' : 'en';
    const cancellableQuery = (sql, params) => queryCancellable(req, res, sql, params);
    const projectName = await projectNameFor(cancellableQuery, projectId, lang);
    const sections = await autoProjectReport(cancellableQuery, projectId, { showMoney: await seesProjectMoney(req) });
    const pdf = await renderDocument(lang === 'ar' ? arabicProjectReport({ sections, projectName, userName: req.user.name, date: new Date() }) : {
      docType: `PROJECT REPORT — ${projectName}`,
      number: `PR-${new Date().toISOString().slice(0, 10)}`,
      date: new Date(),
      meta: [['Project', projectName], ['Generated for', req.user.name], ['Sections', String(sections.length)]],
      columns: ['Section', 'Key figures'],
      rows: sections.map((s) => [s.title, (s.lines || []).slice(0, 4).join(' · ') || '-']),
      notes: sections.map((s) => s.title).join(' | '),
    });
    sendPdf(res, pdf, `project-report-${projectId}.pdf`);
  } catch (error) { if (error.error_code) return next(error); res.status(500).json({ success: false, error: error.message }); }
});

async function autoProjectReport(q, projectId, { showMoney }) {
  const rowsOf = async (sql, params) => (await q(sql, params)).rows;
  const count = (rows) => rows.length;
  const sum = (rows, key) => rows.reduce((s, r) => s + (parseFloat(r[key]) || 0), 0);
  const sections = [];
  // Each line carries its English text (the PDF) and the key and numbers the screen translates.
  const line = (key, english, params = {}) => ({ key, params, text: english.replace(/\{(\w+)\}/g, (match, name) => params[name]) });

  // 1 Executive summary
  const project = (await rowsOf('SELECT * FROM projects WHERE id = $1', [projectId]))[0] || {};
  sections.push({
    key: 'executive_summary', title: 'Executive Summary',
    lines: [
      line('status', 'Status: {status}', { status: project.status || '—' }),
      line('progress', 'Progress: {percent}%', { percent: project.completion_percentage || 0 }),
      ...(showMoney ? [line('contractValue', 'Contract value: {value}', { value: project.contract_value || project.budget || '—' })] : []),
    ],
  });

  // 2 Progress
  const acts = await rowsOf('SELECT * FROM schedule_activities WHERE project_id = $1', [projectId]);
  sections.push({
    key: 'progress', title: 'Progress',
    lines: [
      line('activities', 'Activities: {total}, completed: {completed}', { total: count(acts), completed: acts.filter((a) => (parseFloat(a.percent_complete) || 0) >= 100).length }),
      line('averageProgress', 'Average progress: {percent}%', { percent: acts.length ? Math.round(acts.reduce((s, a) => s + (parseFloat(a.percent_complete) || 0), 0) / acts.length) : 0 }),
    ],
  });

  // 3 Schedule + 4 Milestones
  const delayed = acts.filter((a) => a.planned_finish && new Date(a.planned_finish) < new Date() && (parseFloat(a.percent_complete) || 0) < 100);
  sections.push({ key: 'schedule', title: 'Schedule', lines: [line('delayedActivities', 'Delayed activities: {count}', { count: count(delayed) }), line('criticalOpen', 'Critical open: {count}', { count: acts.filter((a) => a.critical === true && (parseFloat(a.percent_complete) || 0) < 100).length })] });
  const milestones = await rowsOf('SELECT * FROM project_milestones WHERE project_id = $1', [projectId]);
  sections.push({
    key: 'milestones', title: 'Milestones',
    lines: [line('milestones', 'Total: {total}, achieved: {achieved}, late: {late}', { total: count(milestones), achieved: milestones.filter((m) => m.status === 'achieved').length, late: milestones.filter((m) => m.status !== 'achieved' && m.target_date && new Date(m.target_date) < new Date()).length })],
  });

  // 5 Manpower + 6 Equipment
  const attendance = await rowsOf(`SELECT * FROM attendance WHERE project_id = $1 AND date = CURRENT_DATE`, [projectId]);
  sections.push({ key: 'manpower', title: 'Manpower (today)', lines: [line('present', 'Present/late: {count}', { count: attendance.filter((a) => ['present', 'late'].includes(a.status)).length })] });
  const equipment = await rowsOf(`SELECT * FROM equipment_assignments WHERE project_id = $1 AND assigned_to IS NULL`, [projectId]);
  sections.push({ key: 'equipment', title: 'Equipment on site', lines: [line('activeAssignments', 'Active assignments: {count}', { count: count(equipment) })] });

  // 7 Quantities (Phase 8)
  const measurements = await rowsOf(`SELECT * FROM quantity_measurements WHERE project_id = $1 AND approval_state = 'approved'`, [projectId]);
  sections.push({ key: 'quantities', title: 'Approved quantities', lines: [line('measurements', 'Measurements: {count}, total qty: {quantity}', { count: count(measurements), quantity: Math.round(sum(measurements, 'quantity') * 1000) / 1000 })] });

  // 8 Procurement + 9 Materials
  const prs = await rowsOf('SELECT * FROM purchase_requests WHERE project_id = $1', [projectId]);
  const pos = await rowsOf('SELECT * FROM purchase_orders WHERE project_id = $1', [projectId]);
  sections.push({ key: 'procurement', title: 'Procurement', lines: [line('prs', 'PRs: {total} (open {open})', { total: count(prs), open: prs.filter((r) => !['approved', 'rejected'].includes(r.status)).length }), line('pos', 'POs: {total} (issued {issued})', { total: count(pos), issued: pos.filter((r) => r.status === 'issued').length })] });
  const mirs = await rowsOf('SELECT * FROM material_inspection_requests WHERE project_id = $1', [projectId]);
  sections.push({ key: 'materials', title: 'Material inspections', lines: [line('mirs', 'MIRs: {total}, pending: {pending}', { total: count(mirs), pending: mirs.filter((m) => m.status === 'pending').length })] });

  // 10 Quality + 11 Safety
  const wirs = await rowsOf('SELECT * FROM wirs WHERE project_id = $1', [projectId]);
  const qtests = await rowsOf('SELECT * FROM quality_tests WHERE project_id = $1', [projectId]);
  const ncrs = await rowsOf('SELECT * FROM ncrs WHERE project_id = $1', [projectId]);
  sections.push({ key: 'quality', title: 'Quality', lines: [line('wirs', 'WIRs: {total} (open {open})', { total: count(wirs), open: wirs.filter((w) => !['approved', 'approved_with_comments', 'rejected'].includes(w.status)).length }), line('tests', 'Tests: {total}, failed: {failed}', { total: count(qtests), failed: qtests.filter((t) => t.result === 'fail').length }), line('ncrsOpen', 'NCRs open: {count}', { count: ncrs.filter((n) => n.status !== 'closed').length })] });
  const incidents = await rowsOf('SELECT * FROM incidents WHERE project_id = $1', [projectId]);
  const permits = await rowsOf('SELECT * FROM permits WHERE project_id = $1', [projectId]);
  sections.push({ key: 'safety', title: 'Safety', lines: [line('openIncidents', 'Open incidents: {count}', { count: incidents.filter((i) => i.status !== 'closed').length }), line('ltis', 'LTIs: {count}', { count: incidents.filter((i) => i.is_lti === true).length }), line('activePermits', 'Active permits: {count}', { count: permits.filter((p) => p.status === 'active').length })] });

  // 12 RFIs + 13 Submittals + 14 Consultant observations
  const rfis = await rowsOf('SELECT * FROM project_rfis WHERE project_id = $1', [projectId]);
  const submittals = await rowsOf('SELECT * FROM project_submittals WHERE project_id = $1', [projectId]);
  const observations = await rowsOf('SELECT * FROM observations WHERE project_id = $1', [projectId]);
  sections.push({ key: 'rfis', title: 'RFIs', lines: [line('openOfTotal', 'Open: {open} / {total}', { open: rfis.filter((r) => r.status === 'open').length, total: count(rfis) })] });
  sections.push({ key: 'submittals', title: 'Submittals', lines: [line('underReview', 'Under review: {open} / {total}', { open: submittals.filter((s) => ['submitted', 'under_review'].includes(s.status)).length, total: count(submittals) })] });
  sections.push({ key: 'consultant_observations', title: 'Consultant observations', lines: [line('openOfTotal', 'Open: {open} / {total}', { open: observations.filter((o) => !['accepted', 'closed'].includes(o.status)).length, total: count(observations) })] });

  // 15 Variations + 16 Financial status
  const variations = await rowsOf('SELECT * FROM variations WHERE project_id = $1', [projectId]);
  sections.push({ key: 'variations', title: 'Variations', lines: [showMoney ? line('countValue', 'Count: {count}, value: {value}', { count: count(variations), value: Math.round(sum(variations, 'amount') * 100) / 100 }) : line('count', 'Count: {count}', { count: count(variations) })] });
  const invoicesRows = await rowsOf('SELECT * FROM invoices WHERE project_id = $1', [projectId]);
  const paymentsRows = await rowsOf('SELECT * FROM payments WHERE project_id = $1 AND voided_at IS NULL', [projectId]);
  const expensesRows = await rowsOf('SELECT * FROM expenses WHERE project_id = $1', [projectId]);
  if (showMoney) sections.push({
    key: 'financial_status', title: 'Financial status',
    lines: [
      line('invoiced', 'Invoiced: {value}', { value: Math.round(sum(invoicesRows, 'amount') * 100) / 100 }),
      line('collected', 'Collected: {value}', { value: Math.round(sum(paymentsRows, 'amount') * 100) / 100 }),
      line('expenses', 'Expenses: {value}', { value: Math.round(sum(expensesRows, 'amount') * 100) / 100 }),
    ],
  });

  // 17 Photos + 18 Key risks + 19 Actions
  const photos = await rowsOf('SELECT * FROM photos WHERE project_id = $1', [projectId]);
  sections.push({ key: 'photos', title: 'Photos', lines: [line('totalPhotos', 'Total photos: {count}', { count: count(photos) })] });
  const lateMilestones = milestones.filter((m) => m.status !== 'achieved' && m.target_date && new Date(m.target_date) < new Date());
  sections.push({
    key: 'key_risks', title: 'Key risks',
    lines: [line('delayedActivities', 'Delayed activities: {count}', { count: count(delayed) }), line('lateMilestones', 'Late milestones: {count}', { count: count(lateMilestones) })],
  });
  const actionItems = await rowsOf('SELECT * FROM action_items WHERE project_id = $1 AND status IN (\'open\',\'in_progress\')', [projectId]);
  sections.push({ key: 'actions', title: 'Open actions', lines: [line('count', 'Count: {count}', { count: count(actionItems) })] });

  return sections.map(({ lines, ...section }) => ({ ...section, lines: lines.map((l) => l.text), items: lines.map(({ key, params }) => ({ key, params })) }));
}

// Scheduled report sweep — runs each due report, stores its rows with the run and tells the people who may
// read it through the in-app feed only (never email). The stored rows are rendered per viewer at download, so
// internal columns stay hidden from whoever may not see them.
// ---------------------------------------------------------------------------

const PERIOD_DAYS = { weekly: 7, monthly: 30 };

async function generateScheduledReport(jobId, now) {
  return transaction(async (client) => {
    const q = client.query.bind(client);
    const job = (await q('SELECT * FROM scheduled_reports WHERE id = $1 AND is_active = true FOR UPDATE SKIP LOCKED', [jobId])).rows[0];
    if (!job) return null;
    if (job.last_run_at && now - new Date(job.last_run_at) <= (PERIOD_DAYS[job.frequency] || 30) * 86400000) return null;
    const recipients = typeof job.recipients === 'string' ? JSON.parse(job.recipients) : (job.recipients || []);
    const spec = REPORTS[job.report_key];
    const unsupported = !spec ? 'Unknown report'
      : (spec.table === 'employees' && job.project_id != null ? 'This report cannot be limited to a project' : null);
    if (unsupported) {
      // Permanent: record it once per period instead of every sweep.
      await q(`INSERT INTO scheduled_report_runs (scheduled_report_id, status, error) VALUES ($1,'failed',$2)`, [job.id, unsupported]);
      await q('UPDATE scheduled_reports SET last_run_at = $1 WHERE id = $2', [now, job.id]);
      return null;
    }
    const scopeColumn = spec.table === 'projects' ? 'id' : 'project_id';
    const rows = (await q(
      `SELECT ${spec.columns.map(([key]) => key).join(', ')} FROM ${spec.from || spec.table}${job.project_id != null ? ` WHERE ${scopeColumn} = $1` : ''} ORDER BY id DESC`,
      job.project_id != null ? [job.project_id] : []
    )).rows;
    // Only the latest output is kept; older runs remain as history.
    await q('UPDATE scheduled_report_runs SET output = NULL WHERE scheduled_report_id = $1 AND output IS NOT NULL', [job.id]);
    const run = (await q(
      `INSERT INTO scheduled_report_runs (scheduled_report_id, status, recipient_count, output) VALUES ($1,'generated',$2,$3::jsonb) RETURNING id`,
      [job.id, recipients.length, JSON.stringify({ rows })]
    )).rows[0];
    await q('UPDATE scheduled_reports SET last_run_at = $1 WHERE id = $2', [now, job.id]);
    await logActivity({ userId: job.created_by, userName: 'system', userRole: 'system', action: 'create', module: 'reports', description: `Generated scheduled report "${job.name}" (${rows.length} rows)`, entityId: job.id, entityType: 'scheduled_report' }, { query: q });
    return { job, spec, recipients, runId: run.id, rowCount: rows.length };
  });
}

async function notifyScheduledReport({ job, spec, recipients, runId, rowCount }) {
  const ids = [...recipients, job.created_by].map(Number).filter(Number.isSafeInteger);
  const users = (await query(
    `SELECT id, name, email, role FROM users WHERE is_active = true AND (id = ANY($1::int[]) OR role = ANY($2::text[]))`, [ids, TOP_ROLES]
  )).rows;
  let notified = 0;
  for (const user of users) {
    if (isExternalPortalRole(user.role)) continue;
    // Only people the download would accept are told about it.
    const decision = await policy.evaluate({ user, module: spec.module, action: 'view', projectId: job.project_id });
    if (!decision.allowed || (job.project_id == null && !decision.company_wide)) continue;
    if (!(await policy.evaluate({ user, module: 'reports', action: 'view', projectId: job.project_id })).allowed) continue;
    const result = await require('../services/notificationService').notify({
      userId: user.id, user,
      title: `Scheduled report generated: ${spec.label} — ${job.name}`,
      body: `${rowCount} rows for project #${job.project_id || 'all'}. Download it from Reports.`,
      eventType: 'report.generated', entityType: 'scheduled_report', entityId: job.id,
    }, { channels: ['in_app'] });
    if (result.ok) notified += 1;
  }
  if (notified) await query(`UPDATE scheduled_report_runs SET status = 'notified' WHERE id = $1`, [runId]);
}

async function runScheduledReportSweep({ now = new Date() } = {}) {
  const jobs = (await query('SELECT id FROM scheduled_reports WHERE is_active = true ORDER BY id')).rows;
  for (const { id } of jobs) {
    try {
      const made = await generateScheduledReport(id, now);
      if (made) await notifyScheduledReport(made);
    } catch (e) {
      console.error(`[REPORTS] scheduled report ${id} failed:`, e.message);
      await query(`INSERT INTO scheduled_report_runs (scheduled_report_id, status, error) VALUES ($1,'failed',$2)`, [id, e.message]);
    }
  }
}

function initScheduledReportScheduler() {
  // Phase 3.4: one leader across backend instances (sweepLeader), the start-up pass included.
  const { execute } = sweepLeader.leaderInterval('scheduled_reports', 60 * 60 * 1000, () => runScheduledReportSweep());
  execute().catch((e) => console.error('[REPORTS] scheduled sweep failed:', e.message));
}

module.exports = Object.assign(router, { initScheduledReportScheduler, runScheduledReportSweep });
