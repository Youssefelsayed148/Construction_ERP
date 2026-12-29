// Phase 5.1 (spec 04) — team assignment inheritance, the six points outside the wizard:
//   1. the assignment row itself (user_project_roles, which drives every policy decision),
//   2. the role's own grants apply automatically (policy USER_POLICY_SQL joins roles → role_permissions →
//      permissions; nothing is copied per user),
//   3. notification subscriptions are activated at assign time (notification_preferences rows for the
//      project's approval/action events),
//   4. an optional expires_at honors expiry (policy ignores expired rows),
//   5. organization_id records which subcontractor/supplier the seat belongs to,
//   6. revocation removes the row (hard delete of the ASSIGNMENT — never the user) and is audited,
//   7. who may grant or remove what is decided here (assertMayChangeSeat), so every caller gets the same rule.
'use strict';

const policy = require('./policy');
const { portalFamily } = require('./portalFamily');
const { TOP_ROLES, isTopRole, isProjectStaff } = require('./roles');
const participants = require('./projectParticipants');
const { mayAdministerRole } = require('./accountAuthority');

class TeamValidationError extends Error {
  constructor(message, code, params = {}) { super(message); this.status = 400; this.error_code = code; this.error_params = params; }
}
class TeamNotFoundError extends Error {
  constructor(message, code, params = {}) { super(message); this.status = 404; this.error_code = code; this.error_params = params; }
}
class TeamConflictError extends Error {
  constructor(message, code, params = {}) { super(message); this.status = 409; this.error_code = code; this.error_params = params; }
}
class TeamForbiddenError extends Error {
  constructor(message, code, params = {}) { super(message); this.status = 403; this.error_code = code; this.error_params = params; }
}

// Only TOP_ROLES accounts (users.role) hand out or take away privileged roles, or change their own seats.
// Privileged by name; every role holding a ('*','*') grant is privileged too (looked up, not listed).
const PRIVILEGED_ROLES = new Set([...TOP_ROLES, 'projects_director', 'finance_manager']);

