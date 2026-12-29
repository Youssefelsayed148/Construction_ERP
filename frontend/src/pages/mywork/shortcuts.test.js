import fixture from '../../testUtils/roleGrants.json';
import en from '../../locales/en/actions.json';
import ar from '../../locales/ar/actions.json';
import { mainMenuItems } from '../../components/layout/Sidebar';
import { can, canOpenPage } from '../../utils/access';
import { canOpenProjectPage, hasProjectPermission } from '../../utils/projectNav';
import { portalFamilyOf } from '../../utils/portalFamily';
import { CANONICAL_ROLES } from '../../utils/roles';
import { canAccessAdminArea } from '../AdminWorkspace';
import { DEFAULT_SHORTCUTS, MAX_SHORTCUTS, ROLE_SHORTCUTS, SHORTCUTS, needsProject, shortcutPath, shortcutsFor } from './shortcuts';

const userFor = (role, entries = fixture.roles[role]) => {
  const grants = entries.map((entry) => entry.split(':'));
  return { id: 1, role, policy_modules: [...new Set(grants.map(([module]) => module))],
    policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: null })) };
};
const internal = Object.keys(fixture.roles).filter((role) => !portalFamilyOf(role));
const TABS = { site: ['today', 'reports', 'instructions', 'visits'], hse: ['dashboard', 'permits', 'incidents', 'nearmisses', 'jsa', 'registers'],
  qhse: ['tests', 'ncrs', 'itp', 'wirs', 'punch', 'capa', 'inspections'], hr: ['employees', 'attendance', 'laborers', 'payments'],
  'my-actions': ['todo', 'approvals', 'requests', 'notifications', 'audit'], 'inventory/documents': ['issues', 'returns', 'adjustments'] };

// The guards App.js puts on these addresses.
function passesGuard(user, address) {
  const { pathname, searchParams } = new URL(address, 'http://localhost');
  const project = /^\/projects\/(\d+)\/([\w-]+)$/.exec(pathname);
  const tab = searchParams.get('tab');
  if (tab && !TABS[project ? project[2] : pathname.slice(1)]?.includes(tab)) return false;
  if (project) return can(user, 'projects') && canOpenProjectPage(user, project[1], project[2]);
  if (pathname === '/projects/new') return can(user, 'projects', 'create');
  if (pathname === '/inventory/documents') return canAccessAdminArea(user, 'inventory-documents');
  if (pathname.startsWith('/admin/')) return canAccessAdminArea(user, pathname.slice(7));
  const item = mainMenuItems.find((entry) => entry.path === pathname);
  return Boolean(item) && canOpenPage(user, item);
}

describe('role shortcuts', () => {
  test.each(internal)('%s: every shown shortcut opens for the role and its action is granted', (role) => {
    const user = userFor(role);
    const shown = shortcutsFor(user);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThanOrEqual(MAX_SHORTCUTS);
    for (const shortcut of shown) {
      const address = shortcutPath(shortcut, needsProject(shortcut) ? 5 : undefined);
      expect([address, passesGuard(user, address)]).toEqual([address, true]);
      for (const need of shortcut.needs) expect([need, hasProjectPermission(user, ...need.split(':'), 5)]).toEqual([need, true]);
    }
  });

  test('every canonical internal role has its own list, and all of it is granted', () => {
    const canonical = CANONICAL_ROLES.filter((role) => !portalFamilyOf(role));
    expect(Object.keys(ROLE_SHORTCUTS).sort()).toEqual([...canonical].sort());
    for (const role of canonical) expect([role, shortcutsFor(userFor(role)).map((entry) => entry.key)]).toEqual([role, ROLE_SHORTCUTS[role]]);
  });

  test('a replaced role works like its successor; an unknown one follows its grants; portals and old sessions get none', () => {
    expect(shortcutsFor(userFor('engineer')).map((entry) => entry.key)).toEqual(ROLE_SHORTCUTS.site_engineer);
    expect(shortcutsFor(userFor('staff')).map((entry) => entry.key)).toEqual(DEFAULT_SHORTCUTS.slice(0, MAX_SHORTCUTS));
    expect(shortcutsFor(userFor('new_role', ['procurement:receive', 'projects:view'])).map((entry) => entry.key)).toEqual(['receiveDelivery', 'projects']);
    expect(shortcutsFor(userFor('client_executive'))).toEqual([]);
    expect(shortcutsFor({ id: 1, role: 'owner', policy_modules: ['*'] })).toEqual([]);
    expect(shortcutsFor(null)).toEqual([]);
  });

  test('issuing and returning material open an empty form of their type', () => {
    expect(shortcutPath(SHORTCUTS.issueMaterial)).toBe('/inventory/documents?tab=issues&new=1');
    expect(shortcutPath(SHORTCUTS.returnMaterial)).toBe('/inventory/documents?tab=returns&new=1');
  });

  test('a missing grant removes the shortcut', () => {
    const without = fixture.roles.site_engineer.filter((entry) => entry !== 'hse:create');
    expect(shortcutsFor(userFor('site_engineer', without)).map((entry) => entry.key)).toEqual(['dailyReport', 'requestInspection', 'workOrders']);
  });

  test('every shortcut has a name in both languages', () => {
    const keys = Object.keys(SHORTCUTS).sort();
    expect(Object.keys(en.myActions.shortcut).sort()).toEqual(keys);
    expect(Object.keys(ar.myActions.shortcut).sort()).toEqual(keys);
    expect(Object.values(ROLE_SHORTCUTS).flat().filter((key) => !SHORTCUTS[key])).toEqual([]);
  });
});
