'use strict';

// Separation of duties: the person who asked for (or did) the work does not sign it off. Top management may override, but
// only with a written reason; the caller keeps that reason in the audit event of the decision.
const { svcError } = require('./serviceErrors');

const OVERRIDE_ROLES = ['owner', 'admin', 'owner_ceo', 'coo'];

const isPrivileged = (user) => OVERRIDE_ROLES.includes(user.role);

// Throws unless the user may override the rule named by errorCode and wrote a reason. Returns errorCode for the audit event.
function requireOverride(user, reason, errorCode, message) {
  if (!isPrivileged(user)) throw svcError(403, errorCode, message);
  if (!String(reason || '').trim()) {
    throw svcError(400, 'override_reason_required', `${message}. A written reason is required to override this rule`, { rule: errorCode });
  }
  return errorCode;
}

module.exports = { OVERRIDE_ROLES, isPrivileged, requireOverride };
