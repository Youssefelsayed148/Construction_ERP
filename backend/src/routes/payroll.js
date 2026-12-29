const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { queryPaginated, searchPattern } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { isReferenceViolation, recordInUse } = require('../utils/references');
const { logActivity } = require('../utils/activity');
const { auditedMutation } = require('../utils/auditedMutation');
const { journalPayrollPosted } = require('../utils/journal');
const costAccrual = require('../services/costAccrual');
const { routeFail } = require('../utils/typedRoute');
const { svcError } = require('../utils/serviceErrors');
const { assertNotMaker } = require('../services/commercialErrors');
const { assertDirectDecision } = require('../services/directDecision');
const { recalculatePeriod } = require('../services/payrollPeriods');
const { rolesOnProject } = require('../services/approvalActors');
const { isTopRole } = require('../services/roles');

// HR prepares, finance pays and posts; the approval in between runs through /api/approvals.
const PAYING_ROLES = ['finance_manager', 'accountant'];

// draft -> approved -> paid, then posted to finance (posted_to_finance). A rejected period goes back to draft.
const NEXT_STATUS = { draft: ['approved', 'rejected'], rejected: ['draft'], approved: ['paid'], paid: [] };

// Periods are looked for by the month as the screen writes it, in either language.
const MONTHS = [
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
].map((names) => `(ARRAY[${names.map((name) => `'${name}'`).join(',')}])[month] || ' ' || year`);

router.get('/', authenticate, authorize(), async (req, res) => {
  try {
    const { month, year, status } = req.query;
    let conds = []; let p = []; let i = 1;
    if (month) { conds.push(`month = $${i++}`); p.push(parseInt(month)); }
    if (year) { conds.push(`year = $${i++}`); p.push(parseInt(year)); }
    if (status) { conds.push(`status = $${i++}`); p.push(status); }
    const search = searchPattern(req.query.search);
    if (search) { conds.push(`(${['period_name', "month || '/' || year", ...MONTHS].map((c) => `${c} ILIKE $${i}`).join(' OR ')})`); p.push(search); i++; }
    const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const data = await queryPaginated(req, res, query, { sql: `SELECT * FROM payroll_periods ${w}`, params: p, orderBy: [{ column: 'year', direction: 'DESC' }, { column: 'month', direction: 'DESC' }] });
    res.json({ success: true, data: data.rows });
  } catch (e) { routeFail(res, e, 'payroll.GET /', req); }
});

router.get('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const period = await query('SELECT * FROM payroll_periods WHERE id = $1', [req.params.id]);
    if (period.rows.length === 0) return res.status(404).json({ success: false, error: 'Not found' });

    const details = await query(
      `SELECT pd.*, e.name, e.code as emp_code FROM payroll_details pd LEFT JOIN employees e ON pd.employee_id = e.id WHERE pd.payroll_id = $1`,
      [req.params.id]
    );

    res.json({ success: true, data: { ...period.rows[0], details: details.rows } });
  } catch (e) { routeFail(res, e, 'payroll.GET /:id', req); }
});

