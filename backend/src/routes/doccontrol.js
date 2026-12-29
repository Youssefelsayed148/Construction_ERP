const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
const express = require('express');
const { nextNumber } = require('../services/numbering');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { queryPaginated, paginateRows } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { logActivity, fireEvent } = require('../utils/activity');
const { auditedTransaction } = require('../utils/auditedTransaction');
const { auditedMutation, rowSnapshot } = require('../utils/auditedMutation');
const { dateOnly } = require('../utils/validation');
const { normalizeDateFields } = require('../utils/dateOnly');
const { routeFail, typedBody } = require('../utils/typedRoute');
const { svcError } = require('../utils/serviceErrors');
const { isExternalPortalRole } = require('../services/portalFamily');

// Mounted at /api/docs — document library with versioning, RFIs, submittals.
// File uploads go through /api/documents/upload first; this router stores the returned URLs.

function rejectLegacyResponse(res, replacement) {
  return res.status(410).json({
    success: false,
    error: 'Single-answer responses are retired; use the revisioned response register.',
    error_code: 'staged_response_required',
    error_params: { replacement },
  });
}

// F1.4: every document mutation writes the activity_log row AND an audit_events before/after row (with the
// caller's ip and request id) in the same transaction as the change. work(q) returns the auditedMutation
// shape, or null for a no-op (not found / nothing matched), which writes no audit row.
async function documentMutation(req, action, work) {
  const out = await auditedMutation(req, { action, module: 'documents', entityType: 'project_document' }, async (q) => {
    const result = await work(q);
    return result || { skipAudit: true, data: null };
  });
  return out.data;
}

// Closeout batch A-6 item 4: the legacy single-answer fields this router still
// returns (RFI `answer`/`answered_by`/`answered_by_name`/`answered_at`, submittal
// `response`/`responded_by`/`responded_by_name`/`responded_at`) are dual-written
// by services/consultantEngine.js alongside the revisioned rfi_responses /
// submittal_revisions registers, and frontend/src/pages/ProjectDocuments.js still
// reads `r.answer` and `s.response` directly from these list responses. They are
// not dead, so they are not retired here; no shared Deprecation/Sunset-header
// helper exists elsewhere in the repo, so this is a small one-off. See
// docs/POST_LAUNCH_BACKLOG.md for the tracked retirement follow-up.
const LEGACY_SINGLE_ANSWER_SUNSET = 'Tue, 26 Jan 2027 00:00:00 GMT'; // 90 days from 2026-10-28
function markLegacySingleAnswerShape(res) {
  res.set('Deprecation', 'true');
  res.set('Sunset', LEGACY_SINGLE_ANSWER_SUNSET);
}

// ============ CATEGORIES ============

router.get('/categories', authenticate, authorize(), async (req, res) => {
  try {
    const result = await query('SELECT * FROM document_categories ORDER BY parent_id NULLS FIRST, name');
    res.json({ success: true, data: result.rows });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /categories', req); }
});

router.post('/categories', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({ name: Joi.string().required(), parent_id: Joi.number().integer().allow(null).optional() });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const out = await auditedMutation(req, { action: 'create', module: 'doccontrol', entityType: 'document_category' }, async (q) => {
      const result = await q('INSERT INTO document_categories (name, parent_id) VALUES ($1,$2) RETURNING *', [value.name, value.parent_id]);
      return { data: result.rows[0], entityId: result.rows[0].id, after: result.rows[0], description: `Created document category ${value.name}` };
    });
    res.status(201).json({ success: true, data: out.data });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /categories', req); }
});

// ============ DOCUMENTS ============

// file_url is always the revision in force. While a newer revision waits for approval, pending_* describe that one and
// approved_* the revision in force; otherwise they are null.
const REVISION_COLUMNS = `av.version_no AS approved_version_no, av.revision_code AS approved_revision_code,
       pv.version_no AS pending_version_no, pv.file_url AS pending_file_url`;
const REVISION_JOINS = `LEFT JOIN document_versions av ON av.id = d.approved_version_id
       LEFT JOIN document_versions pv ON pv.document_id = d.id AND pv.is_current = true AND d.approved_version_id IS NOT NULL`;

router.get('/documents', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, category_id, document_type, status, search } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) { conditions.push(`d.project_id = $${idx++}`); params.push(project_id); }
    if (category_id) { conditions.push(`d.category_id = $${idx++}`); params.push(category_id); }
    if (document_type) { conditions.push(`d.document_type = $${idx++}`); params.push(document_type); }
    if (status) { conditions.push(`d.status = $${idx++}`); params.push(status); }
    if (search) { conditions.push(`(d.title ILIKE $${idx} OR d.description ILIKE $${idx})`); params.push(`%${search}%`); idx++; }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await queryPaginated(req, res, query, {
      sql: `SELECT d.*, dc.name as category_name, u.name as uploaded_by_name, au.name as approved_by_name, sd.title AS superseded_by_title, sd.doc_number AS superseded_by_number, ${REVISION_COLUMNS}
       FROM project_documents d
       LEFT JOIN document_categories dc ON d.category_id = dc.id
       LEFT JOIN users u ON d.uploaded_by = u.id
       LEFT JOIN users au ON d.approved_by = au.id
       LEFT JOIN project_documents sd ON sd.id = d.superseded_by_doc_id
       ${REVISION_JOINS}
       ${where}`,
      params,
      orderBy: [{ column: 'd.updated_at', direction: 'DESC' }],
    });
    res.json({ success: true, data: result.rows.map((doc) => normalizeDateFields(doc, ['issue_date', 'review_due_date'])) });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /documents', req); }
});

