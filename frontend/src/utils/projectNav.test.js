import { PROJECT_GROUPS, visibleGroups, canOpenProjectPage, canSeeFinancials, groupEntries, groupForPath, openSection, pageSections, UNIT_SALES_TYPES } from './projectNav';

const allGrants = [{ module: '*', action: '*', project_id: null }];
const userWith = (policy_permissions) => ({ role: 'unknown_future_role', policy_permissions });
const keys = (user, projectId = 5, type = 'residential') => visibleGroups(user, projectId, type).map((group) => group.key);
const tabs = (user, group, projectId = 5, type = 'residential') =>
  (visibleGroups(user, projectId, type).find((entry) => entry.key === group)?.tabs || []).map((tab) => tab.key);

describe('project page navigation visibility from effective grants', () => {
  test('seven groups and every sub-page path are mapped once', () => {
    expect(PROJECT_GROUPS.map((group) => group.key)).toEqual(['overview', 'plan', 'site', 'quality', 'commercial', 'documents', 'handover']);
    const all = PROJECT_GROUPS.flatMap((group) => group.tabs.map((tab) => tab.path)).sort();
    expect(all).toEqual(['boq', 'documents', 'handover', 'hse', 'locations', 'operations', 'qhse', 'reports',
      'schedule', 'site', 'units', 'work-orders', 'quantities'].sort());
  });

  test('wildcard grants show accessible groups and project types gate Units & Sales', () => {
    const user = userWith(allGrants);
    expect(keys(user)).toEqual(['overview', 'plan', 'site', 'quality', 'commercial', 'documents', 'handover']);
    expect(tabs(user, 'commercial')).toEqual(['operations', 'units']);
    expect(UNIT_SALES_TYPES).toContain('residential');
    expect(tabs(user, 'commercial', 5, 'infrastructure')).toEqual(['operations']);
  });

  test('an explicit project seat limits tabs to that project and its effective grants', () => {
    const seatUser = userWith([
      { module: 'projects', action: 'view', project_id: 5 },
      { module: 'locations', action: 'view', project_id: 5 },
      { module: 'qhse', action: 'view', project_id: 5 },
      { module: 'procurement', action: 'create', project_id: 5 },
    ]);
    expect(keys(seatUser)).toEqual(['overview', 'plan', 'quality']);
    expect(tabs(seatUser, 'plan')).toEqual(['locations']);
    expect(tabs(seatUser, 'quality')).toEqual(['qhse']);
    expect(keys(seatUser, 6)).toEqual([]);
  });

  test('unknown and unassigned users fail closed instead of receiving full navigation', () => {
    expect(keys(userWith([]))).toEqual([]);
    expect(keys(userWith(undefined))).toEqual([]);
    expect(keys({ role: 'owner' })).toEqual([]);
  });

  test('financial figures require the effective internal-cost visibility grant', () => {
    expect(canSeeFinancials(userWith([{ module: '*', action: 'see_internal_cost', project_id: 5 }]), 5)).toBe(true);
    expect(canSeeFinancials(userWith([{ module: '*', action: 'see_internal_cost', project_id: 5 }]), 6)).toBe(false);
    expect(canSeeFinancials(userWith([{ module: 'projects', action: 'view', project_id: 5 }]), 5)).toBe(false);
  });

  test('groupForPath maps existing pages and unknown routes to overview', () => {
    expect(groupForPath('')).toBe('overview');
    expect(groupForPath('boq')).toBe('plan');
    expect(groupForPath('work-orders')).toBe('site');
    expect(groupForPath('operations')).toBe('commercial');
    expect(groupForPath('reports')).toBe('documents');
    expect(groupForPath('units')).toBe('commercial');
    expect(groupForPath('nothing')).toBe('overview');
  });

  // The backend builds links with these keys (/projects/5/qhse?tab=ncrs&item=12).
  test.each([
    ['qhse', 'tests ncrs itp wirs punch capa mockups calibration certificates inspections'], ['hse', 'dashboard permits incidents nearmisses jsa registers'],
    ['site', 'today reports instructions visits'], ['schedule', 'activities links views wbs calendars baselines'],
    ['operations', 'materials inventory procurement commercial contracts guarantees valuations retention finance'],
    ['documents', 'library rfis submittals register transmittals correspondence search'], ['handover', 'lifecycle package assets warranties claims'],
  ])('%s keeps the section keys that links use', (path, expected) => {
    expect(pageSections(userWith(allGrants), 5, path).map((section) => section.key).sort()).toEqual(expected.split(' ').sort());
  });

  test('the second row lists the sections of the pages of a group, rare ones under More, each with a label in both languages', () => {
    const user = userWith(allGrants);
    const quality = groupEntries(PROJECT_GROUPS.find((group) => group.key === 'quality'), user, 5);
    expect(quality.filter((entry) => !entry.more).map((entry) => entry.address)).toEqual(['qhse?tab=ncrs', 'qhse?tab=tests', 'qhse?tab=wirs', 'qhse?tab=itp', 'qhse?tab=punch',
      'hse?tab=permits', 'hse?tab=incidents', 'hse?tab=nearmisses']);
    const entries = [...PROJECT_GROUPS.flatMap((group) => groupEntries(group, user, 5)),
      ...groupEntries({ tabs: [PROJECT_GROUPS.find((group) => group.key === 'quality').tabs[0]] }, userWith([{ module: 'qhse', action: 'view', project_id: null }]), 5)];
    for (const locale of ['en', 'ar']) {
      const catalog = { projects: require(`../locales/${locale}/projects.json`) };
      const labels = [...entries.map((entry) => entry.label), ...PROJECT_GROUPS.map((group) => `projects.nav.groups.${group.key}`)];
      expect(labels.filter((label) => typeof label.split('.').reduce((node, key) => node?.[key], catalog) !== 'string')).toEqual([]);
    }
  });

  test('the Site page opens with today, without a connection with the daily reports; a chosen section stays', () => {
    const sections = pageSections(userWith(allGrants), 5, 'site');
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    expect(openSection(sections, null)).toBe('today');
    expect(openSection(sections, 'visits')).toBe('visits');
    online.mockReturnValue(false);
    expect(openSection(sections, null)).toBe('reports');
    expect(openSection(sections, 'today')).toBe('today');
    online.mockRestore();
  });

  test('the old site-workspace address follows the rule of the Site page', () => {
    const site = userWith([{ module: 'site', action: 'view', project_id: 5 }]);
    expect([canOpenProjectPage(site, 5, 'site-workspace'), canOpenProjectPage(site, 6, 'site-workspace')]).toEqual([true, false]);
    expect(canOpenProjectPage(userWith([{ module: 'projects', action: 'view', project_id: null }]), 5, 'site-workspace')).toBe(false);
  });
});
