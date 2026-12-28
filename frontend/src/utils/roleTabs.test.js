// Which tabs each role sees with the grants of the migrated database (testUtils/roleGrants.json, kept in step by
// backend/src/scripts/__tests__/frontend-role-grants.pg.test.js).
//
// MAIN and PROJECT list the tabs a role has once the owner-approved table is fully granted. PENDING names the tabs that
// still wait for a grant: each is expected only when the fixture holds that grant, so the test is exact today and
// stays exact after the grants migration.
import fixture from '../testUtils/roleGrants.json';
import { mainMenuItems } from '../components/layout/Sidebar';
import { permittedAdminAreas } from '../pages/AdminWorkspace';
import { canOpenPage, isMenuItemVisible } from './access';
import { portalFamilyOf } from './portalFamily';
import { canOpenProjectPage, visibleGroups } from './projectNav';

const userFor = (role, extra = []) => {
  const grants = [...new Set([...fixture.roles[role], ...extra])].map((entry) => entry.split(':'));
  return { id: 1, role, policy_modules: [...new Set(grants.map(([module]) => module))],
    policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: null })) };
};
const mainTabs = (user) => mainMenuItems.filter((item) => isMenuItemVisible(user, item)).map((item) => item.path.slice(1));
const projectTabs = (user) => visibleGroups(user, 5, 'mixed').flatMap((group) => (group.key === 'overview' ? ['overview'] : group.tabs.map((tab) => tab.path)));

const LEGACY_MAIN = 'dashboard projects inventory deliveries reservations procurement/comparison clients suppliers assets hr hr/payroll expenses invoices cash-flow legal approvals my-actions notification-preferences';
const ALL_MAIN = `${LEGACY_MAIN} settings admin agent-activity`;
const ALL_PROJECT = 'overview boq locations schedule site site-workspace work-orders qhse hse operations documents reports handover units';

const MAIN = {
  owner: ALL_MAIN, admin: ALL_MAIN, owner_ceo: ALL_MAIN, coo: ALL_MAIN,
  project_manager: 'dashboard projects inventory deliveries reservations clients suppliers invoices approvals my-actions notification-preferences admin',
  site_manager: 'dashboard projects reservations approvals my-actions notification-preferences',
  site_engineer: 'projects reservations my-actions notification-preferences',
  qa_qc_manager: 'dashboard projects approvals my-actions notification-preferences admin',
  hse_manager: 'dashboard projects approvals my-actions notification-preferences',
  procurement_manager: 'dashboard projects inventory deliveries reservations procurement/comparison suppliers invoices approvals my-actions notification-preferences admin',
  procurement_officer: 'projects inventory deliveries reservations procurement/comparison suppliers my-actions notification-preferences',
  storekeeper: 'projects inventory deliveries reservations my-actions notification-preferences admin',
  finance_manager: 'dashboard projects inventory reservations procurement/comparison clients suppliers hr hr/payroll expenses invoices cash-flow approvals my-actions notification-preferences admin',
  accountant_ap: 'dashboard inventory procurement/comparison suppliers expenses invoices cash-flow approvals my-actions notification-preferences',
  accountant_ar: 'dashboard clients expenses invoices cash-flow approvals my-actions notification-preferences',
  quantity_surveyor: 'projects procurement/comparison invoices approvals my-actions notification-preferences admin',
  commercial_manager: 'dashboard projects clients invoices cash-flow approvals my-actions notification-preferences admin',
  contracts_manager: 'dashboard projects clients invoices legal approvals my-actions notification-preferences admin',
  hr_manager: 'dashboard projects hr hr/payroll approvals my-actions notification-preferences',
};
const PROJECT = {
  owner: ALL_PROJECT, admin: ALL_PROJECT, owner_ceo: ALL_PROJECT, coo: ALL_PROJECT, project_manager: ALL_PROJECT, finance_manager: ALL_PROJECT,
  site_manager: 'overview boq locations schedule site site-workspace work-orders qhse hse documents reports',
  site_engineer: 'overview boq locations schedule site site-workspace work-orders qhse hse documents',
  qa_qc_manager: 'overview schedule site site-workspace work-orders qhse hse documents reports handover',
  hse_manager: 'overview schedule site site-workspace qhse hse reports',
  procurement_manager: 'overview operations reports',
  procurement_officer: 'overview operations',
  storekeeper: 'overview locations',
  // The accountants hold no projects grant, so they have no way into a project; the API refuses the project itself.
  accountant_ap: 'operations reports',
  accountant_ar: 'operations reports',
  quantity_surveyor: 'overview boq locations schedule operations documents reports',
  commercial_manager: 'overview boq locations operations reports units',
  contracts_manager: 'overview boq operations documents reports',
  hr_manager: 'overview reports',
};
// role -> grant -> the tab it opens
const PENDING = {
  owner_ceo: { 'handover:view': 'handover', 'agent:view': 'agent-activity' },
  coo: { 'handover:view': 'handover', 'agent:view': 'agent-activity' },
  site_manager: { 'approvals:view': 'approvals' },
  hr_manager: { 'approvals:view': 'approvals' },
  // handover:view also opens the warranty SLA list, the one administration area of this role
  qa_qc_manager: { 'approvals:view': 'approvals', 'handover:view': ['handover', 'admin'] },
  hse_manager: { 'approvals:view': 'approvals' },
  procurement_manager: { 'approvals:view': 'approvals' },
  procurement_officer: { 'projects:view': ['projects', 'overview'] },
  accountant_ap: { 'invoices:view': 'invoices' },
  accountant_ar: { 'expenses:view': 'expenses' },
  quantity_surveyor: { 'approvals:view': 'approvals', 'procurement:see_supplier_value': 'procurement/comparison' },
  commercial_manager: { 'approvals:view': 'approvals' },
  contracts_manager: { 'approvals:view': 'approvals', 'boq:view': 'boq' },
};
const waiting = (role) => Object.entries(PENDING[role] || {}).filter(([grant]) => !fixture.roles[role].includes(grant)).flatMap(([, tab]) => tab);

