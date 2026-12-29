// Approving or rejecting a record without its approval chain. Expenses, payroll periods and supplier invoices are
// decided step by step; only the owner, admin, CEO or COO may decide one directly, with a written reason, and not while
// its review is running (then the open step is decided instead).
'use strict';

const { isTopRole } = require('./roles');
const { svcError } = require('../utils/serviceErrors');
const { assertNotMaker } = require('./commercialErrors');

async function assertDirectDecision(q, { user, entityType, entityId, reason }) {
  const open = (await q("SELECT id FROM workflow_instances WHERE entity_type = $1 AND entity_id = $2 AND status = 'active' LIMIT 1", [entityType, entityId])).rows[0];
  if (open) throw svcError(409, 'approval_in_progress', 'This record is under review; decide its open step instead', {});
  // The account's own role, as at an approval step (approvalActors): a project seat does not carry company authority.
  if (!isTopRole(user?.role)) throw svcError(403, 'approval_chain_required', 'This record is approved through its approval steps', {});
  if (String(reason || '').trim().length < 3) throw svcError(400, 'approval_override_reason_required', 'A written reason is required to decide without the approval steps', {});
}

// Nobody decides what they recorded themselves (maker/checker); the top roles may, with a written reason. Returns that
// reason, for the audit event, or null when the rule was not touched.
async function assertNotOwnWork(q, { user, makerId, what, reason }) {
  try { await assertNotMaker(q, makerId, user.id, what); } catch (e) {
    if (e.error_code !== 'maker_checker_violation' || !isTopRole(user.role)) throw e;
    const written = String(reason || '').trim();
    if (written.length < 3) throw svcError(400, 'approval_override_reason_required', `A written reason is required to decide a ${what} you recorded`, {});
    return written;
  }
  return null;
}

module.exports = { assertDirectDecision, assertNotOwnWork };