router.get('/documents/:id', authenticate, authorize(), async (req, res) => {
  try {
    const [doc, versions] = await Promise.all([
      query(
        `SELECT d.*, dc.name as category_name, u.name as uploaded_by_name, ${REVISION_COLUMNS} FROM project_documents d
         LEFT JOIN document_categories dc ON d.category_id = dc.id
         ${REVISION_JOINS}
         LEFT JOIN users u ON d.uploaded_by = u.id WHERE d.id = $1`,
        [req.params.id]
      ),
      query(
        `SELECT dv.*, u.name as uploaded_by_name FROM document_versions dv
         LEFT JOIN users u ON dv.uploaded_by = u.id WHERE dv.document_id = $1 ORDER BY dv.version_no DESC`,
        [req.params.id]
      ),
    ]);
    if (doc.rows.length === 0) return res.status(404).json({ success: false, error: 'Document not found' });
    res.json({ success: true, data: { ...doc.rows[0], versions: versions.rows } });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /documents/:id', req); }
});

router.post('/documents', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      category_id: Joi.number().integer().allow(null).optional(),
      title: Joi.string().required(),
      description: Joi.string().allow('').optional(),
      document_type: Joi.string().valid('drawing', 'contract', 'report', 'photo', 'rfi', 'other').default('drawing'),
      file_url: Joi.string().required(),
      file_type: Joi.string().allow('').optional(),
      file_size_bytes: Joi.number().integer().optional(),
      tags: Joi.array().items(Joi.string()).default([]),
      portal_visibility: Joi.string().valid('internal', 'client', 'consultant', 'subcontractor', 'all_external').default('internal'),
      confidentiality: Joi.string().valid('public', 'internal', 'confidential', 'restricted').default('internal'),
      issue_date: dateOnly().allow(null).optional(),
      // Phase 21 register dimension
      doc_type: Joi.string().valid('drawing', 'specification', 'contract', 'report', 'method_statement', 'as_built', 'o_m', 'other').default('other'),
      doc_status: Joi.string().valid('draft', 'in_review', 'approved', 'superseded', 'void').default('draft'),
      discipline: Joi.string().valid('architectural', 'structural', 'civil', 'mechanical', 'electrical', 'plumbing', 'hvac', 'fire', 'general').allow(null).optional(),
      project_location_id: Joi.number().integer().allow(null).optional(),
      package: Joi.string().allow('', null).optional(),
      originator_organization_id: Joi.number().integer().allow(null).optional(),
      recipient_organization_id: Joi.number().integer().allow(null).optional(),
      review_due_date: dateOnly().allow(null).optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);
    if (value.portal_visibility !== 'internal' && value.confidentiality !== 'public') {
      return res.status(400).json({ success: false, error_code: 'external_visibility_requires_public_confidentiality' });
    }

    const result = await documentMutation(req, 'create', async (q) => {
      if (value.project_location_id != null) {
        const location = await q('SELECT 1 FROM project_locations WHERE id = $1 AND project_id = $2', [value.project_location_id, authorizedProjectId(req, value)]);
        if (!location.rows.length) throw Object.assign(new Error('document_location_project_mismatch'), { status: 400, error_code: 'document_location_project_mismatch' });
      }
      for (const organizationId of [value.originator_organization_id, value.recipient_organization_id].filter((id) => id != null)) {
        const participant = await q('SELECT 1 FROM project_participants WHERE project_id = $1 AND organization_id = $2', [authorizedProjectId(req, value), organizationId]);
        if (!participant.rows.length) throw Object.assign(new Error('document_organization_project_mismatch'), { status: 400, error_code: 'document_organization_project_mismatch' });
      }
      const inserted = await q(
      `INSERT INTO project_documents (project_id, category_id, title, description, document_type, file_url, file_type, file_size_bytes, tags, uploaded_by, portal_visibility,
         doc_type, doc_status, discipline, project_location_id, package, originator_organization_id, recipient_organization_id, review_due_date,
         issue_date, confidentiality)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
      [authorizedProjectId(req, value), value.category_id, value.title, value.description, value.document_type,
       value.file_url, value.file_type, value.file_size_bytes, JSON.stringify(value.tags), req.user.id, value.portal_visibility,
       value.doc_type, value.doc_status, value.discipline || null, value.project_location_id || null,
       value.package || null, value.originator_organization_id || null, value.recipient_organization_id || null, value.review_due_date || null,
       value.issue_date || null, value.confidentiality]
      );

    // Record v1 in version history
      await q(
      `INSERT INTO document_versions (document_id, version_no, file_url, file_type, file_size_bytes, change_description, uploaded_by)
       VALUES ($1,1,$2,$3,$4,'Initial version',$5)`,
      [inserted.rows[0].id, value.file_url, value.file_type, value.file_size_bytes, req.user.id]
      );
      const row = inserted.rows[0];
      return { data: inserted, entityId: row.id, projectId: row.project_id, after: row, newStatus: row.doc_status, description: `Uploaded document "${value.title}"` };
    });
    res.status(201).json({ success: true, data: normalizeDateFields(result.rows[0], ['issue_date', 'review_due_date']) });
  } catch (error) {
    if (error.error_code) return res.status(error.status || 400).json({ success: false, error_code: error.error_code });
    res.status(500).json({ success: false, error_code: 'document_create_failed' });
  }
});

// Upload a new version — bumps version, archives previous file in document_versions.
// The document resets to draft pending re-approval and the revision code bumps
// (exactly one current revision). An approved revision stays in force, with its
// file as the document's file, until the new one is approved.
router.post('/documents/:id/versions', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      file_url: Joi.string().required(),
      file_type: Joi.string().allow('').optional(),
      file_size_bytes: Joi.number().integer().optional(),
      change_description: Joi.string().allow('').optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    // One transaction, serialised on the document row: the previous current version is superseded first,
    // then the new one is inserted as the only current version (a unique index enforces that).
    const uploaded = await documentMutation(req, 'update', async (q) => {
      const locked = await q('SELECT * FROM project_documents WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (locked.rows.length === 0) return null;
      const doc = locked.rows[0];
      // The document row is locked, so reading the latest version number and adding one cannot race.
      const latest = await q('SELECT version_no FROM document_versions WHERE document_id = $1 ORDER BY version_no DESC LIMIT 1', [doc.id]);
      const lastNo = latest.rows.length ? Number(latest.rows[0].version_no) : 0;
      const newVersion = (lastNo > (Number(doc.version) || 0) ? lastNo : Number(doc.version) || 0) + 1;
      const revisionCode = doc.revision_code
        ? `R${(parseInt(String(doc.revision_code).replace(/^R/i, ''), 10) || 0) + 1}`
        : 'R0';
      const reset = await doccontrolEngine.supersedeForNewRevision(q, doc.id, revisionCode);
      if (reset.approved_version_id != null) await q('UPDATE project_documents SET version = $1 WHERE id = $2', [newVersion, doc.id]);
      else await q('UPDATE project_documents SET version = $1, file_url = $3, file_type = $4, file_size_bytes = $5 WHERE id = $2', [newVersion, doc.id, value.file_url, value.file_type, value.file_size_bytes]);
      const inserted = await q(
        `INSERT INTO document_versions (document_id, version_no, file_url, file_type, file_size_bytes, change_description, uploaded_by, revision_code, is_current, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,'current') RETURNING *`,
        [doc.id, newVersion, value.file_url, value.file_type, value.file_size_bytes, value.change_description, req.user.id, revisionCode]
      );
      const updated = await q('SELECT * FROM project_documents WHERE id = $1', [doc.id]);
      return {
        data: { doc, newVersion, revisionCode, revision: inserted.rows[0], updated: updated.rows[0] },
        entityId: doc.id, projectId: doc.project_id, before: doc, after: updated.rows[0],
        oldStatus: doc.doc_status, newStatus: updated.rows[0].doc_status,
        description: `Uploaded v${newVersion} (${revisionCode}) of "${doc.title}" — ${reset.approved_version_id != null ? 'approved revision stays in force until approval' : 'previous revision superseded'}`,
      };
    });
    if (!uploaded) return res.status(404).json({ success: false, error: 'Document not found' });
    const { doc, newVersion, revisionCode } = uploaded;

    res.status(201).json({ success: true, data: uploaded.updated, revision: uploaded.revision });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /documents/:id/versions', req); }
});

router.put('/documents/:id', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      category_id: Joi.number().integer().allow(null),
      title: Joi.string(), description: Joi.string().allow(''),
      document_type: Joi.string().valid('drawing', 'contract', 'report', 'photo', 'rfi', 'other'),
      status: Joi.string().valid('draft', 'review', 'archived'),
      tags: Joi.array().items(Joi.string()),
      portal_visibility: Joi.string().valid('internal', 'client', 'consultant', 'subcontractor', 'all_external'),
      confidentiality: Joi.string().valid('public', 'internal', 'confidential', 'restricted'),
      issue_date: dateOnly().allow(null),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const result = await documentMutation(req, 'update', async (q) => {
      const current = (await q('SELECT * FROM project_documents WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!current) return null;
      const visibility = value.portal_visibility || current.portal_visibility || 'internal';
      const confidentiality = value.confidentiality || current.confidentiality || 'internal';
      if (visibility !== 'internal' && confidentiality !== 'public') {
        const scopedError = new Error('external_visibility_requires_public_confidentiality');
        scopedError.status = 400; scopedError.error_code = 'external_visibility_requires_public_confidentiality'; throw scopedError;
      }
      const sets = []; const params = []; let idx = 1;
      for (const [k, v] of Object.entries(value)) {
        if (v === undefined) continue;
        if (k === 'tags') { sets.push(`tags = $${idx++}::jsonb`); params.push(JSON.stringify(v)); }
        else { sets.push(`${k} = $${idx++}`); params.push(v); }
      }
      // Archiving withdraws the document, including an approved revision kept in force behind a pending one.
      if (value.status === 'archived') sets.push('approved_version_id = NULL');
      params.push(req.params.id);
      const updated = await q(`UPDATE project_documents SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${idx} RETURNING *`, params);
      const row = updated.rows[0];
      return { data: updated, entityId: row.id, projectId: row.project_id, before: current, after: row, oldStatus: current.status, newStatus: row.status, description: `Updated document ${row.title}` };
    });
    if (!result) return res.status(404).json({ success: false, error: 'Document not found' });
    if (!result.rows?.length) return res.status(404).json({ success: false, error: 'Document not found' });
    res.json({ success: true, data: normalizeDateFields(result.rows[0], ['issue_date']) });
  } catch (error) {
    if (error.error_code) return res.status(error.status || 400).json({ success: false, error_code: error.error_code });
    res.status(500).json({ success: false, error_code: 'document_update_failed' });
  }
});

// Submit for approval (document controllers submit; approving needs the separate `approve` action).
router.post('/documents/:id/submit', authenticate, authorize(), async (req, res) => {
  try {
    const result = await documentMutation(req, 'submit', async (q) => {
      const before = (await q('SELECT * FROM project_documents WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!before) throw svcError(404, 'record_not_found', 'Document not found');
      if (before.doc_status === 'superseded') throw svcError(409, 'document_superseded', 'This document is replaced by another one');
      if (!['draft', 'rejected'].includes(before.status)) throw svcError(409, 'document_cannot_be_submitted', `A ${before.status} document cannot be submitted`);
      const r = await q("UPDATE project_documents SET status = 'submitted', updated_at = NOW() WHERE id = $1 RETURNING *", [before.id]);
      const row = r.rows[0];
      return { data: r, entityId: row.id, projectId: row.project_id, before, after: row, oldStatus: before.status, newStatus: row.status, description: `Document "${row.title}" submitted for approval` };
    });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /documents/:id/submit', req); }
});

router.post('/documents/:id/:action(approve|reject)', authenticate, authorize(), async (req, res) => {
  try {
    const newStatus = req.params.action === 'approve' ? 'approved' : 'rejected';
    const result = await documentMutation(req, req.params.action, async (q) => {
      const before = (await q('SELECT * FROM project_documents WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (before && before.doc_status === 'superseded') throw svcError(409, 'document_superseded', 'This document is replaced by another one');
      if (before && newStatus === 'approved') await doccontrolEngine.publishCurrentRevision(q, before.id);
      const r = await q(
        `UPDATE project_documents SET status = $1, approved_by = $2, approved_at = NOW(), updated_at = NOW() WHERE id = $3 RETURNING *`,
        [newStatus, req.user.id, req.params.id]
      );
      const row = r.rows[0];
      if (!row) return { data: r, skipAudit: true };
      return { data: r, entityId: row.id, projectId: row.project_id, before, after: row, oldStatus: before && before.status, newStatus, description: `Document "${row.title}" ${newStatus}` };
    });
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Document not found' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /documents/:id/:action(approve|reject)', req); }
});

router.delete('/documents/:id', authenticate, authorize(), async (req, res) => {
  try {
    const result = await documentMutation(req, 'delete', async (q) => {
      const before = await rowSnapshot(q, 'project_documents', req.params.id);
      const r = await q('DELETE FROM project_documents WHERE id = $1 RETURNING title', [req.params.id]);
      if (!r.rows[0]) return { data: r, skipAudit: true };
      return { data: r, entityId: before.id, projectId: before.project_id, before, oldStatus: before.status, description: `Deleted document "${r.rows[0].title}"` };
    });
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Document not found' });
    res.json({ success: true, message: 'Document deleted' });
  } catch (error) { routeFail(res, error, 'doccontrol.DELETE /documents/:id', req); }
});

// ============ RFIs ============

router.get('/rfis', authenticate, authorize(), async (req, res) => {
  try {
    markLegacySingleAnswerShape(res); // see docs/POST_LAUNCH_BACKLOG.md: answer/answered_by(_name)/answered_at are legacy
    const { project_id, status } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) { conditions.push(`r.project_id = $${idx++}`); params.push(project_id); }
    if (status) { conditions.push(`r.status = $${idx++}`); params.push(status); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await queryPaginated(req, res, query, { sql: `SELECT r.*, ru.name as raised_by_name, au.name as answered_by_name,
              pl.name AS project_location_name, wp.code AS work_package_code,
              (r.status = 'open' AND r.due_date IS NOT NULL AND r.due_date < CURRENT_DATE) as is_overdue
       FROM project_rfis r
       LEFT JOIN users ru ON r.raised_by = ru.id LEFT JOIN users au ON r.answered_by = au.id
       LEFT JOIN project_locations pl ON pl.id = r.project_location_id
       LEFT JOIN work_packages wp ON wp.id = r.work_package_id
       ${where} ORDER BY r.created_at DESC`, params: params, orderBy: [{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: result.rows });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /rfis', req); }
});

router.post('/rfis', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      subject: Joi.string().required(),
      question: Joi.string().allow('').optional(),
      category: Joi.string().allow('').optional(),
      priority: Joi.string().valid('low', 'normal', 'high', 'urgent').default('normal'),
      due_date: Joi.date().iso().allow(null).optional(),
      project_location_id: Joi.number().integer().positive().allow(null).optional(),
      work_package_id: Joi.number().integer().positive().allow(null).optional(),
      cost_impact: Joi.number().min(-9999999999999).max(9999999999999).precision(2).allow(null).optional(),
      schedule_impact_days: Joi.number().integer().min(-36500).max(36500).allow(null).optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);

    const result = await auditedTransaction(async (q) => {
      if (value.project_location_id != null) {
        const location = (await q('SELECT id FROM project_locations WHERE id = $1 AND project_id = $2', [value.project_location_id, authorizedProjectId(req, value)])).rows[0];
        if (!location) throw Object.assign(new Error('RFI location must belong to the selected project'), { status: 400, error_code: 'rfi_location_project_mismatch' });
      }
      if (value.work_package_id != null) {
        const workPackage = (await q('SELECT id FROM work_packages WHERE id = $1 AND project_id = $2', [value.work_package_id, authorizedProjectId(req, value)])).rows[0];
        if (!workPackage) throw Object.assign(new Error('RFI work package must belong to the selected project'), { status: 400, error_code: 'rfi_work_package_project_mismatch' });
      }
      const rfiNumber = await nextNumber(q, { table: 'project_rfis', column: 'rfi_number', prefix: `RFI-${authorizedProjectId(req, value)}`, pad: 3 });
      const inserted = await q(
      `INSERT INTO project_rfis (rfi_number, project_id, subject, question, category, priority, due_date,
         project_location_id, work_package_id, cost_impact, schedule_impact_days, raised_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [rfiNumber, authorizedProjectId(req, value), value.subject, value.question, value.category, value.priority, value.due_date,
       value.project_location_id ?? null, value.work_package_id ?? null, value.cost_impact ?? null, value.schedule_impact_days ?? null, req.user.id]
      );
      await fireEvent({ eventType: 'rfi.submitted', entityType: 'project_rfi', entityId: inserted.rows[0].id, userId: req.user.id, userName: req.user.name, userRole: req.user.role, payload: { project_id: authorizedProjectId(req, value), rfi_number: rfiNumber, subject: value.subject, status: 'open' } }, { query: q });
      return { ...inserted, rfiNumber };
    }, (r) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'documents', description: `Raised ${r.rfiNumber}: ${value.subject}`, entityId: r.rows[0].id, entityType: 'project_rfi' }));
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { res.status(error.status || 500).json({ success: false, error: error.message, ...(error.error_code ? { error_code: error.error_code } : {}) }); }
});

