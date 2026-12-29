'use strict';

// Moves a user's role assignments (user_project_roles) from one role to another. An assignment keeps its project,
// organization and expiry: a person limited to two projects stays limited to them.
const { isExternalPortalRole } = require('./portalFamily');
const { isProjectStaff } = require('./roles');

// The original internal roles that open almost every screen. Owner and admin are not here: keeping them is a valid choice.
const RETIRED_ROLES = Object.freeze(['manager', 'accountant', 'engineer', 'site_supervisor', 'purchasing_mgr', 'legal_mgr', 'maintenance_mgr', 'staff']);

const listSeats = async (q, userId) => (await q(
  `SELECT r.key AS role, x.project_id, x.organization_id, x.expires_at, x.granted_by
     FROM user_project_roles x JOIN roles r ON r.id = x.role_id WHERE x.user_id = $1 ORDER BY r.key, x.project_id NULLS FIRST, x.id`, [userId])).rows;

async function addSeat(q, userId, seat) {
  await q(
    `INSERT INTO user_project_roles (user_id, project_id, role_id, organization_id, expires_at, granted_by)
     SELECT $1, $2::int, r.id, $4::int, $5, $6::int FROM roles r
      WHERE r.key = $3 AND NOT EXISTS (
        SELECT 1 FROM user_project_roles x WHERE x.user_id = $1 AND x.role_id = r.id AND x.project_id IS NOT DISTINCT FROM $2::int)`,
    [userId, seat.project_id, seat.role, seat.organization_id, seat.expires_at, seat.granted_by]);
}

// from: role keys to replace. projectIds: limit the new role to these projects instead of copying the old assignments.
// Portal roles are project-bound and are assigned with their organization, so moving to one only removes the old role.
async function moveSeats(q, { userId, from, to, projectIds = null, grantedBy }) {
  const old = (await listSeats(q, userId)).filter((seat) => from.includes(seat.role));
  await q('DELETE FROM user_project_roles WHERE user_id = $1 AND role_id IN (SELECT id FROM roles WHERE key = ANY($2::text[]))', [userId, from]);
  if (isExternalPortalRole(to)) return;
  const companyWide = { project_id: null, organization_id: null, expires_at: null };
  // A permanent company-wide assignment already covers every project.
  const everywhere = old.filter((seat) => seat.project_id == null && seat.expires_at == null);
  let next = everywhere.length ? everywhere : old;
  // Site and project staff without an assignment get none: they are assigned per project.
  if (!next.length && !isProjectStaff(to)) next = [companyWide];
  if (projectIds && projectIds.length) next = projectIds.map((id) => ({ ...companyWide, project_id: id }));
  for (const seat of next) await addSeat(q, userId, { ...seat, role: to, granted_by: grantedBy });
}

module.exports = { RETIRED_ROLES, listSeats, addSeat, moveSeats };
