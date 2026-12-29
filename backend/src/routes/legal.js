const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query } = require('../config/database');
const { queryPaginated, searchPattern } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { auditedTransaction } = require('../utils/auditedTransaction');
const { routeFail } = require('../utils/typedRoute');

router.get('/', authenticate, authorize(), async (req, res) => {
  try {
    const { status, document_type, project_id } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (status) { conditions.push(`status = $${idx++}`); params.push(status); }
    if (document_type) { conditions.push(`document_type = $${idx++}`); params.push(document_type); }
    if (project_id) { conditions.push(`project_id = $${idx++}`); params.push(parseInt(project_id, 10)); }
    const search = searchPattern(req.query.search);
    if (search) {
      // The type names are translated in the browser, which sends the codes whose name matches.
      conditions.push(`(${['title', 'description', 'submitted_by'].map((c) => `${c} ILIKE $${idx}`).join(' OR ')} OR document_type = ANY($${idx + 1}))`);
      params.push(search, String(req.query.search_types || '').split(',').filter(Boolean)); idx += 2;
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const dataResult = await queryPaginated(req, res, query, { sql: `SELECT * FROM legal_documents ${where}`, params, orderBy: [{ column: 'created_at', direction: 'DESC' }] });
    res.json({ success: true, data: dataResult.rows });
  } catch (error) { routeFail(res, error, 'legal.GET /', req); }
});

router.get('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const result = await query('SELECT * FROM legal_documents WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Document not found' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'legal.GET /:id', req); }
});

router.post('/', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      title: Joi.string().required(), document_type: Joi.string().optional(),
      project_id: Joi.number().integer().required(),
      description: Joi.string().allow(''), file_path: Joi.string().allow(''),
      submitted_by: Joi.string().allow(''),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);

    const result = await auditedTransaction((q) => q(
      `INSERT INTO legal_documents (title, document_type, description, file_path, submitted_by, project_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [value.title, value.document_type, value.description, value.file_path, value.submitted_by, authorizedProjectId(req, value)]
    ), (r) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'legal', description: `Created legal document "${value.title}"`, entityId: r.rows[0].id, entityType: 'legal_document' }));
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'legal.POST /', req); }
});

router.put('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const existing = await query('SELECT * FROM legal_documents WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Document not found' });

    const schema = Joi.object({
      title: Joi.string(), document_type: Joi.string(), description: Joi.string().allow(''),
      file_path: Joi.string().allow(''), submitted_by: Joi.string().allow(''),
      status: Joi.string().valid('pending', 'verified', 'rejected'),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const sets = []; const params = []; let idx = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) { sets.push(`${k} = $${idx++}`); params.push(v); }
    }
    if (value.status === 'verified') { sets.push(`verified_by = $${idx++}`); params.push(req.user.id); }
    params.push(req.params.id);
    const result = await auditedTransaction((q) => q(`UPDATE legal_documents SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${idx} RETURNING *`, params), (r) => r.rows[0] && ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'legal', description: `Updated legal document "${r.rows[0].title}"`, entityId: req.params.id, entityType: 'legal_document' }));
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Document not found' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'legal.PUT /:id', req); }
});

router.delete('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const result = await auditedTransaction((q) => q('DELETE FROM legal_documents WHERE id = $1 RETURNING title', [req.params.id]), (r) => r.rows[0] && ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'delete', module: 'legal', description: `Deleted legal document "${r.rows[0].title}"`, entityId: req.params.id, entityType: 'legal_document' }));
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Document not found' });
    res.json({ success: true, message: 'Document deleted' });
  } catch (error) { routeFail(res, error, 'legal.DELETE /:id', req); }
});

module.exports = router;
