process.env.JWT_SECRET = process.env.JWT_SECRET || 'roles-test-secret-0123456789abcdef0123456789';
const { expandRoles, roleMatches, isTopRole, CANONICAL_FOR, LEGACY_FOR } = require('../../services/roles');
const { coarseRoleAllowed } = require('../../middleware/auth');
const { PORTAL_FAMILY_BY_ROLE } = require('../../services/portalFamily');
const { collectRoutes, compareSnapshots } = require('../access-snapshot');

describe('shared role map (services/roles.js)', () => {
  test('a rule naming a legacy key serves its canonical holders, and the reverse', () => {
    expect(roleMatches('procurement_manager', ['purchasing_mgr'])).toBe(true);
    expect(roleMatches('purchasing_mgr', ['procurement_manager'])).toBe(true);
    expect(roleMatches('quantity_surveyor', ['qs'])).toBe(true);
    expect(roleMatches('accountant_ar', ['accountant'])).toBe(true);
    expect(roleMatches('engineer', ['hse_manager'])).toBe(true);
  });
  test('equivalence is one hop: it never turns one canonical role into another', () => {
    expect(roleMatches('site_engineer', ['hse_manager'])).toBe(false);
    expect(roleMatches('hse_manager', ['engineer'])).toBe(false);
    expect(roleMatches('accountant_ap', ['accountant_ar'])).toBe(false);
    expect(roleMatches('coo', ['owner'])).toBe(false);
    expect(expandRoles(['project_manager'])).toEqual(['project_manager']);
    expect(roleMatches(null, ['owner'])).toBe(false);
  });
  test('portal roles are not mapped here, so an external list is never widened', () => {
    for (const key of Object.keys(PORTAL_FAMILY_BY_ROLE)) {
      expect(CANONICAL_FOR[key]).toBeUndefined();
      expect(LEGACY_FOR[key]).toBeUndefined();
    }
    expect(coarseRoleAllowed(['client'], 'client_reviewer')).toBe(false);
  });
  test('authorize lists: empty means policy only; top roles are the four company authorities', () => {
    expect(coarseRoleAllowed([], 'viewer')).toBe(true);
    expect(coarseRoleAllowed(['owner', 'admin'], 'coo')).toBe(true);
    expect(coarseRoleAllowed(['owner', 'admin'], 'project_manager')).toBe(false);
    expect(['owner', 'admin', 'owner_ceo', 'coo'].every(isTopRole)).toBe(true);
    expect(isTopRole('finance_manager')).toBe(false);
  });
});

describe('access snapshot tool', () => {
  test('finds the guarded routes of the real app', () => {
    const routes = collectRoutes(require('../../../server').app);
    expect(routes.length).toBeGreaterThan(600);
    expect(routes.some((r) => r.base === '/api/projects' && r.method === 'POST')).toBe(true);
  });
  test('reports gained and lost roles', () => {
    expect(compareSnapshots({ 'GET /a': ['x', 'y'] }, { 'GET /a': ['y', 'z'] }))
      .toEqual([{ route: 'GET /a', gained: ['z'], lost: ['x'], newRoute: false, removedRoute: false }]);
  });
});