router.post('/rfis/:id/respond', authenticate, authorize(), async (req, res) => {
  return rejectLegacyResponse(res, '/api/v1/rfis/:id/responses');
});

router.post('/rfis/:id/close', authenticate, authorize(), async (req, res) => {
  try {
    const closed = await auditedMutation(req, { action: 'close', module: 'doccontrol', entityType: 'project_rfi' }, async (q) => {
    const before = (await q('SELECT * FROM project_rfis WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
    const result = await q(
      `UPDATE project_rfis SET status = 'closed', updated_at = NOW() WHERE id = $1 AND status = 'answered' RETURNING *`,
      [req.params.id]
    );
    if (result.rows.length === 0) return { skipAudit: true, rows: [] };
    await fireEvent({ eventType: 'rfi.closed', entityType: 'project_rfi', entityId: parseInt(req.params.id, 10), userId: req.user.id, userName: req.user.name, userRole: req.user.role, payload: { project_id: result.rows[0].project_id, rfi_number: result.rows[0].rfi_number, status: 'closed' } }, { query: q });
    return { rows: result.rows, entityId: result.rows[0].id, projectId: result.rows[0].project_id, before, after: result.rows[0], oldStatus: before && before.status, newStatus: 'closed', description: `Closed RFI ${result.rows[0].rfi_number}` };
    });
    if (closed.rows.length === 0) return res.status(404).json({ success: false, error: 'RFI not found or not answered yet' });
    res.json({ success: true, data: closed.rows[0] });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /rfis/:id/close', req); }
});

// ============ SUBMITTALS ============

router.get('/submittals', authenticate, authorize(), async (req, res) => {
  try {
    markLegacySingleAnswerShape(res); // see docs/POST_LAUNCH_BACKLOG.md: response/responded_by(_name)/responded_at are legacy
    const { project_id, status } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) { conditions.push(`s.project_id = $${idx++}`); params.push(project_id); }
    if (status) { conditions.push(`s.status = $${idx++}`); params.push(status); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await queryPaginated(req, res, query, { sql: `SELECT s.*, su.name as submitted_by_name, ru.name as responded_by_name FROM project_submittals s
       LEFT JOIN users su ON s.submitted_by = su.id LEFT JOIN users ru ON s.responded_by = ru.id
       ${where} ORDER BY s.created_at DESC`, params: params, orderBy: [{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: result.rows });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /submittals', req); }
});

router.post('/submittals', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      title: Joi.string().required(),
      submittal_type: Joi.string().valid('material', 'shop_drawing', 'sample', 'method').default('material'),
      submitted_to: Joi.string().allow('').optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);

    const result = await auditedTransaction(async (q) => {
      const subNumber = await nextNumber(q, { table: 'project_submittals', column: 'submittal_number', prefix: `SUB-${authorizedProjectId(req, value)}`, pad: 3 });
      const inserted = await q(
      `INSERT INTO project_submittals (submittal_number, project_id, title, submittal_type, submitted_to, submitted_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [subNumber, authorizedProjectId(req, value), value.title, value.submittal_type, value.submitted_to, req.user.id]
      );
      await fireEvent({ eventType: 'submittal.created', entityType: 'project_submittal', entityId: inserted.rows[0].id, userId: req.user.id, userName: req.user.name, userRole: req.user.role, payload: { project_id: authorizedProjectId(req, value), submittal_number: subNumber, title: value.title, status: 'submitted' } }, { query: q });
      return { ...inserted, subNumber };
    }, (r) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'documents', description: `Submitted ${r.subNumber}: ${value.title}`, entityId: r.rows[0].id, entityType: 'project_submittal' }));
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /submittals', req); }
});

router.post('/submittals/:id/respond', authenticate, authorize(), async (req, res) => {
  return rejectLegacyResponse(res, '/api/v1/submittals/:id/revisions');
});

// ============================================================================
// PHASE 21 — enterprise document control: controlled registers, revision
// rules, transmittals, correspondence, auto-numbering, cross-record search.
// The revision-history and approval-reset logic above is kept and extended.
// ============================================================================

const doccontrolEngine = require('../services/doccontrolEngine');
const { canExternalViewDocument } = require('../services/documentVisibility');
const { renderDocument } = require('../utils/procurementPdf');

function documentProjectAllowed(req, projectId) {
  return req.accessScope?.companyWide || (req.accessScope?.projectIds || []).includes(Number(projectId));
}

function transmittalFailure(res, status, code) {
  return res.status(status).json({ success: false, error_code: code });
}

const DOC_REGISTER_SELECT = `
  SELECT d.*, dc.name as category_name, COALESCE(oo.name_en, oo.name_ar) as originator_name,
         COALESCE(ro.name_en, ro.name_ar) as recipient_name, u.name as uploaded_by_name,
         au.name as approved_by_name, pl.name as location_name
  FROM project_documents d
  LEFT JOIN document_categories dc ON d.category_id = dc.id
  LEFT JOIN organizations oo ON d.originator_organization_id = oo.id
  LEFT JOIN organizations ro ON d.recipient_organization_id = ro.id
  LEFT JOIN users u ON d.uploaded_by = u.id
  LEFT JOIN users au ON d.approved_by = au.id
  LEFT JOIN project_locations pl ON d.project_location_id = pl.id`;

function sendPdf(res, buffer, filename) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}

async function projectNameFor(q, projectId) {
  try {
    const r = await q('SELECT name_en, name_ar FROM projects WHERE id = $1', [projectId]);
    return r.rows[0] ? (r.rows[0].name_en || r.rows[0].name_ar || `Project #${projectId}`) : `Project #${projectId}`;
  } catch (e) { return `Project #${projectId}`; }
}

// ---------------------------------------------------------------------------
// Controlled registers — current documents by type/discipline/package
// ---------------------------------------------------------------------------

router.get('/registers', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, doc_type, discipline, package: pkg, status: docStatus, current } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) { conditions.push(`d.project_id = $${idx++}`); params.push(project_id); }
    if (doc_type) { conditions.push(`d.doc_type = $${idx++}`); params.push(doc_type); }
    if (discipline) { conditions.push(`d.discipline = $${idx++}`); params.push(discipline); }
    if (pkg) { conditions.push(`d.package = $${idx++}`); params.push(pkg); }
    if (docStatus) { conditions.push(`d.doc_status = $${idx++}`); params.push(docStatus); }
    if (current === 'true') conditions.push(`d.is_current = true`);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await queryPaginated(req, res, query, { sql: `${DOC_REGISTER_SELECT} ${where} ORDER BY d.doc_number NULLS LAST, d.created_at DESC`, params: params, orderBy: [{"column":"doc_number","direction":"ASC"},{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: r.rows.map((doc) => normalizeDateFields(doc, ['issue_date', 'review_due_date'])) });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /registers', req); }
});

// Register a document into the controlled register — assigns
// PROJECT-DISCIPLINE-TYPE-SEQ-REV (idempotent per document).
router.post('/documents/:id/register', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({ revision_code: Joi.string().allow('', null).optional() });
    const { error, value } = schema.validate(req.body || {});
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const doc = await documentMutation(req, 'update', async (q) => {
      const before = await rowSnapshot(q, 'project_documents', req.params.id);
      const result = await doccontrolEngine.registerDocument(q, { documentId: req.params.id, revisionCode: value.revision_code || 'R0' });
      return { data: result, entityId: result.id, projectId: result.project_id, before, after: result, description: `Registered document ${result.doc_number}` };
    });
    res.json({ success: true, data: doc });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /documents/:id/register', req); }
});

// Supersede — point an old document at its replacement.
router.post('/documents/:id/supersede', authenticate, authorize(), async (req, res) => {
  try {
    const value = typedBody(Joi.object({ replacement_document_id: Joi.number().integer().required() }), req, res);
    if (!value) return;
    const doc = await documentMutation(req, 'update', async (q) => {
      const before = await rowSnapshot(q, 'project_documents', req.params.id);
      const result = await doccontrolEngine.supersedeDocument(q, req.params.id, value.replacement_document_id, req.user);
      return { data: result, entityId: result.id, projectId: result.project_id, before, after: result, oldStatus: before && before.doc_status, newStatus: result.doc_status, description: `Superseded ${result.doc_number || `#${result.id}`}` };
    });
    res.json({ success: true, data: doc });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /documents/:id/supersede', req); }
});

// Revision history with current/superseded flags (the superseded warning data).
router.get('/documents/:id/revisions', authenticate, authorize(), async (req, res) => {
  try {
    const doc = (await query('SELECT * FROM project_documents WHERE id = $1', [req.params.id])).rows[0];
    if (!doc) return res.status(404).json({ success: false, error: 'Document not found' });
    const currentRevisionId = (await query(
      'SELECT id FROM document_versions WHERE document_id = $1 AND is_current = true ORDER BY version_no DESC, id DESC LIMIT 1',
      [req.params.id]
    )).rows[0]?.id || null;
    const page = await queryPaginated(req, res, query, {
      sql: `SELECT dv.*, u.name as uploaded_by_name FROM document_versions dv
       LEFT JOIN users u ON dv.uploaded_by = u.id WHERE dv.document_id = $1`,
      params: [req.params.id], orderBy: [{ column: 'version_no', direction: 'DESC' }],
    });
    res.json({ success: true, data: { document: doc, revisions: page.rows, current_revision_id: currentRevisionId, approved_revision_id: doc.approved_version_id ?? (doc.status === 'approved' ? currentRevisionId : null) } });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /documents/:id/revisions', req); }
});

// ---------------------------------------------------------------------------
// Transmittals
// ---------------------------------------------------------------------------

const TRANSMITTAL_SELECT = `
  SELECT t.*, COALESCE(so.name_en, so.name_ar) as sender_organization_name,
         COALESCE(ro.name_en, ro.name_ar) as recipient_organization_name,
         su.name as sender_user_name, ru.name as recipient_user_name,
         (SELECT COUNT(*)::int FROM transmittal_items ti WHERE ti.transmittal_id = t.id) AS item_count
  FROM transmittals t
  LEFT JOIN organizations so ON t.sender_organization_id = so.id
  LEFT JOIN organizations ro ON t.recipient_organization_id = ro.id
  LEFT JOIN users su ON t.sender_user_id = su.id
  LEFT JOIN users ru ON t.recipient_user_id = ru.id`;

router.get('/transmittal-recipients', authenticate, authorize(), async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!Number.isInteger(projectId) || projectId < 1) return transmittalFailure(res, 400, 'invalid_project_id');
  if (!documentProjectAllowed(req, projectId)) return transmittalFailure(res, 403, 'project_scope_denied');
  try {
    const result = await queryPaginated(req, res, query, { sql: `SELECT DISTINCT o.id, COALESCE(o.name_en, o.name_ar) AS name, pp.participant_type
       FROM project_participants pp JOIN organizations o ON o.id = pp.organization_id
       WHERE pp.project_id = $1 AND (pp.active_to IS NULL OR pp.active_to >= CURRENT_DATE)
       ORDER BY name, o.id`, params: [projectId], orderBy: [{"column":"name","direction":"ASC"},{"column":"id","direction":"ASC"}] });
    res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('documents.transmittal.recipients failed', error);
    return transmittalFailure(res, 500, 'transmittal_recipients_failed');
  }
});

router.get('/transmittals', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, direction, status } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) {
      const parsedProjectId = Number(project_id);
      if (!Number.isInteger(parsedProjectId) || parsedProjectId < 1) return transmittalFailure(res, 400, 'invalid_project_id');
      if (!documentProjectAllowed(req, parsedProjectId)) return transmittalFailure(res, 403, 'project_scope_denied');
      conditions.push(`t.project_id = $${idx++}`); params.push(parsedProjectId);
    } else if (!req.accessScope?.companyWide) {
      conditions.push(`t.project_id = ANY($${idx++}::int[])`); params.push(req.accessScope?.projectIds || []);
    }
    if (direction) { conditions.push(`t.direction = $${idx++}`); params.push(direction); }
    if (status) { conditions.push(`t.status = $${idx++}`); params.push(status); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await queryPaginated(req, res, query, { sql: `${TRANSMITTAL_SELECT} ${where} ORDER BY t.created_at DESC`, params: params, orderBy: [{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: r.rows });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /transmittals', req); }
});

router.post('/transmittals', authenticate, authorize(), async (req, res) => {
  const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      direction: Joi.string().valid('incoming', 'outgoing').default('outgoing'),
      purpose: Joi.string().allow('', null).optional(),
      sender_organization_id: Joi.number().integer().allow(null).optional(),
      recipient_organization_id: Joi.number().integer().allow(null).optional(),
      recipient_user_id: Joi.number().integer().allow(null).optional(),
      attention: Joi.string().allow('', null).optional(),
      response_due: dateOnly().allow(null).optional(),
      items: Joi.array().items(Joi.object({
        document_id: Joi.number().integer().allow(null).optional(),
        item_description: Joi.string().allow('', null).optional(),
        ref_number: Joi.string().allow('', null).optional(),
        rev_code: Joi.string().allow('', null).optional(),
        copies_note: Joi.string().allow('', null).optional(),
      })).default([]),
    });
  const { error, value } = schema.validate(req.body);
  if (error) return transmittalFailure(res, 400, 'invalid_transmittal');
    authorizeProjectPayload(req, value);
  if (!documentProjectAllowed(req, authorizedProjectId(req, value))) return transmittalFailure(res, 403, 'project_scope_denied');
  try {
    const t = await auditedTransaction(async (q) => {
      if (value.recipient_organization_id != null) {
        const participant = await q('SELECT 1 FROM project_participants WHERE project_id = $1 AND organization_id = $2 AND (active_to IS NULL OR active_to >= CURRENT_DATE)', [authorizedProjectId(req, value), value.recipient_organization_id]);
        if (!participant.rows.length) throw Object.assign(new Error('transmittal_recipient_project_mismatch'), { status: 400, error_code: 'transmittal_recipient_project_mismatch' });
      }
      if (value.recipient_user_id != null) {
        const participantUser = await q(
          `SELECT 1 FROM project_participant_users pu JOIN project_participants pp ON pp.id = pu.project_participant_id
           WHERE pp.project_id = $1 AND pu.user_id = $2 AND (pp.active_to IS NULL OR pp.active_to >= CURRENT_DATE)`,
          [authorizedProjectId(req, value), value.recipient_user_id]);
        if (!participantUser.rows.length) throw Object.assign(new Error('transmittal_recipient_project_mismatch'), { status: 400, error_code: 'transmittal_recipient_project_mismatch' });
      }
      for (const item of value.items) {
        if (item.document_id == null) continue;
        const document = await q('SELECT 1 FROM project_documents WHERE id = $1 AND project_id = $2', [item.document_id, authorizedProjectId(req, value)]);
        if (!document.rows.length) throw Object.assign(new Error('transmittal_document_project_mismatch'), { status: 400, error_code: 'transmittal_document_project_mismatch' });
      }
      const transmittal = await doccontrolEngine.createTransmittal(q, value, req.user);
      for (const item of value.items) {
        await q(
        `INSERT INTO transmittal_items (transmittal_id, document_id, item_description, ref_number, rev_code, copies_note)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [transmittal.id, item.document_id == null ? null : doccontrolEngine.num(item.document_id),
         item.item_description || null, item.ref_number || null, item.rev_code || null, item.copies_note || null]
        );
      }
      return transmittal;
    }, (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'documents', description: `Created transmittal ${result.transmittal_number}`, entityId: result.id, entityType: 'transmittal' }));
    res.status(201).json({ success: true, data: t });
  } catch (error) {
    if (error.error_code) return transmittalFailure(res, error.status || 400, error.error_code);
    console.error('documents.transmittal.create failed', error);
    transmittalFailure(res, 500, 'transmittal_create_failed');
  }
});

router.get('/transmittals/:id', authenticate, authorize(), async (req, res) => {
  try {
    const t = (await query(`${TRANSMITTAL_SELECT} WHERE t.id = $1`, [req.params.id])).rows[0];
    if (!t) return res.status(404).json({ success: false, error: 'Transmittal not found' });
    if (!documentProjectAllowed(req, t.project_id)) return transmittalFailure(res, 404, 'transmittal_not_found');
    const items = (await query(
      `SELECT ti.*, d.title as document_title, d.doc_number FROM transmittal_items ti
       LEFT JOIN project_documents d ON ti.document_id = d.id WHERE ti.transmittal_id = $1 ORDER BY ti.id`,
      [req.params.id]
    )).rows;
    res.json({ success: true, data: { ...t, items } });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /transmittals/:id', req); }
});

router.post('/transmittals/:id/items', authenticate, authorize(), async (req, res) => {
  const schema = Joi.object({
      document_id: Joi.number().integer().allow(null).optional(),
      item_description: Joi.string().allow('', null).optional(),
      ref_number: Joi.string().allow('', null).optional(),
      rev_code: Joi.string().allow('', null).optional(),
      copies_note: Joi.string().allow('', null).optional(),
    }).min(1);
  const { error, value } = schema.validate(req.body);
  if (error) return transmittalFailure(res, 400, 'invalid_transmittal_item');
  try {
    const result = await auditedTransaction(async (q) => {
      const transmittal = (await q('SELECT * FROM transmittals WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!transmittal) throw Object.assign(new Error('transmittal_not_found'), { status: 404, error_code: 'transmittal_not_found' });
      if (!documentProjectAllowed(req, transmittal.project_id)) throw Object.assign(new Error('transmittal_not_found'), { status: 404, error_code: 'transmittal_not_found' });
      if (value.document_id != null) {
        const document = await q('SELECT 1 FROM project_documents WHERE id = $1 AND project_id = $2', [value.document_id, transmittal.project_id]);
        if (!document.rows.length) throw Object.assign(new Error('transmittal_document_project_mismatch'), { status: 400, error_code: 'transmittal_document_project_mismatch' });
      }
      return q(
        `INSERT INTO transmittal_items (transmittal_id, document_id, item_description, ref_number, rev_code, copies_note)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [req.params.id, value.document_id ?? null, value.item_description || null,
          value.ref_number || null, value.rev_code || null, value.copies_note || null]);
    }, (r) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'documents', description: `Added item to transmittal #${req.params.id}`, entityId: req.params.id, entityType: 'transmittal' }));
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) {
    if (error.error_code) return transmittalFailure(res, error.status || 400, error.error_code);
    console.error('documents.transmittal.item.create failed', error);
    transmittalFailure(res, 500, 'transmittal_item_create_failed');
  }
});

router.post('/transmittals/:id/status', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      status: Joi.string().valid('sent', 'acknowledged', 'closed').required(),
      ack_note: Joi.string().allow('', null).optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const existing = (await query('SELECT project_id FROM transmittals WHERE id = $1', [req.params.id])).rows[0];
    if (!existing || !documentProjectAllowed(req, existing.project_id)) return transmittalFailure(res, 404, 'transmittal_not_found');
    const t = await auditedTransaction((q) => doccontrolEngine.transitionTransmittal(q, req.params.id, value.status, req.user, { ackNote: value.ack_note }), (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'documents', description: `Transmittal ${result.transmittal_number} → ${value.status}`, entityId: result.id, entityType: 'transmittal' }));
    res.json({ success: true, data: t });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /transmittals/:id/status', req); }
});

router.get('/transmittals/:id/pdf', authenticate, authorize(), async (req, res) => {
  try {
    const t = (await query(`${TRANSMITTAL_SELECT} WHERE t.id = $1`, [req.params.id])).rows[0];
    if (!t) return res.status(404).json({ success: false, error: 'Transmittal not found' });
    if (!documentProjectAllowed(req, t.project_id)) return transmittalFailure(res, 404, 'transmittal_not_found');
    const items = (await query('SELECT * FROM transmittal_items WHERE transmittal_id = $1 ORDER BY id', [req.params.id])).rows;
    const name = await projectNameFor(query, t.project_id);
    const pdf = await renderDocument({
      docType: `TRANSMITTAL — ${t.direction.toUpperCase()}`,
      number: t.transmittal_number,
      date: t.created_at,
      meta: [
        ['Project', name],
        ['Direction', t.direction],
        ['Attention', t.attention || '-'],
        ['Recipient org', t.recipient_organization_name || '-'],
        ['Response due', t.response_due || '-'],
        ['Status', t.status],
      ],
      columns: ['#', 'Document', 'Ref', 'Rev', 'Description', 'Copies'],
      rows: items.map((it, i) => [
        String(i + 1),
        it.document_title || '-',
        it.ref_number || '-',
        it.rev_code || '-',
        it.item_description || '-',
        it.copies_note || '-',
      ]),
      notes: t.purpose || null,
    });
    sendPdf(res, pdf, `${t.transmittal_number}.pdf`);
  } catch (error) { routeFail(res, error, 'doccontrol.GET /transmittals/:id/pdf', req); }
});

// ---------------------------------------------------------------------------
// Correspondence
// ---------------------------------------------------------------------------

const CORR_SELECT = `
  SELECT c.*, COALESCE(so.name_en, so.name_ar) as sender_organization_name,
         COALESCE(ro.name_en, ro.name_ar) as recipient_organization_name,
         su.name as sender_user_name
  FROM correspondence c
  LEFT JOIN organizations so ON c.sender_organization_id = so.id
  LEFT JOIN organizations ro ON c.recipient_organization_id = ro.id
  LEFT JOIN users su ON c.sender_user_id = su.id`;

router.get('/correspondence', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, corr_type, direction, status } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) { conditions.push(`c.project_id = $${idx++}`); params.push(project_id); }
    if (corr_type) { conditions.push(`c.corr_type = $${idx++}`); params.push(corr_type); }
    if (direction) { conditions.push(`c.direction = $${idx++}`); params.push(direction); }
    if (status) { conditions.push(`c.status = $${idx++}`); params.push(status); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await queryPaginated(req, res, query, { sql: `${CORR_SELECT} ${where} ORDER BY c.created_at DESC`, params: params, orderBy: [{"column":"created_at","direction":"DESC"}] });
    res.json({ success: true, data: r.rows });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /correspondence', req); }
});

