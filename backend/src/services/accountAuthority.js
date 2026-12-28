'use strict';

// Who may administer a login account. owner and owner_ceo are the highest level: only they may create, change,
// deactivate or reset an account of company authority (roles.TOP_ROLES: owner, owner_ceo, admin, coo) or hand
// such a role out. Every other account follows the calling route's own role list.
const { isTopRole } = require('./roles');

const OWNER_LEVEL_ROLES = Object.freeze(['owner', 'owner_ceo']);
const isOwnerLevel = (role) => OWNER_LEVEL_ROLES.includes(role);
const mayAdministerRole = (actorRole, role) => isOwnerLevel(actorRole) || !isTopRole(role);

module.exports = { OWNER_LEVEL_ROLES, isOwnerLevel, mayAdministerRole };
