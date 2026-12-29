const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
const express = require('express');
const { nextNumber } = require('../services/numbering');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { queryPaginated } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');
const { auditedTransaction } = require('../utils/auditedTransaction');
const { auditedMutation } = require('../utils/auditedMutation');
const { hasSourceCost } = require('../services/costView');
const { routeFail } = require('../utils/typedRoute');
const { svcError } = require('../utils/serviceErrors');
const { makerCheckerEnforced } = require('../services/commercialErrors');
const { scopedQuery } = require('../services/projectReadScope');

// -- Employees --
// A date input left empty arrives as ''; it is stored as no date.
const blankToNull = (body, field) => { if (body && body[field] === '') body[field] = null; };

router.get('/employees', authenticate, authorize(), async (req, res) => {
  try {
    const { department, status, search, is_manager } = req.query;
    let conds = []; let p = []; let i = 1;
    if (department) { conds.push(`department = $${i++}`); p.push(department); }
    if (status) { conds.push(`status = $${i++}`); p.push(status); }
    if (is_manager === 'true') { conds.push(`is_manager = true`); }
    if (search) { conds.push(`(code ILIKE $${i} OR name ILIKE $${i} OR name_en ILIKE $${i} OR name_ar ILIKE $${i})`); p.push(`%${search}%`); i++; }
    const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const data = await queryPaginated(req, res, query, { sql: `SELECT * FROM employees ${w}`, params: p, orderBy: [{ column: 'name' }] });
    res.json({ success: true, data: data.rows });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.get('/employees/:id', authenticate, authorize(), async (req, res) => {
  try {
    const r = await query('SELECT * FROM employees WHERE id = $1', [req.params.id]);
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: 'Employee not found', error_code: 'employee_not_found', error_params: {} });
    res.json({ success: true, data: r.rows[0] });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.post('/employees', authenticate, authorize('owner', 'admin', 'hr_manager'), async (req, res) => {
  try {
    blankToNull(req.body, 'hire_date');
    const schema = Joi.object({
      code: Joi.string().optional(), name_ar: Joi.string().required(), name_en: Joi.string().allow(''),
      phone: Joi.string().allow(''), email: Joi.string().email().allow(''),
      national_id: Joi.string().allow(''), department: Joi.string().allow(''),
      designation: Joi.string().allow(''), hire_date: Joi.date().iso().allow(null),
      salary: Joi.number().min(0).empty(null).default(0), bank_name: Joi.string().allow(''),
      bank_account: Joi.string().allow(''), status: Joi.string().valid('active', 'inactive', 'on_leave', 'terminated').optional(),
      is_manager: Joi.boolean().default(false),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });

    const r = await auditedTransaction(async (q) => {
      if (!value.code) value.code = await nextNumber(q, { table: 'employees', column: 'code', prefix: 'EMP', pad: 4 });
      const inserted = await q(
      `INSERT INTO employees (code, name, name_ar, name_en, phone, email, national_id, department, designation, hire_date, salary, bank_name, bank_account, is_manager, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [value.code, value.name_ar, value.name_ar, value.name_en || value.name_ar, value.phone, value.email, value.national_id, value.department, value.designation, value.hire_date, value.salary, value.bank_name, value.bank_account, value.is_manager, value.status || 'active']
      );
      return inserted;
    }, (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'hr', description: `Created employee ${value.code}`, entityId: result.rows[0].id, entityType: 'employee' }));
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.put('/employees/:id', authenticate, authorize('owner', 'admin', 'hr_manager'), async (req, res) => {
  try {
    blankToNull(req.body, 'hire_date');
    const existing = await query('SELECT * FROM employees WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Employee not found', error_code: 'employee_not_found', error_params: {} });

    const schema = Joi.object({
      name_ar: Joi.string(), name_en: Joi.string().allow(''), phone: Joi.string().allow(''),
      email: Joi.string().email().allow(''), department: Joi.string().allow(''),
      designation: Joi.string().allow(''), salary: Joi.number().min(0).allow(null),
      bank_name: Joi.string().allow(''), bank_account: Joi.string().allow(''),
      status: Joi.string().valid('active', 'inactive', 'on_leave', 'terminated'),
      hire_date: Joi.date().iso().allow(null),
      is_manager: Joi.boolean(),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });

    if (value.name_ar) value.name = value.name_ar;
    if (value.salary === null) value.salary = 0; // a cleared amount is stored as on create

    const sets = []; const p = []; let i = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) { sets.push(`${k} = $${i++}`); p.push(v); }
    }
    p.push(req.params.id);
    const r = await auditedTransaction((q) => q(`UPDATE employees SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${i} RETURNING *`, p), (result) => result.rows[0] && ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'hr', description: `Updated employee ${existing.rows[0].code}`, entityId: req.params.id, entityType: 'employee' }));
    res.json({ success: true, data: r.rows[0] });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.delete('/employees/:id', authenticate, authorize('owner', 'admin'), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'delete', module: 'hr', entityType: 'employee' }, async (q) => {
      const r = await q('DELETE FROM employees WHERE id = $1 RETURNING *', [req.params.id]);
      if (r.rows.length === 0) return { skipAudit: true };
      return { data: r.rows[0], entityId: r.rows[0].id, projectId: r.rows[0].project_id, before: r.rows[0], description: `Deleted employee ${r.rows[0].code}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Employee not found', error_code: 'employee_not_found', error_params: {} });
    res.json({ success: true, message: 'Deleted' });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

// -- Attendance --
router.get('/attendance', authenticate, authorize(), async (req, res) => {
  try {
    const { employee_id, date, from_date, to_date } = req.query;
    let conds = []; let p = []; let i = 1;
    if (employee_id) { conds.push(`employee_id = $${i++}`); p.push(parseInt(employee_id)); }
    if (date) { conds.push(`date = $${i++}`); p.push(date); }
    if (from_date && to_date) { conds.push(`date BETWEEN $${i++} AND $${i++}`); p.push(from_date, to_date); }
    const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const data = await queryPaginated(req, res, query, { sql: `SELECT a.*, e.name FROM attendance a LEFT JOIN employees e ON a.employee_id = e.id ${w}`, params: p, orderBy: [{ column: 'a.date', direction: 'DESC' }] });
    res.json({ success: true, data: data.rows });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.post('/attendance', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      employee_id: Joi.number().integer().required(), date: Joi.date().iso().required(),
      status: Joi.string().valid('present', 'absent', 'late', 'on_leave').default('present'),
      check_in: Joi.string().allow(''), check_out: Joi.string().allow(''), notes: Joi.string().allow(''),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });

    const out = await auditedMutation(req, { action: 'create', module: 'hr', entityType: 'attendance' }, async (q) => {
      const existing = await q('SELECT id FROM attendance WHERE employee_id = $1 AND date = $2', [value.employee_id, value.date]);
      if (existing.rows.length > 0) return { skipAudit: true, duplicate: true };
      const r = await q(
        `INSERT INTO attendance (employee_id, date, status, check_in, check_out, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [value.employee_id, value.date, value.status, value.check_in || null, value.check_out || null, value.notes]
      );
      return { data: r.rows[0], entityId: r.rows[0].id, after: r.rows[0], description: `Recorded attendance for employee ${value.employee_id} on ${value.date}: ${value.status}` };
    });
    if (out.duplicate) return res.status(400).json({ success: false, error: 'Attendance already recorded for this date', error_code: 'attendance_duplicate', error_params: {} });
    res.status(201).json({ success: true, data: out.data });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

// -- Leave Requests --
const LEAVE_TYPES = ['annual', 'casual', 'sick', 'maternity', 'unpaid', 'other'];
const LEAVE_STATUSES = ['pending', 'approved', 'rejected'];
const day = (value) => new Date(value).toISOString().slice(0, 10);
// The reason can be a medical one: it stays in the HR record and is not copied to the audit trail.
const leaveSnapshot = ({ reason, ...row }) => ({ ...row, has_reason: Boolean(reason) });

// The employee, or null when there is none or the user's projects do not include them (the rule of the list below).
async function employeeInScope(req, q, id) {
  const visible = await scopedQuery(req, q);
  return (await visible('SELECT id, email FROM employees WHERE id = $1', [id])).rows[0] || null;
}

router.get('/leaves', authenticate, authorize(), async (req, res) => {
  try {
    const { error, value } = Joi.object({
      employee_id: Joi.number().integer().empty(''), status: Joi.string().valid(...LEAVE_STATUSES).empty(''),
    }).unknown().validate(req.query);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });
    let conds = []; let p = []; let i = 1;
    if (value.employee_id) { conds.push(`lr.employee_id = $${i++}`); p.push(value.employee_id); }
    if (value.status) { conds.push(`lr.status = $${i++}`); p.push(value.status); }
    const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const data = await queryPaginated(req, res, query, { sql: `SELECT lr.*, e.name, e.name_ar, e.name_en, e.code AS employee_code, u.name AS reviewed_by_name FROM leave_requests lr LEFT JOIN employees e ON lr.employee_id = e.id LEFT JOIN users u ON u.id = lr.reviewed_by ${w}`, params: p, orderBy: [{ column: 'lr.created_at', direction: 'DESC' }] });
    res.json({ success: true, data: data.rows });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.post('/leaves', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      employee_id: Joi.number().integer().required(), leave_type: Joi.string().valid(...LEAVE_TYPES).optional(),
      start_date: Joi.date().iso().required(), end_date: Joi.date().iso().required(),
      reason: Joi.string().max(1000).allow('', null),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });
    if (value.end_date < value.start_date) throw svcError(400, 'leave_dates_inverted', 'The last day of leave is before the first day');

    const out = await auditedMutation(req, { action: 'create', module: 'hr', entityType: 'leave_request' }, async (q) => {
      if (!(await employeeInScope(req, q, value.employee_id))) throw svcError(404, 'employee_not_found', 'Employee not found');
      const r = await q(
        `INSERT INTO leave_requests (employee_id, leave_type, start_date, end_date, reason) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [value.employee_id, value.leave_type, day(value.start_date), day(value.end_date), value.reason || null]
      );
      return { data: r.rows[0], entityId: r.rows[0].id, after: leaveSnapshot(r.rows[0]), description: `Leave requested for employee ${value.employee_id}: ${day(value.start_date)} to ${day(value.end_date)}` };
    });
    res.status(201).json({ success: true, data: out.data });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.put('/leaves/:id', authenticate, authorize('owner', 'admin', 'hr_manager', 'owner_ceo', 'coo'), async (req, res) => {
  try {
    const { status } = req.body;
    if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ success: false, error: 'Invalid status', error_code: 'invalid_status', error_params: {} });

    const out = await auditedMutation(req, { action: status === 'approved' ? 'approve' : 'reject', module: 'hr', entityType: 'leave_request' }, async (q) => {
      const leave = (await q('SELECT * FROM leave_requests WHERE id = $1 FOR UPDATE', [Number(req.params.id) || null])).rows[0];
      const employee = leave && await employeeInScope(req, q, leave.employee_id);
      if (!employee) throw svcError(404, 'leave_request_not_found', 'Leave request not found');
      if ((leave.status || 'pending') !== 'pending') throw svcError(409, 'leave_already_decided', `Leave request #${leave.id} is already ${leave.status}`);
      // Users and employees are linked by their email address only.
      const own = employee.email && req.user.email && employee.email.trim().toLowerCase() === req.user.email.trim().toLowerCase();
      if (own && await makerCheckerEnforced(q)) throw svcError(403, 'leave_own_request', 'You cannot decide your own leave request');
      const updated = (await q(
        `UPDATE leave_requests SET status = $1, reviewed_by = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
        [status, req.user.id, leave.id]
      )).rows[0];
      return { data: updated, entityId: leave.id, before: leaveSnapshot(leave), after: leaveSnapshot(updated), oldStatus: 'pending', newStatus: status, description: `${status === 'approved' ? 'Approved' : 'Rejected'} leave request #${leave.id}` };
    });
    res.json({ success: true, data: out.data });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

// -- Daily Laborers --
const SKILLS = ['mason', 'carpenter', 'electrician', 'steel_fixer', 'plumber', 'painter', 'tiler', 'general'];

router.get('/laborers', authenticate, authorize(), async (req, res) => {
  try {
    const { skill_category, is_active, search } = req.query;
    let conds = []; let p = []; let i = 1;
    if (skill_category && SKILLS.includes(skill_category)) { conds.push(`skill_category = $${i++}`); p.push(skill_category); }
    if (is_active !== undefined) { conds.push(`is_active = $${i++}`); p.push(is_active === 'true'); }
    if (search) { conds.push(`(code ILIKE $${i} OR full_name ILIKE $${i})`); p.push(`%${search}%`); i++; }
    const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const data = await queryPaginated(req, res, query, { sql: `SELECT * FROM daily_laborers ${w}`, params: p, orderBy: [{ column: 'full_name' }] });
    res.json({ success: true, data: data.rows });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.get('/laborers/skills', authenticate, authorize(), (req, res) => res.json({ success: true, data: SKILLS }));

router.get('/laborers/:id', authenticate, authorize(), async (req, res) => {
  try {
    const r = await query('SELECT * FROM daily_laborers WHERE id = $1', [req.params.id]);
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: 'Laborer not found', error_code: 'laborer_not_found', error_params: {} });
    res.json({ success: true, data: r.rows[0] });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.post('/laborers', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      code: Joi.string().optional(), full_name: Joi.string().required(),
      full_name_en: Joi.string().allow(''), national_id: Joi.string().allow(''),
      phone: Joi.string().allow(''), skill_category: Joi.string().valid(...SKILLS).default('general'),
      daily_rate: Joi.number().min(0).empty(null).default(0), bank_account: Joi.string().allow(''),
      is_active: Joi.boolean().optional(),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });

    const r = await auditedTransaction(async (q) => {
      if (!value.code) value.code = await nextNumber(q, { table: 'daily_laborers', column: 'code', prefix: 'DL', pad: 4 });
      return q(
      `INSERT INTO daily_laborers (code, full_name, full_name_en, national_id, phone, skill_category, daily_rate, bank_account, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [value.code, value.full_name, value.full_name_en, value.national_id, value.phone, value.skill_category, value.daily_rate, value.bank_account, value.is_active !== undefined ? value.is_active : true]
      );
    }, (result) => ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'hr', description: `Created daily laborer ${value.code}`, entityId: result.rows[0].id, entityType: 'daily_laborer' }));
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.put('/laborers/:id', authenticate, authorize(), async (req, res) => {
  try {
    const existing = await query('SELECT * FROM daily_laborers WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ success: false, error: 'Laborer not found', error_code: 'laborer_not_found', error_params: {} });

    const schema = Joi.object({
      full_name: Joi.string(), full_name_en: Joi.string().allow(''), national_id: Joi.string().allow(''),
      phone: Joi.string().allow(''), skill_category: Joi.string().valid(...SKILLS),
      daily_rate: Joi.number().min(0).allow(null), bank_account: Joi.string().allow(''),
      is_active: Joi.boolean(),
    }).min(1);
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });

    if (value.daily_rate === null) value.daily_rate = 0;

    const sets = []; const p = []; let i = 1;
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) { sets.push(`${k} = $${i++}`); p.push(v); }
    }
    p.push(req.params.id);
    const r = await auditedTransaction((q) => q(`UPDATE daily_laborers SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${i} RETURNING *`, p), (result) => result.rows[0] && ({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'update', module: 'hr', description: `Updated daily laborer ${existing.rows[0].code}`, entityId: req.params.id, entityType: 'daily_laborer' }));
    res.json({ success: true, data: r.rows[0] });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.delete('/laborers/:id', authenticate, authorize(), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'delete', module: 'hr', entityType: 'daily_laborer' }, async (q) => {
      const r = await q('DELETE FROM daily_laborers WHERE id = $1 RETURNING *', [req.params.id]);
      if (r.rows.length === 0) return { skipAudit: true };
      return { data: r.rows[0], entityId: r.rows[0].id, projectId: r.rows[0].project_id, before: r.rows[0], description: `Deleted laborer ${r.rows[0].code}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Laborer not found', error_code: 'laborer_not_found', error_params: {} });
    res.json({ success: true, message: 'Deleted' });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

// -- Labor Payments --
router.get('/labor-payments', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, laborer_id } = req.query;
    let conds = []; let p = []; let i = 1;
    if (project_id) { conds.push(`lp.project_id = $${i++}`); p.push(parseInt(project_id)); }
    if (laborer_id) { conds.push(`lp.laborer_id = $${i++}`); p.push(parseInt(laborer_id)); }
    const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const data = await queryPaginated(req, res, query, { sql: `SELECT lp.*, dl.full_name, dl.code as laborer_code FROM labor_payments lp LEFT JOIN daily_laborers dl ON lp.laborer_id = dl.id ${w}`, params: p, orderBy: [{ column: 'lp.payment_date', direction: 'DESC' }] });
    res.json({ success: true, data: data.rows });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.post('/labor-payments', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      project_id: Joi.number().integer().required(), laborer_id: Joi.number().integer().required(),
      work_order_id: Joi.number().integer().optional().allow(null),
      payment_date: Joi.date().iso().required(), days_worked: Joi.number().min(0).default(1),
      daily_rate: Joi.number().min(0).default(0), paid_by: Joi.string().allow(''), notes: Joi.string().allow(''),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });
    authorizeProjectPayload(req, value);

    const total_amount = value.days_worked * value.daily_rate;

    // The payment and the event that books its project cost commit together: a failed enqueue creates no payment
    // (it used to be swallowed, silently losing the cost).
    const { fireEvent } = require('../utils/activity');
    const r = await transaction(async (client) => {
      const q = client.query.bind(client);
      const inserted = await q(
        `INSERT INTO labor_payments (project_id, laborer_id, work_order_id, payment_date, days_worked, daily_rate, total_amount, paid_by, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [authorizedProjectId(req, value), value.laborer_id, value.work_order_id || null, value.payment_date, value.days_worked, value.daily_rate, total_amount, value.paid_by, value.notes]
      );
      await fireEvent({
        eventType: 'labor_payment.created',
        entityType: 'labor_payment',
        entityId: inserted.rows[0].id,
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        payload: { project_id: authorizedProjectId(req, value), amount: total_amount, laborer_id: value.laborer_id }
      }, { query: q });
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'hr', description: `Labor payment: ${total_amount} EGP`, entityId: inserted.rows[0].id, entityType: 'labor_payment', amount: total_amount }, { query: q });
      return inserted;
    });
    res.status(201).json({ success: true, data: r.rows[0] });
  } catch (e) { return routeFail(res, e, 'HR', req); }
});

router.delete('/labor-payments/:id', authenticate, authorize(), async (req, res) => {
  try {
    const out = await auditedMutation(req, { action: 'delete', module: 'hr', entityType: 'labor_payment' }, async (q) => {
      const before = (await q('SELECT * FROM labor_payments WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!before) return { skipAudit: true };
      // A queued event can still accrue its payload after deletion. Treat every
      // durable posting event (including retry/dead states) as posted as well.
      const posted = await hasSourceCost(q, 'labor_payment', before.id) || (await q(`SELECT
        EXISTS (SELECT 1 FROM event_outbox WHERE event_type = 'labor_payment.created' AND entity_id = $1)
        AS posted`, [before.id])).rows[0].posted;
      if (posted) throw Object.assign(new Error('Costed or posted labor payments cannot be deleted'), {
        status: 409, error_code: 'labor_payment_posted', error_key: 'errors.labor_payment_posted', error_params: {},
      });
      const r = await q('DELETE FROM labor_payments WHERE id = $1 RETURNING *', [req.params.id]);
      if (r.rows.length === 0) return { skipAudit: true };
      return { data: r.rows[0], entityId: r.rows[0].id, projectId: r.rows[0].project_id, before: r.rows[0], amount: Number(r.rows[0].total_amount), description: `Deleted labor payment ${r.rows[0].id}` };
    });
    if (!out.data) return res.status(404).json({ success: false, error: 'Payment not found', error_code: 'labor_payment_not_found', error_params: {} });
    res.json({ success: true, message: 'Deleted' });
  } catch (e) {
    // Payroll typed errors carry an i18n error_key alongside the code (C2 contract).
    if (e && e.error_code && e.status) return res.status(e.status).json({ success: false, error: e.message, error_code: e.error_code, error_key: e.error_key, error_params: e.error_params || {} });
    return routeFail(res, e, 'HR', req);
  }
});

module.exports = router;