router.post('/correspondence', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(),
      direction: Joi.string().valid('incoming', 'outgoing').default('outgoing'),
      corr_type: Joi.string().valid('letter', 'notice', 'instruction', 'claim').default('letter'),
      subject: Joi.string().required(),
      body: Joi.string().allow('', null).optional(),
      sender_organization_id: Joi.number().integer().allow(null).optional(),
      recipient_organization_id: Joi.number().integer().allow(null).optional(),
      recipient_user_id: Joi.number().integer().allow(null).optional(),
      linked_entity_type: Joi.string().allow('', null).optional(),
      linked_entity_id: Joi.number().integer().allow(null).optional(),
      contract_ref: Joi.string().allow('', null).optional(),
      response_due: dateOnly().allow(null).optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);
    const c = await auditedTransaction((q) => doccontrolEngine.createCorrespondence(q, value, req.user), (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'documents', description: `Created ${value.corr_type} ${result.corr_number}: ${value.subject.slice(0, 60)}`, entityId: result.id, entityType: 'correspondence' }));
    res.status(201).json({ success: true, data: c });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /correspondence', req); }
});

router.get('/correspondence/:id', authenticate, authorize(), async (req, res) => {
  try {
    const c = (await query(`${CORR_SELECT} WHERE c.id = $1`, [req.params.id])).rows[0];
    if (!c) return res.status(404).json({ success: false, error: 'Correspondence not found' });
    const history = (await query(
      `SELECT h.*, u.name as changed_by_name FROM correspondence_history h
       LEFT JOIN users u ON h.changed_by = u.id WHERE h.correspondence_id = $1 ORDER BY h.id DESC`,
      [req.params.id]
    )).rows;
    res.json({ success: true, data: { ...c, history } });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /correspondence/:id', req); }
});

router.post('/correspondence/:id/status', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      status: Joi.string().valid('sent', 'responded', 'closed').required(),
      note: Joi.string().allow('', null).optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const c = await auditedTransaction((q) => doccontrolEngine.transitionCorrespondence(q, req.params.id, value.status, req.user, { note: value.note }), (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'documents', description: `${result.corr_number} → ${value.status}`, entityId: result.id, entityType: 'correspondence' }));
    res.json({ success: true, data: c });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /correspondence/:id/status', req); }
});