function toNum(v) {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// The project event types the assigned member is told about. Real routes of the dispatcher
// (services/eventDispatcher.js): approval.requested, action.overdue; a plain member is subscribed
// in-app only, matching notificationService.resolveChannels' default.
const MEMBER_SUBSCRIPTIONS = ['approval.requested', 'action.overdue'];

async function isPrivilegedRole(q, role) {
  if (PRIVILEGED_ROLES.has(role.key)) return true;
  return (await q(
    `SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = $1 AND p.module = '*' AND p.action = '*' LIMIT 1`, [role.id]
  )).rows.length > 0;
}

// Point 7. actorId is the signed-in user; null only for server-side provisioning that has no user behind it.
// newProject: the project was created in this same transaction by the actor, so there is no earlier seat to
// check; its creator may seat themself only in the role their account already has.
async function assertMayChangeSeat(q, { actorId, action, role, targetUserId, projectId, newProject = false }) {
  if (toNum(actorId) == null) return;
  const actor = (await q('SELECT id, role FROM users WHERE id = $1', [toNum(actorId)])).rows[0];
  if (actor && isTopRole(actor.role)) return;
  if (!actor || await isPrivilegedRole(q, role)) {
    throw new TeamForbiddenError(`You may not grant or remove the role "${role.key}"`, 'team_role_privileged', { role_key: role.key });
  }
  if (Number(actor.id) === Number(targetUserId) && !(newProject && actor.role === role.key)) {
    throw new TeamForbiddenError('You may not change your own project roles', 'team_self_assignment', {});
  }
  if (newProject) return;
  const decision = projectId == null ? { allowed: false }
    : await policy.evaluate({ user: { id: actor.id }, module: 'team', action, projectId: Number(projectId) }, { query: q });
  if (!decision.allowed) {
    throw new TeamForbiddenError('You may change team roles only on projects you are assigned to', 'team_project_out_of_scope', { project_id: toNum(projectId) });
  }
}

const isTopUser = async (q, userId) => isTopRole((await q('SELECT role FROM users WHERE id = $1', [toNum(userId)])).rows[0]?.role);

// A portal shows a user what belongs to their organization on the projects it takes part in, so a portal seat that names
// the organization also links the two and opens the project's portal. Linking a user to an organization reaches beyond
// one project: it needs organizations.edit; everyone else picks an organization the user already belongs to.
async function linkPortalUser(q, { actorId, user, organization, projectId }) {
  const family = portalFamily(user.role);
  if (organization.org_type !== family) {
    throw new TeamValidationError('This organization is not of the same kind as the account', 'team_organization_mismatch', { organization_id: organization.id });
  }
  const linked = (await q('SELECT id FROM organization_users WHERE organization_id = $1 AND user_id = $2 AND is_active IS DISTINCT FROM false',
    [organization.id, user.id])).rows.length > 0;
  if (!linked) {
    if (toNum(actorId) != null && !(await isTopUser(q, actorId))) {
      const may = await policy.evaluate({ user: { id: toNum(actorId) }, module: 'organizations', action: 'edit', projectId: null }, { query: q });
      if (!may.allowed || !may.company_wide) {
        throw new TeamForbiddenError('This user does not belong to that organization yet; an administrator must link them first', 'team_organization_link_required', { organization_id: organization.id });
      }
    }
    await q(`INSERT INTO organization_users (organization_id, user_id, role_at_org, is_active) VALUES ($1, $2, $3, true)
      ON CONFLICT (organization_id, user_id) DO UPDATE SET is_active = true`, [organization.id, user.id, user.role]);
  }
  await participants.ensurePortalParticipant(q, { projectId, organizationId: organization.id, type: family, userId: user.id });
}

// Grant access: creates the assignment row + the subscriptions; the caller (route) audits and checks
// that the acting user holds policy module "team", action "create"; assertMayChangeSeat checks the rest.
async function assignTeamMember(q, {
  project_id, user_id, role_key, organization_id = null, expires_at = null, granted_by = null, new_project = false,
  all_projects = false, limit_to_projects = false,
}) {
  if (all_projects) project_id = null;
  if (toNum(project_id) == null && !all_projects) throw new TeamValidationError('project_id is required', 'team_project_required');
  if (toNum(user_id) == null) throw new TeamValidationError('user_id is required', 'team_user_required');
  if (!role_key) throw new TeamValidationError('role_key is required', 'team_role_required');

  const project = all_projects ? { id: null } : (await q('SELECT id, name FROM projects WHERE id = $1', [toNum(project_id)])).rows[0];
  if (!project) throw new TeamNotFoundError(`Project #${project_id} not found`, 'project_not_found', { project_id: toNum(project_id) });
  const user = (await q('SELECT id, name, role, is_active FROM users WHERE id = $1 FOR UPDATE', [toNum(user_id)])).rows[0];
  if (!user) throw new TeamNotFoundError(`User #${user_id} not found`, 'user_not_found', { user_id: toNum(user_id) });
  if (!user.is_active) throw new TeamValidationError(`User #${user_id} is deactivated`, 'user_deactivated', { user_id: toNum(user_id) });
  const role = (await q('SELECT id, key, name FROM roles WHERE key = $1', [role_key])).rows[0];
  if (!role) throw new TeamNotFoundError(`Role "${role_key}" not found`, 'role_not_found', { role_key });
  await assertMayChangeSeat(q, { actorId: granted_by, action: 'create', role, targetUserId: user.id, projectId: project.id, newProject: new_project });
  // A portal account keeps to its own portal family and an internal account never takes a portal role.
  if (portalFamily(user.role) !== portalFamily(role.key)) {
    throw new TeamValidationError(`Role "${role_key}" does not match the account type of user #${user.id}`,
      'team_role_account_mismatch', { role_key, user_id: user.id });
  }
  if (all_projects && portalFamily(role.key)) {
    throw new TeamValidationError('Portal accounts are assigned project by project', 'team_portal_project_required', { role_key });
  }
  if (limit_to_projects && !(await isTopUser(q, granted_by))) {
    throw new TeamForbiddenError('Only an owner, admin, CEO or COO may limit a user to assigned projects', 'team_limit_forbidden', {});
  }
  if (limit_to_projects && isTopRole(user.role)) {
    throw new TeamValidationError('An owner, admin, CEO or COO always reaches every project', 'team_limit_top_role', {});
  }
  let organization = null;
  if (organization_id != null) {
    const org = (await q('SELECT id, org_type FROM organizations WHERE id = $1', [toNum(organization_id)])).rows[0];
    if (!org) throw new TeamNotFoundError(`Organization #${organization_id} not found`, 'organization_not_found', { organization_id: toNum(organization_id) });
    organization = org;
  }
  const existing = (await q(
    'SELECT id FROM user_project_roles WHERE user_id = $1 AND project_id IS NOT DISTINCT FROM $2::int AND role_id = $3',
    [toNum(user_id), project.id, role.id]
  )).rows[0];
  if (existing) {
    throw new TeamConflictError(`User #${user_id} already holds "${role_key}" on ${all_projects ? 'every project' : `project #${project_id}`} (assignment #${existing.id})`,
      'team_assignment_exists', { assignment_id: existing.id, user_id: toNum(user_id), role_key });
  }
  const r = await q(
    `INSERT INTO user_project_roles (user_id, project_id, role_id, organization_id, expires_at, granted_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [toNum(user_id), project.id, role.id, organization_id == null ? null : toNum(organization_id), expires_at || null, toNum(granted_by) ?? null]
  );
  const assignment = r.rows[0];
  if (organization && portalFamily(user.role)) await linkPortalUser(q, { actorId: granted_by, user, organization, projectId: project.id });
  // "Only the projects assigned here": the seats covering every project go, whatever their role.
  const narrowed = limit_to_projects && !all_projects
    ? (await q('DELETE FROM user_project_roles WHERE user_id = $1 AND project_id IS NULL RETURNING id', [user.id])).rows.length > 0 : false;
  for (const eventType of MEMBER_SUBSCRIPTIONS) {
    const pref = (await q(
      'SELECT id FROM notification_preferences WHERE user_id = $1 AND event_type = $2 AND channel = $3',
      [toNum(user_id), eventType, 'in_app']
    )).rows[0];
    if (!pref) {
      await q('INSERT INTO notification_preferences (user_id, event_type, channel, enabled) VALUES ($1, $2, $3, true)',
        [toNum(user_id), eventType, 'in_app']);
    }
  }
  // Activate the user if a seat was granted to a deactivated account is NOT done: assignment expiry
  // and reactivation stay a users-route concern (5.1 does not silently reactivate deactivations).
  return { assignment, role, user: { id: user.id, name: user.name, is_active: user.is_active }, subscriptions: MEMBER_SUBSCRIPTIONS, narrowed };
}

// Revoke (point 6): hard-remove the ASSIGNMENT row (the user row is never touched) and audit.
async function removeTeamMember(q, userProjectRoleId, { removed_by = null } = {}) {
  const existing = (await q(
    `SELECT upr.*, r.key AS role_key, u.name AS user_name, u.role AS user_role, p.name AS project_name
       FROM user_project_roles upr
       JOIN roles r ON r.id = upr.role_id
       JOIN users u ON u.id = upr.user_id
       LEFT JOIN projects p ON p.id = upr.project_id
      WHERE upr.id = $1`, [toNum(userProjectRoleId)]
  )).rows[0];
  if (!existing) {
    throw new TeamNotFoundError(`Team assignment #${userProjectRoleId} not found`, 'team_assignment_not_found', { assignment_id: toNum(userProjectRoleId) });
  }
  await assertMayChangeSeat(q, {
    actorId: removed_by, action: 'delete', role: { id: existing.role_id, key: existing.role_key },
    targetUserId: existing.user_id, projectId: existing.project_id,
  });
  // Without the company-wide seat a top account is locked out: the same rule as deactivating it (accountAuthority.js).
  if (existing.project_id == null && isTopRole(existing.user_role) && toNum(removed_by) != null) {
    const actor = (await q('SELECT role FROM users WHERE id = $1', [toNum(removed_by)])).rows[0];
    if (Number(existing.user_id) === toNum(removed_by) || !mayAdministerRole(actor?.role, existing.user_role)) {
      throw new TeamForbiddenError('This account always reaches every project', 'team_limit_top_role', {});
    }
  }
  await q('DELETE FROM user_project_roles WHERE id = $1', [toNum(userProjectRoleId)]);
  // The last seat for an organization ends the membership linkPortalUser created.
  if (existing.organization_id != null && portalFamily(existing.role_key)) {
    await q(`UPDATE organization_users SET is_active = false WHERE user_id = $1 AND organization_id = $2
      AND NOT EXISTS (SELECT 1 FROM user_project_roles WHERE user_id = $1 AND organization_id = $2)`, [existing.user_id, existing.organization_id]);
  }
  return {
    removed: existing,
    // Keep the audit payload compact + bilingual neutral (the removed row is carried whole).
    summary: { role_key: existing.role_key, user_id: existing.user_id, project_id: existing.project_id },
  };
}

// Listing a project's team, optionally scoped "within its window" (expired seats labelled).
async function listTeamMembers(q, { project_id = null, organization_id = null, role_key = null, project_ids = null, user_id = null } = {}) {
  const params = [];
  const conds = [];
  // Scope the listing before both COUNT and LIMIT. Identity/policy queries
  // still need the full assignment table and must never be globally rewritten.
  // ANY also excludes company-wide (NULL) seats from a project-bound listing.
  if (project_ids != null) conds.push(`upr.project_id = ANY($${params.push(project_ids)}::int[])`);
  if (project_id != null) conds.push(`upr.project_id = $${params.push(toNum(project_id))}`);
  if (organization_id != null) conds.push(`upr.organization_id = $${params.push(toNum(organization_id))}`);
  if (user_id != null) conds.push(`upr.user_id = $${params.push(toNum(user_id))}`);
  if (role_key != null) conds.push(`r.key = $${params.push(role_key)}`);
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const r = await q(
    `SELECT upr.id, upr.user_id, upr.project_id, upr.organization_id, upr.granted_at,
            upr.expires_at, upr.expires_at <= CURRENT_DATE AS expired,
            r.key AS role_key, r.name AS role_name, re.name_en AS organization_name_en,
            u.name AS user_name, u.email AS user_email, u.role AS legacy_role,
            p.name AS project_name, p.name_en AS project_name_en, p.name_ar AS project_name_ar, p.code AS project_code,
            re.name_ar AS organization_name_ar
       FROM user_project_roles upr
       JOIN roles r ON r.id = upr.role_id
       JOIN users u ON u.id = upr.user_id
       LEFT JOIN organizations re ON re.id = upr.organization_id
       LEFT JOIN projects p ON p.id = upr.project_id
       ${where} ORDER BY upr.id`, params);
  return r.rows;
}

// Whom a project's access form may offer: active accounts by name and role only, with the organizations a portal account
// belongs to and whether the person already reaches every project.
async function listCandidates(q) {
  return (await q(
    `SELECT u.id, u.name, u.role,
            EXISTS (SELECT 1 FROM user_project_roles x WHERE x.user_id = u.id AND x.project_id IS NULL
                      AND (x.expires_at IS NULL OR x.expires_at >= CURRENT_DATE)) AS all_projects,
            COALESCE((SELECT json_agg(json_build_object('id', o.id, 'name_en', o.name_en, 'name_ar', o.name_ar) ORDER BY o.id)
                        FROM organization_users ou JOIN organizations o ON o.id = ou.organization_id
                       WHERE ou.user_id = u.id AND ou.is_active IS DISTINCT FROM false), '[]') AS organizations
       FROM users u WHERE u.is_active = true ORDER BY u.name, u.id`, [])).rows
    .map((row) => ({ ...row, portal: portalFamily(row.role), project_staff: isProjectStaff(row.role) }));
}

module.exports = {
  listCandidates,
  MEMBER_SUBSCRIPTIONS,
  TeamValidationError,
  TeamNotFoundError,
  TeamConflictError,
  TeamForbiddenError,
  assignTeamMember,
  removeTeamMember,
  listTeamMembers,
};
