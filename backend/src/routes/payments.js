const { authorizedProjectId, authorizeProjectPayload } = require('../services/authorizedProject');
const express = require('express');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { queryPaginated } = require('../utils/pagination');
const { authenticate, authorize } = require('../middleware/auth');
const { logActivity, fireEvent } = require('../utils/activity');
const finance = require('../services/financeEngine');
const { reasonFrom } = require('../utils/reason');
const glPosting = require('../services/glPosting');
const { routeFail } = require('../utils/typedRoute');
const { svcError } = require('../utils/serviceErrors');

const PAYMENT_METHODS = ['cash', 'bank_transfer', 'check', 'other'];

// B1 (C-FIN-AR-001): one shared lifecycle derivation (financeEngine.computeLifecycleStatus).
// The local copy that ignored net_amount/credited_amount is gone.
async function recalcInvoiceStatus(q, invoiceId) {
  const inv = await q('SELECT * FROM invoices WHERE id = $1', [invoiceId]);
  if (inv.rows.length === 0) return;
  const invoice = inv.rows[0];
  const paid = await q("SELECT COALESCE(SUM(amount), 0) as total FROM payment_allocations WHERE invoice_id = $1 AND target_type = 'client_invoice' AND voided_at IS NULL", [invoiceId]);
  const totalPaid = parseFloat(paid.rows[0].total) || 0;
  // 'paid' only holds while the money does: once a payment is voided the status is worked out again from what is left.
  const newStatus = finance.computeLifecycleStatus(invoice.status === 'paid' ? { ...invoice, status: 'issued' } : invoice, totalPaid);
  if (newStatus !== invoice.status) {
    await q('UPDATE invoices SET status = $1, updated_at = NOW() WHERE id = $2', [newStatus, invoiceId]);
  }
}

router.get('/', authenticate, authorize(), async (req, res) => {
  try {
    const { project_id, client_id, invoice_id } = req.query;
    let conditions = []; let params = []; let idx = 1;
    if (project_id) { conditions.push(`p.project_id = $${idx++}`); params.push(parseInt(project_id)); }
    if (client_id) { conditions.push(`p.client_id = $${idx++}`); params.push(parseInt(client_id)); }
    if (invoice_id) { conditions.push(`p.invoice_id = $${idx++}`); params.push(parseInt(invoice_id)); }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const dataResult = await queryPaginated(req, res, query, {
      sql: `SELECT p.*, c.name_ar as client_name_ar, c.name_en as client_name_en, c.code as client_code,
              pr.name_ar as project_name_ar, pr.name_en as project_name_en, pr.code as project_code,
              COALESCE(i.invoice_number, '') as invoice_number
       FROM payments p
       LEFT JOIN clients c ON p.client_id = c.id
       LEFT JOIN projects pr ON p.project_id = pr.id
       LEFT JOIN invoices i ON p.invoice_id = i.id
       ${where}`,
      params,
      orderBy: [{ column: 'p.payment_date', direction: 'DESC' }, { column: 'p.created_at', direction: 'DESC' }],
    });
    res.json({ success: true, data: dataResult.rows });
  } catch (error) { return routeFail(res, error, 'PAYMENTS', req); }
});