// Amend — revision-safe content change with an immutable history row.
router.post('/correspondence/:id/amend', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      body: Joi.string().allow('', null).optional(),
      subject: Joi.string().allow('', null).optional(),
      note: Joi.string().allow('', null).optional(),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const c = await auditedTransaction((q) => doccontrolEngine.amendCorrespondence(q, req.params.id, req.user, value), (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'documents', description: `${result.corr_number} amended to revision ${result.revision}`, entityId: result.id, entityType: 'correspondence' }));
    res.json({ success: true, data: c });
  } catch (error) { routeFail(res, error, 'doccontrol.POST /correspondence/:id/amend', req); }
});

router.get('/correspondence/:id/pdf', authenticate, authorize(), async (req, res) => {
  try {
    const c = (await query(`${CORR_SELECT} WHERE c.id = $1`, [req.params.id])).rows[0];
    if (!c) return res.status(404).json({ success: false, error: 'Correspondence not found' });
    const name = await projectNameFor(query, c.project_id);
    const pdf = await renderDocument({
      docType: `CORRESPONDENCE — ${c.corr_type.toUpperCase()}`,
      number: `${c.corr_number} (rev ${c.revision})`,
      date: c.created_at,
      meta: [
        ['Project', name],
        ['Subject', c.subject],
        ['Sender', c.sender_organization_name || c.sender_user_name || '-'],
        ['Recipient', c.recipient_organization_name || '-'],
        ['Contract ref', c.contract_ref || '-'],
        ['Response due', c.response_due || '-'],
        ['Status', c.status],
      ],
      columns: ['#', ''],
      rows: [['', c.body || '']],
      notes: c.linked_entity_type ? `Linked record: ${c.linked_entity_type} #${c.linked_entity_id}` : null,
    });
    sendPdf(res, pdf, `${c.corr_number}.pdf`);
  } catch (error) { routeFail(res, error, 'doccontrol.GET /correspondence/:id/pdf', req); }
});

