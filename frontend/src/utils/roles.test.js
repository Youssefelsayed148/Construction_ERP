import { CANONICAL_FOR, CANONICAL_ROLES, LEGACY_FOR, PROJECT_STAFF_ROLES, TOP_ROLES, expandRoles, isTopRole, roleMatches, selectableRoles } from './roles';
import fixture from '../testUtils/roleGrants.json';
import en from '../locales/en/enums.json';
import ar from '../locales/ar/enums.json';
import { toEnumKey } from '../i18n/enums';
import { PORTAL_FAMILY_BY_ROLE } from './portalFamily';

const backend = require('../../../backend/src/services/roles');
const backendPortal = require('../../../backend/src/services/portalFamily');

const plain = (value) => JSON.parse(JSON.stringify(value));

describe('role map', () => {
  test('is identical to backend/src/services/roles.js and portalFamily.js', () => {
    expect(plain(CANONICAL_FOR)).toEqual(plain(backend.CANONICAL_FOR));
    expect(plain(LEGACY_FOR)).toEqual(plain(backend.LEGACY_FOR));
    expect([...TOP_ROLES]).toEqual([...backend.TOP_ROLES]);
    expect([...PROJECT_STAFF_ROLES]).toEqual([...backend.PROJECT_STAFF_ROLES]);
    expect(plain(PORTAL_FAMILY_BY_ROLE)).toEqual(plain(backendPortal.PORTAL_FAMILY_BY_ROLE));
    const keys = [...new Set([...Object.keys(fixture.roles), 'qs'])];
    for (const key of keys) {
      expect(expandRoles([key]).sort()).toEqual(backend.expandRoles([key]).sort());
      expect(isTopRole(key)).toBe(backend.isTopRole(key));
      for (const other of keys) expect(roleMatches(key, [other])).toBe(backend.roleMatches(key, [other]));
    }
  });

  test('CANONICAL_ROLES is every database role that is not a legacy key, and each role has EN and AR names', () => {
    const legacy = [...Object.entries(fixture.aliases).filter(([key, target]) => key !== target).map(([key]) => key),
      'client', 'consultant', 'subcontractor', 'supplier'];
    expect([...CANONICAL_ROLES].sort()).toEqual(Object.keys(fixture.roles).filter((key) => !legacy.includes(key)).sort());
    for (const key of Object.keys(fixture.roles)) {
      expect([key, Boolean(en.role[toEnumKey(key)]), Boolean(ar.role[toEnumKey(key)])]).toEqual([key, true, true]);
    }
  });

  test('selectableRoles drops legacy keys unless they are in use, and falls back to the full list', () => {
    expect(selectableRoles(['owner', 'coo', 'staff', 'viewer'], ['staff', null])).toEqual(['coo', 'viewer', 'staff']);
    expect(selectableRoles([], [])).toEqual([...CANONICAL_ROLES]);
  });
});
