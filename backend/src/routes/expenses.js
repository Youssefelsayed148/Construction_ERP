const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
const express = require('express');
const { projectPicker } = require('../services/projectPicker');
const router = express.Router();
const { assertDirectDecision } = require('../services/directDecision');
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { queryPaginated, searchPattern } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');
const { journalExpenseCreated } = require('../utils/journal');
const costAccrual = require('../services/costAccrual');
const { typedFail, routeFail } = require('../utils/typedRoute');

// An expense is posted once it has a ledger entry or a cost row (every expense since 2.7a). Its amount and
// project then cannot change and it cannot be deleted: the ledger and the project cost would describe
// something that no longer exists. (A void flow for expenses is the next step; until then: 409.)
async function isPosted(id) {
  const r = await query(
    `SELECT (EXISTS (SELECT 1 FROM journal_entries WHERE reference_type = 'expense' AND reference_id = $1)
           OR EXISTS (SELECT 1 FROM project_costs WHERE source_type = 'expense' AND source_id = $1)) AS posted`, [id]);
  return r.rows[0].posted === true;
}
const postedResponse = (res) => res.status(409).json({
  success: false, error: 'This expense is posted to the ledger and project cost: its amount and project cannot change and it cannot be deleted',
  error_code: 'expense_posted', error_params: {},
});

const EXPENSE_CATEGORIES = ['materials', 'labor', 'equipment', 'fuel', 'maintenance', 'transport', 'utilities', 'rent', 'office', 'legal', 'insurance', 'other'];

router.get('/categories', authenticate, authorize(), (req, res) => {
  res.json({ success: true, data: EXPENSE_CATEGORIES });
});

router.get('/', authenticate, authorize(), async (req, res) => {
  try {
    const { category, status, project_id } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (category && EXPENSE_CATEGORIES.includes(category)) { conditions.push(`e.category = $${idx++}`); params.push(category); }
    if (status) { conditions.push(`e.status = $${idx++}`); params.push(status); }
    if (project_id) { conditions.push(`e.project_id = $${idx++}`); params.push(parseInt(project_id)); }
    const search = searchPattern(req.query.search);
    if (search) {
      // The category names are translated in the browser, which sends the codes whose name matches.
      const categories = String(req.query.search_categories || '').split(',').filter((c) => EXPENSE_CATEGORIES.includes(c));
      const text = ['e.description', 'e.notes', 'e.paid_by', 'e.amount::text', 'p.code', 'p.name_en', 'p.name_ar'].map((c) => `${c} ILIKE $${idx}`);
      conditions.push(`(${text.join(' OR ')} OR e.category = ANY($${idx + 1}))`);
      params.push(search, categories); idx += 2;
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const dataResult = await queryPaginated(req, res, query, {
      sql: `SELECT e.*, u.name as created_by_name, p.name_ar as project_name_ar, p.name_en as project_name_en, p.code as project_code FROM expenses e LEFT JOIN users u ON e.created_by = u.id LEFT JOIN projects p ON e.project_id = p.id ${where}`,
      params, orderBy: [{ column: 'e.date', direction: 'DESC' }, { column: 'e.created_at', direction: 'DESC' }],
    });
    res.json({ success: true, data: dataResult.rows });
  } catch (error) { return typedFail(res, error, 'EXPENSES', req); }
});

router.get('/projects', authenticate, authorize(), projectPicker('expenses.GET /projects'));

router.get('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const result = await query('SELECT e.*, u.name as created_by_name FROM expenses e LEFT JOIN users u ON e.created_by = u.id WHERE e.id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Expense not found' });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'expenses.GET /:id', req); }
});

router.post('/', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      category: Joi.string().valid(...EXPENSE_CATEGORIES).required(),
      description: Joi.string().allow(''), amount: Joi.number().positive().required(),
      date: Joi.date().iso().optional(), project_id: Joi.number().integer().optional().allow(null),
      paid_by: Joi.string().allow(''), notes: Joi.string().allow(''),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);

    // The expense and its ledger entry commit together; a posting failure fails the request and creates nothing.
    const result = await transaction(async (client) => {
      const q = (text, params) => client.query(text, params);
      const inserted = await q(
        `INSERT INTO expenses (category, description, amount, date, project_id, paid_by, notes, created_by)
         VALUES ($1,$2,$3,COALESCE($4,CURRENT_DATE),$5,$6,$7,$8) RETURNING *`,
        [value.category, value.description, value.amount, value.date, authorizedProjectId(req, value) || null, value.paid_by, value.notes, req.user.id]
      );
      await journalExpenseCreated(q, inserted.rows[0], req.user.id);
      await costAccrual.accrueExpenseCost(q, inserted.rows[0]);
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'expenses', description: `Created expense: ${value.category} - ${value.amount} EGP`, entityId: inserted.rows[0].id, entityType: 'expense', amount: value.amount }, { query: q });
      return inserted;
    });

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error) { return typedFail(res, error, 'EXPENSES', req); }
});

router.put('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const existing = await query('SELECT * FROM expenses WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Expense not found' });

    const schema = Joi.object({
      category: Joi.string().valid(...EXPENSE_CATEGORIES), description: Joi.string().allow(''),
      amount: Joi.number().positive(), date: Joi.date().iso(),
      project_id: Joi.number().integer().optional().allow(null), paid_by: Joi.string().allow(''),
      notes: Joi.string().allow(''), status: Joi.string().valid('pending', 'approved', 'rejected'), comment: Joi.string().trim().max(1000).allow('', null),
    }).min(1);
    const { error, value: { comment, ...value } = {} } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });
    authorizeProjectPayload(req, value);

    const row = existing.rows[0];
    const changesMoney = (value.amount !== undefined && Number(value.amount) !== Number(row.amount))
      || (authorizedProjectId(req, value) !== undefined && (authorizedProjectId(req, value) || null) !== (row.project_id || null));
    if (changesMoney && await isPosted(row.id)) return postedResponse(res);

    const sets = []; const params = []; let idx = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) { sets.push(`${k} = $${idx++}`); params.push(v); }
    }
    params.push(req.params.id);
    const result = await transaction(async (client) => {
      const q = client.query.bind(client);
      if (value.status !== undefined && value.status !== (row.status || 'pending')) {
        await assertDirectDecision(q, { user: req.user, entityType: 'expenses', entityId: row.id, reason: comment });
      }
      const updated = await q(`UPDATE expenses SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${idx} RETURNING *`, params);
      if (updated.rows[0]) await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'expenses', description: `Updated expense #${req.params.id}${comment ? `: ${comment}` : ''}`, entityId: req.params.id, entityType: 'expense' }, { query: q });
      return updated;
    });
    res.json({ success: true, data: result.rows[0] });
  } catch (error) { routeFail(res, error, 'expenses.PUT /:id', req); }
});

router.delete('/:id', authenticate, authorize(), async (req, res) => {
  try {
    if (await isPosted(parseInt(req.params.id, 10))) return postedResponse(res);
    const result = await transaction(async (client) => {
      const q = client.query.bind(client);
      const deleted = await q('DELETE FROM expenses WHERE id = $1 RETURNING id', [req.params.id]);
      if (deleted.rows[0]) await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'delete', module: 'expenses', description: `Deleted expense #${req.params.id}`, entityId: req.params.id, entityType: 'expense' }, { query: q });
      return deleted;
    });
    if (result.rows.length === 0) return res.status(404).json({ success: false, error: 'Expense not found' });
    res.json({ success: true, message: 'Expense deleted' });
  } catch (error) { routeFail(res, error, 'expenses.DELETE /:id', req); }
});

module.exports = router;