// ---------------------------------------------------------------------------
// Auto-numbering settings + numbering endpoints
// ---------------------------------------------------------------------------

router.get('/numbering/:project_id', authenticate, authorize(), async (req, res) => {
  try {
    const settings = await doccontrolEngine.loadSettings(query, req.params.project_id);
    res.json({ success: true, data: settings });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /numbering/:project_id', req); }
});

router.put('/numbering/:project_id', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      doc_prefix: Joi.string().max(30).allow('', null),
      include_discipline: Joi.boolean(),
      include_type: Joi.boolean(),
      seq_pad: Joi.number().integer().min(1).max(10),
      rev_prefix: Joi.string().max(5).allow('', null),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    const sets = []; const params = []; let idx = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      sets.push(`${k} = $${idx++}`); params.push(v);
    }
    sets.push(`updated_at = NOW()`);
    params.push(req.params.project_id);
    const out = await auditedMutation(req, { action: 'update', module: 'doccontrol', entityType: 'project_numbering_settings' }, async (q) => {
      await doccontrolEngine.loadSettings(q, req.params.project_id); // ensure the row exists (in the same transaction)
      const before = (await q('SELECT * FROM project_numbering_settings WHERE project_id = $1 FOR UPDATE', [req.params.project_id])).rows[0];
      const r = await q(`UPDATE project_numbering_settings SET ${sets.join(', ')} WHERE project_id = $${idx} RETURNING *`, params);
      return { data: r.rows[0], entityId: r.rows[0].id, projectId: r.rows[0].project_id, before, after: r.rows[0], description: `Updated document numbering for project #${req.params.project_id}` };
    });
    res.json({ success: true, data: out.data });
  } catch (error) { routeFail(res, error, 'doccontrol.PUT /numbering/:project_id', req); }
});

