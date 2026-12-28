'use strict';

// Who may decide a workflow step. workflowEngine.recordDecision, the pending lists and the step notifications all ask
// here, so the person who is told about a step is exactly the person who can act on it.
//
//   designated  the actor holds a role the step names (legacy and canonical keys are equivalent, services/roles.js), or
//               is the user the step is assigned to
//   delegated   an active delegation of authority from somebody who is designated (within its module scope and amount)
//   override    a company authority (owner, admin, owner_ceo, coo) acting outside their own step: allowed, but only with a
//               written reason, which is stored on the decision
//   null        not allowed

const { isTopRole, roleMatches } = require('./roles');
const { portalFamily } = require('./portalFamily');
const delegationService = require('./delegationService');

// Members of an external family who follow the project but do not decide for their organization.
const EXTERNAL_READ_ONLY = new Set(['client_reviewer', 'pmc_manager', 'subcontractor_site_engineer', 'testing_lab']);

const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

// Role keys the user acts with on this project: users.role plus the seats that cover it. A user whose seats are all
// bound to other projects has none here. No seat rows at all: users.role alone (the policy layer has already refused
// such a user on every guarded route; system actors and unit tests reach the engine directly).
async function rolesOnProject(client, { userId, role }, projectId) {
  if (userId == null) return role ? [role] : [];
  const seats = (await client.query(
    `SELECT upr.project_id, r.key AS role_key
       FROM user_project_roles upr JOIN roles r ON r.id = upr.role_id
      WHERE upr.user_id = $1 AND (upr.expires_at IS NULL OR upr.expires_at >= CURRENT_DATE)`, [userId]
  )).rows;
  if (!seats.length) return role ? [role] : [];
  const covering = seats.filter((s) => s.project_id == null || projectId == null || num(s.project_id) === num(projectId));
  if (!covering.length) return [];
  return [...new Set([role, ...covering.map((s) => s.role_key)].filter(Boolean))];
}

function rolesSatisfyStep(roleKeys, step, allowedRoles) {
  if (step && step.resolver_type === 'organization_type') {
    return roleKeys.some((r) => allowedRoles.includes(r)
      || (allowedRoles.includes(portalFamily(r)) && !EXTERNAL_READ_ONLY.has(r)));
  }
  return roleKeys.some((r) => roleMatches(r, allowedRoles));
}

// The owner step ("owner" / "owner_ceo") belongs to every company authority: the approved chain reads "CEO or COO".
const isAuthorityStep = (allowedRoles) => allowedRoles.length > 0 && allowedRoles.every(isTopRole);

async function resolveAuthority(client, { user, step, allowedRoles, assignedUserId = null, projectId = null, requesterId = null, moduleName = null, amount = null }) {
  const own = num(requesterId) != null && num(requesterId) === num(user.id);
  const roleKeys = await rolesOnProject(client, { userId: user.id, role: user.role }, projectId);
  const top = isTopRole(user.role) && roleKeys.length > 0;
  const designated = (assignedUserId != null && num(assignedUserId) === num(user.id))
    || rolesSatisfyStep(roleKeys, step, allowedRoles)
    || (top && isAuthorityStep(allowedRoles));

  if (designated && !own) return { via: 'designated', roleKeys };
  if (top) return { via: 'override', roleKeys, ownRequest: own };
  if (own) return { via: null, roleKeys, ownRequest: true };

  const delegations = await delegationService.findActiveForDelegate((text, params) => client.query(text, params), user.id, { now: Date.now() });
  for (const d of delegations) {
    if (!(d.module_scope === '*' || d.module_scope === 'approvals' || d.module_scope === moduleName)) continue;
    // A capped delegation covers only an amount that is known and within the cap.
    if (d.max_amount != null && (amount == null || Number(amount) > Number(d.max_amount))) continue;
    if (num(requesterId) != null && num(d.delegate_from_user_id) === num(requesterId)) continue;
    const from = (await client.query('SELECT id, role, is_active FROM users WHERE id = $1', [d.delegate_from_user_id])).rows[0];
    if (!from || from.is_active === false) continue;
    const fromRoles = await rolesOnProject(client, { userId: from.id, role: from.role }, projectId);
    if (!fromRoles.length) continue;
    if (rolesSatisfyStep(fromRoles, step, allowedRoles) || (isTopRole(from.role) && isAuthorityStep(allowedRoles))) {
      return { via: 'delegated', roleKeys, delegation: { id: d.id, from_user_id: from.id, max_amount: d.max_amount } };
    }
    // A company authority may hand over the power to step in too; the delegate then needs a written reason like they would.
    if (isTopRole(from.role)) {
      return { via: 'delegated', needsReason: true, roleKeys, delegation: { id: d.id, from_user_id: from.id, max_amount: d.max_amount } };
    }
  }
  return { via: null, roleKeys };
}

// Active people who may decide the step on this project (designated holders only; authorities who could merely override
// are not told about every step). Used for notifications.
async function peopleForStep(client, { step, allowedRoles, projectId = null, excludeUserIds = [] }) {
  const users = (await client.query('SELECT id, name, email, role FROM users WHERE is_active = true')).rows;
  const seats = (await client.query(
    'SELECT s.user_id, s.project_id, s.expires_at, r.key AS seat_role FROM user_project_roles s JOIN roles r ON r.id = s.role_id'
  )).rows.filter((s) => !s.expires_at || new Date(s.expires_at).getTime() >= Date.now() - 86400000);
  const byUser = new Map(users.map((u) => [num(u.id), { user: u, roles: new Set([u.role]), covers: false }]));
  for (const seat of seats) {
    const entry = byUser.get(num(seat.user_id));
    if (!entry || !(seat.project_id == null || projectId == null || num(seat.project_id) === num(projectId))) continue;
    entry.covers = true;
    entry.roles.add(seat.seat_role);
  }
  const skip = new Set(excludeUserIds.map(num));
  const authority = isAuthorityStep(allowedRoles);
  return [...byUser.values()]
    .filter((e) => e.covers && !skip.has(num(e.user.id)))
    .filter((e) => rolesSatisfyStep([...e.roles], step, allowedRoles) || (authority && isTopRole(e.user.role)))
    .map((e) => e.user);
}

module.exports = { EXTERNAL_READ_ONLY, rolesOnProject, rolesSatisfyStep, isAuthorityStep, resolveAuthority, peopleForStep };
