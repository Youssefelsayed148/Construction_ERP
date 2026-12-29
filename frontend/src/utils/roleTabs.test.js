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
import { canOpenProjectPage, groupEntries, pageSections, visibleGroups } from './projectNav';

const userFor = (role, extra = []) => {
  const grants = [...new Set([...fixture.roles[role], ...extra])].map((entry) => entry.split(':'));
  return { id: 1, role, policy_modules: [...new Set(grants.map(([module]) => module))],
    policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: null })) };
};
const mainTabs = (user) => mainMenuItems.filter((item) => isMenuItemVisible(user, item)).map((item) => item.path.slice(1));
const projectTabs = (user) => visibleGroups(user, 5, 'mixed').flatMap((group) => (group.key === 'overview' ? ['overview'] : group.tabs.map((tab) => tab.path)));

// The menu's own order. Approvals are a tab of My Work (/my-actions).
const ORDER = 'my-actions dashboard projects inventory deliveries warehouses reservations procurement/comparison suppliers assets invoices expenses cash-flow hr hr/payroll clients legal admin settings agent-activity notification-preferences'.split(' ');
const inMenuOrder = (list) => list.split(' ').sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).join(' ');
const LEGACY_MAIN = 'my-actions dashboard projects inventory deliveries warehouses reservations procurement/comparison suppliers assets invoices expenses cash-flow hr hr/payroll clients legal notification-preferences';
const ALL_MAIN = inMenuOrder(`${LEGACY_MAIN} admin settings agent-activity`);
const ALL_PROJECT = 'overview schedule boq locations site work-orders quantities qhse hse operations units documents reports handover';

const MAIN = {
  owner: ALL_MAIN, admin: ALL_MAIN, owner_ceo: ALL_MAIN, coo: ALL_MAIN,
  project_manager: 'my-actions dashboard projects inventory deliveries warehouses reservations suppliers invoices clients admin notification-preferences',
  site_manager: 'my-actions dashboard projects warehouses reservations notification-preferences',
  site_engineer: 'my-actions projects warehouses reservations notification-preferences',
  qa_qc_manager: 'my-actions dashboard projects admin notification-preferences',
  hse_manager: 'my-actions dashboard projects notification-preferences',
  procurement_manager: 'my-actions dashboard projects inventory deliveries warehouses reservations procurement/comparison suppliers invoices admin notification-preferences',
  procurement_officer: 'my-actions projects inventory deliveries warehouses reservations procurement/comparison suppliers notification-preferences',
  storekeeper: 'my-actions projects inventory deliveries warehouses reservations admin notification-preferences',
  finance_manager: 'my-actions dashboard projects inventory warehouses reservations procurement/comparison suppliers invoices expenses cash-flow hr hr/payroll clients admin notification-preferences',
  accountant_ap: 'my-actions dashboard inventory procurement/comparison suppliers invoices expenses cash-flow admin notification-preferences',
  accountant_ar: 'my-actions dashboard invoices expenses cash-flow clients notification-preferences',
  quantity_surveyor: 'my-actions projects procurement/comparison invoices admin notification-preferences',
  commercial_manager: 'my-actions dashboard projects invoices cash-flow clients admin notification-preferences',
  contracts_manager: 'my-actions dashboard projects invoices clients legal admin notification-preferences',
  hr_manager: 'my-actions dashboard projects hr hr/payroll notification-preferences',
};
const PROJECT = {
  owner: ALL_PROJECT, admin: ALL_PROJECT, owner_ceo: ALL_PROJECT, coo: ALL_PROJECT, project_manager: ALL_PROJECT, finance_manager: ALL_PROJECT,
  site_manager: 'overview schedule boq locations site work-orders quantities qhse hse documents reports',
  site_engineer: 'overview schedule boq locations site work-orders quantities qhse hse documents',
  qa_qc_manager: 'overview schedule site work-orders quantities qhse hse documents reports handover',
  hse_manager: 'overview schedule site qhse hse reports',
  procurement_manager: 'overview operations reports',
  procurement_officer: 'overview operations',
  storekeeper: 'overview locations',
  // The accountants hold no projects grant, so they have no way into a project; the API refuses the project itself.
  accountant_ap: 'operations reports',
  accountant_ar: 'operations reports',
  quantity_surveyor: 'overview schedule boq locations quantities operations documents reports',
  commercial_manager: 'overview boq locations quantities operations units reports',
  contracts_manager: 'overview boq operations documents reports',
  hr_manager: 'overview reports',
};
// role -> grant -> the tab it opens
const PENDING = {
  owner_ceo: { 'handover:view': 'handover', 'agent:view': 'agent-activity' },
  coo: { 'handover:view': 'handover', 'agent:view': 'agent-activity' },
  // handover:view also opens the warranty SLA list, the one administration area of this role
  qa_qc_manager: { 'handover:view': ['handover', 'admin'] },
  procurement_officer: { 'projects:view': ['projects', 'overview'] },
  accountant_ap: { 'invoices:view': 'invoices' },
  accountant_ar: { 'expenses:view': 'expenses' },
  quantity_surveyor: { 'procurement:see_supplier_value': 'procurement/comparison' },
  contracts_manager: { 'boq:view': 'boq' },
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
      expect(mainTabs(user)).toEqual(inMenuOrder(`${LEGACY_MAIN} admin`).split(' '));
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

  test('incidents have one place, and no role that could open them lost them', () => {
    const quality = (role) => {
      const user = userFor(role);
      const group = visibleGroups(user, 5, 'mixed').find((entry) => entry.key === 'quality');
      return group ? groupEntries(group, user, 5).map((entry) => entry.key).filter((key) => key.endsWith('/incidents')) : [];
    };
    for (const role of Object.keys(fixture.roles)) {
      const holds = (module) => fixture.roles[role].some((grant) => [`${module}:view`, `${module}:*`, '*:*'].includes(grant));
      expect([role, quality(role)]).toEqual([role, holds('hse') ? ['hse/incidents'] : holds('qhse') ? ['qhse/incidents'] : []]);
    }
    expect(quality('pmc_manager')).toEqual(['qhse/incidents']);
    // Reporting and moving an incident on the HSE page both need hse:create: nobody who did it on the quality page lacks it.
    for (const role of Object.keys(fixture.roles).filter((key) => fixture.roles[key].includes('hse:view') && fixture.roles[key].some((grant) => /^qhse:(create|edit)$/.test(grant)))) {
      expect([role, fixture.roles[role].includes('hse:create')]).toEqual([role, true]);
    }
  });

  test('commercial sections follow the grant of each module', () => {
    const sections = (role) => pageSections(userFor(role), 5, 'operations').map((section) => section.key);
    for (const role of ['procurement_officer', 'quantity_surveyor', 'commercial_manager', 'finance_manager']) {
      const modules = { procurement: 'procurement', materials: 'materials', inventory: 'warehouses', valuations: 'invoices', commercial: 'commercial', contracts: 'subcontractors', guarantees: 'commercial', finance: 'finance', retention: 'finance-ledger' };
      expect([role, sections(role)]).toEqual([role, Object.keys(modules).filter((key) => fixture.roles[role].includes(`${modules[key]}:view`))]);
    }
    // Contracts open with either grant: reading client contracts or subcontracts.
    expect([sections('business_development').includes('contracts'), sections('construction_manager').includes('contracts'), sections('equipment_manager').includes('contracts')]).toEqual([true, true, false]);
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
