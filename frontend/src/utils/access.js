// What the signed-in user may open, read from the policy grants the API sent. Presentation only: every API call is
// still authorized by the backend.
import { portalFamilyOf } from './portalFamily';
import { hasProjectPermission } from './projectNav';
import { isTopRole } from './roles';

// Sessions stored before the API returned grants have no list; their pages stay open and the API decides.
export const grantsKnown = (user) => Array.isArray(user?.policy_permissions);

export function can(user, module, action = 'view') {
  if (!module) return true;
  const modules = Array.isArray(user?.policy_modules) ? user.policy_modules : user?.module_permissions;
  const hasModule = Array.isArray(modules) && (modules.includes('*') || modules.includes('all') || modules.includes(module));
  if (!hasModule) return false;
  if (!grantsKnown(user)) return action === 'view';
  return user.policy_permissions.some((grant) => (grant.module === '*' || grant.module === module)
    && (grant.action === '*' || grant.action === action));
}

// Whether to ask the API for this data. A session stored before the grants were sent still asks, and the API decides.
export const mayLoad = (user, module, action = 'view', projectId) => !grantsKnown(user)
  || (projectId === undefined ? can(user, module, action) : hasProjectPermission(user, module, action, projectId));

// Budgets, contract values, profit: the rule of backend/src/services/projectMoneyVisibility.js, which drops the figures.
export const canSeeProjectMoney = (user) => can(user, 'costing') || can(user, 'finance') || can(user, 'commercial', 'create')
  || (grantsKnown(user) && user.policy_permissions.some((grant) => grant.action === 'see_internal_cost' || grant.action === '*'));

// Menu item: { path, module, action, topRole, when }. `topRole` marks the screens whose API is limited to the company
// authorities; `when` is a custom check.
export const isMenuItemVisible = (user, item) => (!item.topRole || isTopRole(user?.role))
  && (item.when ? item.when(user) : can(user, item.module, item.action));

// A page opens whenever its menu item shows, or with the item's `openWith` grant when the page is useful without being
// one of the role's tabs. External roles have only their portal.
export const canOpenPage = (user, item) => !portalFamilyOf(user?.role)
  && (isMenuItemVisible(user, item) || Boolean(item.openWith && can(user, ...item.openWith)));
