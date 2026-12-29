// Role-key relations for screens that must follow a role list declared by the API. Mirror of
// backend/src/services/roles.js; utils/roles.test.js compares the two so they cannot drift.
// It never grants anything: menus and pages follow the policy grants (utils/access.js).
import { PORTAL_FAMILY_BY_ROLE, portalFamilyOf } from './portalFamily';

export const CANONICAL_FOR = Object.freeze({
  owner: ['owner_ceo'],
  admin: ['coo'],
  accountant: ['accountant_ap', 'accountant_ar'],
  engineer: ['site_engineer'],
  site_supervisor: ['site_manager'],
  purchasing_mgr: ['procurement_manager'],
  legal_mgr: ['contracts_manager'],
  maintenance_mgr: ['equipment_manager'],
  qs: ['quantity_surveyor'],
});

export const LEGACY_FOR = Object.freeze({
  owner_ceo: ['owner'],
  coo: ['admin'],
  accountant_ap: ['accountant'],
  accountant_ar: ['accountant'],
  site_engineer: ['engineer'],
  site_manager: ['site_supervisor'],
  procurement_manager: ['purchasing_mgr'],
  contracts_manager: ['legal_mgr'],
  equipment_manager: ['maintenance_mgr'],
  quantity_surveyor: ['qs'],
  qa_qc_manager: ['engineer'],
  hse_manager: ['engineer'],
});

export const TOP_ROLES = Object.freeze(['owner', 'admin', 'owner_ceo', 'coo']);
export const isTopRole = (role) => TOP_ROLES.includes(role);

// New accounts in these roles start with the projects chosen for them, not all projects (backend: roles.js).
export const PROJECT_STAFF_ROLES = Object.freeze(['project_manager', 'construction_manager', 'site_manager', 'site_engineer', 'planning_engineer',
  'technical_office_engineer', 'quantity_surveyor', 'qa_qc_manager', 'hse_manager', 'document_controller']);
export const isProjectStaff = (role) => PROJECT_STAFF_ROLES.includes(role);

// Roles that only the company authorities hand out by name (backend: teamService.js; the API also refuses wildcard roles).
export const PRIVILEGED_ROLES = Object.freeze([...TOP_ROLES, 'projects_director', 'finance_manager']);

// One hop only, like the backend: "engineer" adds site_engineer, never hse_manager.
export function expandRoles(roles) {
  const out = new Set();
  for (const role of [].concat(roles || []).filter(Boolean)) {
    out.add(role);
    for (const other of [...(CANONICAL_FOR[role] || []), ...(LEGACY_FOR[role] || [])]) out.add(other);
  }
  return [...out];
}

export const roleMatches = (role, roles) => Boolean(role) && expandRoles(roles).includes(role);

// Keys replaced by a canonical role: the map above, the two generic roles of user_legacy_role_aliases, and the four
// original portal roles (each its own family name). They keep working but are not offered for new assignments.
const isLegacyRole = (role) => Boolean(CANONICAL_FOR[role]) || role === 'manager' || role === 'staff' || portalFamilyOf(role) === role;

export const CANONICAL_ROLES = Object.freeze([
  'owner_ceo', 'coo', 'projects_director', 'project_manager', 'construction_manager', 'site_manager', 'site_engineer',
  'planning_engineer', 'technical_office_engineer', 'quantity_surveyor', 'commercial_manager', 'contracts_manager',
  'procurement_manager', 'procurement_officer', 'storekeeper', 'finance_manager', 'accountant_ap', 'accountant_ar',
  'qa_qc_manager', 'hse_manager', 'document_controller', 'equipment_manager', 'hr_manager', 'business_development', 'viewer',
  ...Object.keys(PORTAL_FAMILY_BY_ROLE).filter((role) => !isLegacyRole(role)),
]);

// Options of a role select: `known` (the API's role list, when loaded) without the legacy keys, plus the keys already
// stored on the edited record(s), so opening an old record never blanks or changes its role.
export function selectableRoles(known, inUse = []) {
  const base = (known && known.length ? known : CANONICAL_ROLES).filter((role) => !isLegacyRole(role));
  return [...new Set([...base, ...inUse.filter(Boolean)])];
}