router.post('/', authenticate, authorize('owner', 'admin', 'finance_manager', 'hr_manager'), async (req, res) => {
  try {
    const schema = Joi.object({
      period_name: Joi.string().optional(), month: Joi.number().integer().min(1).max(12).required(),
      year: Joi.number().integer().required(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const existing = await query('SELECT id FROM payroll_periods WHERE month = $1 AND year = $2', [value.month, value.year]);
    if (existing.rows.length > 0) return res.status(400).json({ success: false, error: 'Payroll period already exists for this month/year' });

    const employees = await query("SELECT * FROM employees WHERE status = 'active'");
    const pname = value.period_name || `Payroll ${value.month}/${value.year}`;

    const result = await transaction(async (client) => {
      const period = await client.query(
        `INSERT INTO payroll_periods (period_name, month, year, total_employees, total_basic_salary, total_net_salary, created_by)
         VALUES ($1,$2,$3,$4,0,0,$5) RETURNING *`,
        [pname, value.month, value.year, employees.rows.length, req.user.id]
      );
      const pid = period.rows[0].id;
      for (const emp of employees.rows) {
        await client.query(
          `INSERT INTO payroll_details (payroll_id, employee_id, basic_salary, allowances, deductions) VALUES ($1,$2,$3,0,0)`,
          [pid, emp.id, emp.salary || 0]
        );
      }
      await recalculatePeriod(client.query.bind(client), pid);
      const updated = await client.query('SELECT * FROM payroll_periods WHERE id = $1', [pid]);
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'payroll', description: `Created payroll for ${value.month}/${value.year}`, entityId: pid, entityType: 'payroll_period' }, { query: client.query.bind(client) });
      return updated.rows[0];
    });
    res.status(201).json({ success: true, data: result });
  } catch (e) { routeFail(res, e, 'payroll.POST /', req); }
});

router.put('/:id', authenticate, authorize(), async (req, res) => {
  try {
    const existing = await query('SELECT * FROM payroll_periods WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Not found' });

    const schema = Joi.object({ status: Joi.string().valid('draft', 'approved', 'rejected', 'paid'), posted_to_finance: Joi.boolean(), comment: Joi.string().trim().max(1000).allow('', null) }).or('status', 'posted_to_finance');
    const { error, value: { comment, ...value } = {} } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message });

    const sets = []; const p = []; let i = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) { sets.push(`${k} = $${i++}`); p.push(v); }
    }
    p.push(req.params.id);
    // The update and, the first time it is posted to finance, its ledger entry commit together.
    const r = await auditedMutation(req, { action: 'update', module: 'payroll', entityType: 'payroll_period' }, async (q) => {
      const locked = await q('SELECT * FROM payroll_periods WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (!locked.rows[0]) return { skipAudit: true };
      const alreadyPosted = locked.rows[0].posted_to_finance === true;
      const from = locked.rows[0].status || 'draft';
      const to = value.status === undefined ? from : value.status;
      if (to !== from && !(NEXT_STATUS[from] || []).includes(to)) {
        throw svcError(409, 'payroll_transition_invalid', `A ${from} payroll period cannot become ${to}`, { from, to });
      }
      if (alreadyPosted && value.posted_to_finance === false) {
        throw svcError(409, 'payroll_already_posted', 'A posted payroll period cannot be unposted', {});
      }
      if (value.posted_to_finance && !alreadyPosted && to !== 'paid') {
        throw svcError(409, 'payroll_not_paid', 'Only a paid payroll period can be posted to finance', { status: to });
      }
      if (to !== from && ['approved', 'rejected'].includes(to)) {
        await assertDirectDecision(q, { user: req.user, entityType: 'payroll', entityId: locked.rows[0].id, reason: comment });
      }
      if ((to === 'paid' && from !== 'paid') || (value.posted_to_finance && !alreadyPosted)) {
        const held = await rolesOnProject({ query: q }, { userId: req.user.id, role: req.user.role }, null);
        if (!isTopRole(req.user.role) && !held.some((role) => PAYING_ROLES.includes(role))) {
          throw svcError(403, 'payroll_finance_only', 'Only finance marks a payroll period as paid or posts it', {});
        }
      }
      if (to === 'approved' && from !== 'approved') {
        await assertNotMaker(q, locked.rows[0].created_by, req.user.id, 'payroll period');
        // The approved figure is the one that is paid and posted; one posted before this rule existed keeps its amount.
        if (!alreadyPosted) await recalculatePeriod(q, locked.rows[0].id);
      }
      const updated = await q(`UPDATE payroll_periods SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${i} RETURNING *`, p);
      if (value.posted_to_finance && !alreadyPosted) {
        await journalPayrollPosted(q, updated.rows[0], req.user.id);
        await costAccrual.allocatePayrollCost(q, updated.rows[0]);
      }
      // Every change is audited (status moves included), not only the finance posting.
      const posted = value.posted_to_finance && !alreadyPosted;
      return {
        data: updated.rows[0], entityId: locked.rows[0].id, action: posted ? 'post_to_finance' : 'update',
        before: locked.rows[0], after: updated.rows[0], oldStatus: locked.rows[0].status, newStatus: updated.rows[0].status,
        amount: posted ? Number(updated.rows[0].total_net_salary) : undefined,
        description: posted ? 'Posted payroll to finance' : `Updated payroll period ${locked.rows[0].period_name}${comment ? `: ${comment}` : ''}`,
      };
    });

    if (!r.data) return res.status(404).json({ success: false, error: 'Not found' });
    res.json({ success: true, data: r.data });
  } catch (e) { routeFail(res, e, 'payroll.PUT /:id', req); }
});

router.delete('/:id', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const r = await auditedMutation(req, { action: 'delete', module: 'payroll', entityType: 'payroll_period' }, async (q) => {
      const locked = (await q('SELECT status, posted_to_finance FROM payroll_periods WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (locked && (locked.posted_to_finance || ['approved', 'paid'].includes(locked.status))) {
        throw svcError(409, 'payroll_period_locked', `A ${locked.status} payroll period cannot be deleted`, { status: locked.status });
      }
      const review = await q("SELECT id FROM workflow_instances WHERE entity_type = 'payroll' AND entity_id = $1 AND status = 'active' LIMIT 1", [req.params.id]);
      if (review.rows[0]) throw svcError(409, 'approval_in_progress', 'This payroll period is under review', {});
      const deleted = await q('DELETE FROM payroll_periods WHERE id = $1 RETURNING *', [req.params.id]);
      if (deleted.rows.length === 0) return { skipAudit: true };
      return { data: deleted.rows[0], entityId: deleted.rows[0].id, before: deleted.rows[0], description: `Deleted payroll period ${deleted.rows[0].period_name}` };
    });
    if (!r.data) return res.status(404).json({ success: false, error: 'Not found' });
    res.json({ success: true, message: 'Deleted' });
  } catch (e) {
    if (isReferenceViolation(e)) return recordInUse(res, 'Payroll period');   // it has payroll details
    routeFail(res, e, 'payroll.DELETE /:id', req);
  }
});

module.exports = router;
