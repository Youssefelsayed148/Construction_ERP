'use strict';

// One source of truth for how internal role keys relate. Two generations of keys coexist: the 12 original keys
// (owner, admin, engineer, purchasing_mgr ...) and the canonical keys of migration 0031. Everything that names a role
// (authorize() lists, workflow steps, notification rules, permit and quality stages) compares through this file, so a
// rule written with either key serves holders of both. It never grants a permission: policy grants still decide.
//
// External (portal) roles are deliberately absent: services/portalFamily.js owns those, and their members differ in
// what they may do (a client reviewer is not a client executive).

// legacy key -> the canonical role(s) doing the same job (mirrors user_legacy_role_aliases of 0031; the single legacy
// accountant covers both ledgers, and "qs" is the key early workflow templates used for the quantity surveyor).
const CANONICAL_FOR = Object.freeze({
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

// canonical role -> legacy holders who still perform it until users are moved to canonical roles. The legacy engineer
// also covered quality and safety reviews, which now belong to dedicated managers.
const LEGACY_FOR = Object.freeze({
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

// Company authority: may act at any approval step (services/workflowEngine.js) and administer roles.
const TOP_ROLES = Object.freeze(['owner', 'admin', 'owner_ceo', 'coo']);
const isTopRole = (role) => TOP_ROLES.includes(role);

// Every role key that satisfies a rule naming `roles`. One hop only: "engineer" adds site_engineer, never hse_manager.
function expandRoles(roles) {
  const out = new Set();
  for (const role of [].concat(roles || []).filter(Boolean)) {
    out.add(role);
    for (const other of [...(CANONICAL_FOR[role] || []), ...(LEGACY_FOR[role] || [])]) out.add(other);
  }
  return [...out];
}

const roleMatches = (role, roles) => Boolean(role) && expandRoles(roles).includes(role);

module.exports = { CANONICAL_FOR, LEGACY_FOR, TOP_ROLES, isTopRole, expandRoles, roleMatches };