// ---------------------------------------------------------------------------
// Cross-record search — documents (current + historical revisions),
// transmittals, correspondence, RFIs and submittals, permission-filtered.
// ---------------------------------------------------------------------------

router.get('/search', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, q: term } = req.query;
    if (!term || !term.trim()) {
      const page = paginateRows(req, res, [], { orderBy: [{ column: 'id' }] });
      return res.json({ success: true, data: page.rows });
    }
    const like = `%${term.trim()}%`;
    const isExternal = isExternalPortalRole(req.user.role);

    const results = [];
    // Documents — every revision matches, visibility resolved per revision's document.
    const docs = await query(
      `SELECT d.id, d.doc_number, d.title, d.document_type, d.doc_type, d.status, d.doc_status,
              d.is_current, d.revision_code, d.created_at, d.portal_visibility, d.confidentiality
       FROM project_documents d
       WHERE ($1::text IS NULL OR d.project_id::text = $1)
         AND (d.title ILIKE $2 OR d.description ILIKE $2 OR d.doc_number ILIKE $2 OR d.revision_code ILIKE $2)
       ORDER BY d.created_at DESC`,
      [project_id || null, like]
    );
    for (const d of docs.rows) {
      if (isExternal && !canExternalViewDocument(d, req.user.role)) continue;
      results.push({ record_type: 'document', id: d.id, number: d.doc_number, title: d.title, type: d.doc_type || d.document_type, status: d.doc_status || d.status, is_current: d.is_current, revision: d.revision_code, created_at: d.created_at, url: `/projects/documents?doc=${d.id}` });
    }
    const trans = await query(
      `SELECT t.id, t.transmittal_number, t.direction, t.status, t.created_at, t.purpose
       FROM transmittals t WHERE ($1::text IS NULL OR t.project_id::text = $1)
         AND (t.transmittal_number ILIKE $2 OR COALESCE(t.purpose,'') ILIKE $2 OR t.attention ILIKE $2)`,
      [project_id || null, like]
    );
    for (const t of trans.rows) {
      results.push({ record_type: 'transmittal', id: t.id, number: t.transmittal_number, title: t.purpose || t.direction, type: t.direction, status: t.status, created_at: t.created_at, url: `/projects/documents?transmittal=${t.id}` });
    }
    const corr = await query(
      `SELECT c.id, c.corr_number, c.corr_type, c.subject, c.status, c.created_at
       FROM correspondence c WHERE ($1::text IS NULL OR c.project_id::text = $1)
         AND (c.corr_number ILIKE $2 OR c.subject ILIKE $2 OR COALESCE(c.body,'') ILIKE $2)`,
      [project_id || null, like]
    );
    for (const c of corr.rows) {
      results.push({ record_type: 'correspondence', id: c.id, number: c.corr_number, title: c.subject, type: c.corr_type, status: c.status, created_at: c.created_at, url: `/projects/documents?corr=${c.id}` });
    }
    const rfis = await query(
      `SELECT r.id, r.rfi_number, r.subject, r.status, r.created_at
       FROM project_rfis r WHERE ($1::text IS NULL OR r.project_id::text = $1)
         AND (r.rfi_number ILIKE $2 OR r.subject ILIKE $2 OR COALESCE(r.question,'') ILIKE $2)`,
      [project_id || null, like]
    );
    for (const r of rfis.rows) {
      results.push({ record_type: 'rfi', id: r.id, number: r.rfi_number, title: r.subject, type: 'rfi', status: r.status, created_at: r.created_at, url: `/projects/documents?rfi=${r.id}` });
    }
    const subs = await query(
      `SELECT s.id, s.submittal_number, s.title, s.status, s.created_at
       FROM project_submittals s WHERE ($1::text IS NULL OR s.project_id::text = $1)
         AND (s.submittal_number ILIKE $2 OR s.title ILIKE $2)`,
      [project_id || null, like]
    );
    for (const s of subs.rows) {
      results.push({ record_type: 'submittal', id: s.id, number: s.submittal_number, title: s.title, type: 'submittal', status: s.status, created_at: s.created_at, url: `/projects/documents?submittal=${s.id}` });
    }
    const page = paginateRows(req, res, results, {
      orderBy: [{ column: 'created_at', direction: 'DESC' }, { column: 'record_type' }, { column: 'id' }],
    });
    res.json({ success: true, data: page.rows });
  } catch (error) { routeFail(res, error, 'doccontrol.GET /search', req); }
});

module.exports = router;
