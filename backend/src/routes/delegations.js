// Phase 5.1 (spec 04) — delegations of authority. Mounted at /api/delegations (server.js).
//
// The rows and their CRUD live in services/orgService.js; this router is the HTTP surface for the
// delegations module (the policy judges these requests as module "delegations", scoped ORGANIZATION
// only — services/policy.ORGANIZATION_MODULES). The ENFORCEMENT side (acting AS the delegator on an
// approval) is services/policy.js evaluateViaDelegation + services/delegationService.js.
const express = require('express');
const { isTopRole } = require('../services/roles');
const router = express.Router();
const Joi = require('joi');
const { query, transaction } = require('../config/database');
const { authenticate, authorize } = require('../middleware/auth');
const policy = require('../services/policy');
const org = require('../services/orgService');
const delegationService = require('../services/delegationService');

function fail(res, e) {
  const status = e.status || (e.error_code ? 400 : 500);
  if (status >= 500) console.error('[DELEGATIONS]', e);
  // Phase 1 security closeout: a typed (error_code) error's message is deliberate and safe to
  // show; an untyped 500 is unexpected, so the client gets a generic message, never e.message.
  return res.status(status).json({
    success: false,
    error: status >= 500 ? 'The request could not be completed' : e.message,
    ...(e.error_code ? { error_code: e.error_code, error_params: e.error_params || {} }
      : status >= 500 ? { error_code: 'internal_error', error_params: {} } : {}),
  });
}

// A user sees their own delegations (both directions); owner/admin see all. Internals also need
// the module view grant, which is what the delegations module grants to the org stakeholders.
router.get('/', authenticate, authorize(), async (req, res) => {
  try {
    res.json({ success: true, data: await org.listDelegations(query, req.user) });
  } catch (e) { return fail(res, e); }
});

// The policy decision carries the delegation evidence as decision.via_delegation.
router.post('/', authenticate, authorize('owner', 'admin', 'owner_ceo', 'coo'), async (req, res) => {
  try {
    const schema = Joi.object({
      delegate_user_id: Joi.number().integer().required(),
      module_scope: Joi.string().default('*'),
      max_amount: Joi.number().min(0).allow(null),
      valid_from: Joi.date().iso().default(null), valid_to: Joi.date().iso().required(),
      notes: Joi.string().allow(null, ''),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error' });
    const created = await transaction(async (client) => {
      const q = client.query.bind(client);
      const row = await org.createDelegation(q, req.user, value);
      for (const expiredId of row.deactivated_expired_ids) {
        await policy.recordAuditEvent({ entity: 'delegation', entityId: expiredId, action: 'deactivate',
          before: { is_active: true }, after: { is_active: false, reason: 'expired_renewal' }, userId: req.user.id }, { query: q });
      }
      await policy.recordAuditEvent({
        entity: 'delegation', entityId: row.id, action: 'create',
        after: {
          delegate_user_id: row.delegate_user_id,
          delegate_from_user_id: row.delegate_from_user_id,
          module_scope: row.module_scope,
          max_amount: row.max_amount,
          valid_from: row.valid_from, valid_to: row.valid_to,
        },
        userId: req.user.id,
      }, { query: q });
      return row;
    });
    const publicDelegation = { ...created };
    delete publicDelegation.deactivated_expired_ids;
    res.status(201).json({ success: true, data: publicDelegation });
  } catch (e) { return fail(res, e); }
});

router.post('/:id/deactivate', authenticate, authorize(), async (req, res) => {
  try {
    const updated = await transaction(async (client) => {
      const q = client.query.bind(client);
      const row = await org.deactivateDelegation(q, req.user, req.params.id);
      await policy.recordAuditEvent({
        entity: 'delegation', entityId: row.id, action: 'deactivate',
        before: { is_active: true }, after: { is_active: false }, userId: req.user.id,
      }, { query: q });
      return row;
    });
    res.json({ success: true, data: updated });
  } catch (e) { return fail(res, e); }
});

// Explicit evidence query the policy-engine may reuse in third-party surfaces: the same gates
// (window, scope, cap), a plain function, no side effects.
router.post('/lookup', authenticate, authorize(), async (req, res) => {
  try {
    const schema = Joi.object({
      delegate_user_id: Joi.number().integer().required(),
      delegator_user_id: Joi.number().integer().required(),
      module: Joi.string().allow(null, ''), amount: Joi.number().allow(null),
    });
    const { error, value } = schema.validate(req.body);
    if (error) return res.status(400).json({ success: false, error: error.details[0].message, error_code: 'validation_error' });
    const required = isTopRole(req.user.role);
    if (!required && Number(value.delegate_user_id) !== Number(req.user.id)) {
      return res.status(403).json({ success: false, error: 'Only the delegate (or an owner/admin) may query a delegation', error_code: 'delegation_not_mine' });
    }
    const found = await delegationService.lookupDelegation(query, value.delegate_user_id, value.delegator_user_id, {
      module: value.module || null, amount: value.amount ?? null,
    });
    res.json({ success: true, data: found });
  } catch (e) { return fail(res, e); }
});

module.exports = router;