describe('tabs per role from the migrated grants', () => {
  test.each(Object.keys(MAIN))('%s sees exactly its main and project tabs', (role) => {
    const without = (list) => list.split(' ').filter((tab) => !waiting(role).includes(tab));
    const user = userFor(role);
    expect(mainTabs(user)).toEqual(without(MAIN[role]));
    expect(projectTabs(user)).toEqual(without(PROJECT[role]));
  });

  test.each(Object.keys(PENDING))('%s has the complete approved set once the pending grants exist', (role) => {
    const user = userFor(role, [...Object.keys(PENDING[role]), ...(role === 'quantity_surveyor' ? ['procurement:view'] : [])]);
    expect(mainTabs(user)).toEqual(MAIN[role].split(' '));
    expect(projectTabs(user)).toEqual(PROJECT[role].split(' '));
  });

  test.each(['manager', 'staff', 'accountant', 'engineer', 'site_supervisor', 'purchasing_mgr', 'legal_mgr', 'maintenance_mgr'])(
    'legacy %s keeps every tab it had', (role) => {
      const user = userFor(role);
      expect(mainTabs(user)).toEqual(`${LEGACY_MAIN} admin`.split(' '));
      expect(projectTabs(user)).toEqual(ALL_PROJECT.split(' '));
    });

  test('every visible tab passes the route guard, and a hidden project tab does not', () => {
    for (const role of Object.keys(fixture.roles).filter((key) => !portalFamilyOf(key))) {
      const user = userFor(role);
      for (const item of mainMenuItems.filter((entry) => isMenuItemVisible(user, entry))) expect([role, item.path, canOpenPage(user, item)]).toEqual([role, item.path, true]);
      const shown = projectTabs(user);
      for (const tab of ALL_PROJECT.split(' ')) {
        expect([role, tab, canOpenProjectPage(user, 5, tab === 'overview' ? '' : tab)]).toEqual([role, tab, shown.includes(tab)]);
      }
    }
  });

  test('external roles can open no internal page and no administration area', () => {
    for (const role of Object.keys(fixture.roles).filter(portalFamilyOf)) {
      const user = userFor(role);
      expect(mainMenuItems.filter((item) => canOpenPage(user, item))).toEqual([]);
      expect(permittedAdminAreas(user)).toEqual([]);
    }
  });

  test('administration areas per role', () => {
    const areas = (role) => permittedAdminAreas(userFor(role)).join(' ');
    expect(areas('storekeeper')).toBe('inventory-documents replenishment materials-recipes');
    expect(areas('procurement_manager')).toBe('inventory-documents replenishment materials-recipes');
    expect(areas('equipment_manager')).toBe('sla maintenance');
    expect(areas('quantity_surveyor')).toBe('variations commercial-contracts');
    expect(areas('contracts_manager')).toBe('variations commercial-contracts subcontractor-contracts subcontractor-verifications');
    expect(areas('commercial_manager')).toBe('variations commercial-contracts subcontractor-contracts subcontractor-verifications');
    expect(areas('project_manager')).toBe('inventory-documents variations sla numbering materials-recipes commercial-contracts subcontractor-contracts subcontractor-verifications');
  });
});