// Client (AR) and supplier (AP) payments. An AP payment names a supplier instead of a client; it posts
// Dr payable | Cr cash (services/glPosting.js POSTING_RULES.supplier_payment, Phase 3.1).
router.post('/', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      invoice_id: Joi.number().integer().optional().allow(null),
      project_id: Joi.number().integer().required(),
      client_id: Joi.number().integer().optional().allow(null),
      direction: Joi.string().valid('ar', 'ap').default('ar'),
      supplier_id: Joi.number().integer().optional().allow(null),
      amount: Joi.number().positive().required(),
      payment_date: Joi.date().iso().required(),
      payment_method: Joi.string().valid(...PAYMENT_METHODS).default('bank_transfer'),
      reference_number: Joi.string().allow(''),
      notes: Joi.string().allow(''),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error', error_params: { field: error.details[0].path.join('.') } });
    authorizeProjectPayload(req, value);
    if (value.direction === 'ap' && !value.supplier_id) {
      return res.status(400).json({ success: false, error: 'A supplier payment needs supplier_id', error_code: 'supplier_required', error_params: {} });
    }
    if (value.direction === 'ar' && !value.client_id) {
      return res.status(400).json({ success: false, error: 'A client payment needs client_id', error_code: 'client_required', error_params: {} });
    }
    if (value.direction === 'ap' && value.invoice_id) {
      return res.status(400).json({ success: false, error: 'A supplier payment does not take a client invoice', error_code: 'supplier_payment_no_client_invoice', error_params: {} });
    }

    const payment = await transaction(async (client) => {
      const q = client.query.bind(client);
      if (value.direction === 'ar' && value.invoice_id) {
        const inv = (await q('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [value.invoice_id])).rows[0];
        if (!inv || Number(inv.project_id) !== authorizedProjectId(req, value) || Number(inv.client_id) !== value.client_id) {
          throw svcError(400, 'invalid_input', 'Invoice does not belong to the selected project and client');
        }
        if (['void', 'cancelled', 'credited'].includes(inv.status)) throw svcError(409, 'invalid_state', 'Invoice is not payable');
        // B1 (C-FIN-AR-001): money only lands on an issued invoice. A draft or approved
        // invoice must never accept a payment — otherwise the GL gets a client_payment with
        // no matching client_invoice entry and AR and the ledger diverge.
        if (!finance.ISSUED_FAMILY_STATUSES.has(inv.status) && inv.status !== 'paid') {
          const notIssued = new Error(`Invoice ${inv.invoice_number || inv.id} is not issued (${inv.status}); it cannot receive a payment`);
          notIssued.status = 409;
          notIssued.error_code = 'invoice_not_issued';
          notIssued.error_params = { invoice_id: inv.id, status: inv.status, invoice_number: inv.invoice_number || null };
          throw notIssued;
        }
        const balance = await finance.invoiceOutstanding(q, value.invoice_id);
        if (value.amount > balance.outstanding + 1e-9) throw svcError(400, 'amount_exceeds_limit', 'Payment exceeds invoice outstanding balance');
      }
      const row = (await q(
        `INSERT INTO payments (invoice_id, project_id, client_id, direction, supplier_id, amount, payment_date, payment_method, reference_number, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [value.invoice_id || null, authorizedProjectId(req, value), value.direction === 'ap' ? null : value.client_id,
         value.direction, value.direction === 'ap' ? value.supplier_id : null, value.amount,
         value.payment_date, value.payment_method, value.reference_number, value.notes]
      )).rows[0];
      if (value.direction === 'ap') await glPosting.postSupplierPayment(q, row, { userId: req.user.id });
      else await glPosting.postClientPayment(q, row, { userId: req.user.id });
      if (value.direction === 'ar' && value.invoice_id) {
        await finance.allocatePayment(q, {
          payment_id: row.id,
          allocations: [{ target_type: 'client_invoice', invoice_id: value.invoice_id, amount: value.amount }],
          allocated_by: req.user.id, actor_name: req.user.name,
        });
      }
      await fireEvent({
        eventType: 'payment.received', entityType: 'payment', entityId: row.id,
        userId: req.user.id, userName: req.user.name, userRole: req.user.role,
        payload: { payment_id: row.id, amount: value.amount, invoice_id: value.invoice_id || null, project_id: authorizedProjectId(req, value), client_id: value.client_id },
      }, { query: q });
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'create', module: 'payments', description: `Recorded payment of ${value.amount} EGP`, entityId: row.id, entityType: 'payment', amount: value.amount }, { query: q });
      return row;
    });
    res.status(201).json({ success: true, data: payment });
  } catch (error) {
    // Typed service errors (stable error_code + params) keep their contract; everything
    // else keeps the plain 400 message answer this route has always given.
    if (error && error.error_code) {
      return res.status(error.status || 400).json({ success: false, error: error.message, error_code: error.error_code, error_params: error.error_params || {} });
    }
    return routeFail(res, error, 'PAYMENTS', req);
  }
});

// Void, never delete: the payment row, its allocations and its history stay; the money stops counting.
router.delete('/:id', authenticate, authorize(), async (req, res) => {
  const reason = reasonFrom(req);
  if (!reason) return res.status(400).json({ success: false, error: 'A reason is required to void a payment', error_code: 'void_reason_required', error_params: {} });
  try {
    const outcome = await transaction(async (client) => {
      const q = client.query.bind(client);
      const existing = (await q('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
      if (!existing) return { notFound: true };
      if (existing.voided_at) return { conflict: true };
      const allocs = (await q('SELECT DISTINCT invoice_id, supplier_invoice_id FROM payment_allocations WHERE payment_id = $1 AND voided_at IS NULL', [existing.id])).rows;
      const invoiceIds = [...new Set([existing.invoice_id, ...allocs.map((a) => a.invoice_id)].filter(Boolean))].sort((x, y) => x - y);
      const supplierInvoiceIds = [...new Set(allocs.map((a) => a.supplier_invoice_id).filter(Boolean))].sort((x, y) => x - y);
      if (invoiceIds.length) await q('SELECT id FROM invoices WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [invoiceIds]);
      if (supplierInvoiceIds.length) await q('SELECT id FROM supplier_invoices WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [supplierInvoiceIds]);
      await q('UPDATE payments SET voided_at = NOW(), voided_by = $2, void_reason = $3 WHERE id = $1', [existing.id, req.user.id, reason]);
      await q('UPDATE payment_allocations SET voided_at = NOW() WHERE payment_id = $1 AND voided_at IS NULL', [existing.id]);
      if (existing.direction === 'ap') await glPosting.reverseSupplierPayment(q, existing, { userId: req.user.id });
      else await glPosting.reverseClientPayment(q, existing, { userId: req.user.id });
      for (const invoiceId of invoiceIds) await recalcInvoiceStatus(q, invoiceId);
      for (const supplierInvoiceId of supplierInvoiceIds) {
        // A paid supplier invoice that is no longer fully allocated is approved and unpaid again (its cost is already booked).
        const bal = await finance.supplierInvoiceOutstanding(q, supplierInvoiceId);
        if (bal.outstanding > 1e-9) await q("UPDATE supplier_invoices SET status = CASE WHEN approved_at IS NULL THEN 'received' ELSE 'approved' END WHERE id = $1 AND status = 'paid'", [supplierInvoiceId]);
      }
      await finance.writeAuditEvent(q, {
        entity_type: 'payment', entity_id: existing.id, event_type: 'void', actor_id: req.user.id, actor_name: req.user.name,
        before_state: { amount: existing.amount, invoice_id: existing.invoice_id }, after_state: { voided: true, reason },
      });
      await logActivity({ userId: req.user.id, userName: req.user.name, userRole: req.user.role, action: 'void', module: 'payments', description: `Voided payment #${req.params.id}: ${reason}`, entityId: req.params.id, entityType: 'payment' }, { query: q });
      return { payment: existing };
    });
    if (outcome.notFound) return res.status(404).json({ success: false, error: 'Payment not found', error_code: 'payment_not_found', error_params: {} });
    if (outcome.conflict) return res.status(409).json({ success: false, error: 'Payment is already void', error_code: 'payment_already_void', error_params: {} });

    res.json({ success: true, message: 'Payment voided' });
  } catch (error) { return routeFail(res, error, 'PAYMENTS', req); }
});

module.exports = router;
