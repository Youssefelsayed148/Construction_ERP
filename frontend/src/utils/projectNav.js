// Project navigation: two rows, the groups and then one row with the sections of the open group. This file is the single
// definition of which pages and sections exist, their order, which wait under "More" (`more`), and who sees them.
// Visibility follows the module/action grants sent by the policy API, each with its optional project scope; a hidden
// entry is still protected by the API.
//
// A page is one address under /projects/:id. Its sections are its `?tab=` values: the backend builds links to these
// keys, so they are never renamed. The first permitted section is what the page opens with.
export const PROJECT_GROUPS = [
  { key: 'overview', permission: ['projects', 'view'], tabs: [] },
  { key: 'plan', tabs: [
    { key: 'schedule', path: 'schedule', permission: ['schedule', 'view'],
      sections: [{ key: 'activities' }, { key: 'links' }, { key: 'views' }, { key: 'wbs', permission: ['projects', 'view'] },
        { key: 'calendars', more: true }, { key: 'baselines', more: true }] },
    { key: 'boq', path: 'boq', permission: ['boq', 'view'] },
    { key: 'locations', path: 'locations', permission: ['locations', 'view'] },
  ] },
  { key: 'site', tabs: [
    // `offline`: works without a connection, so it is what the page opens with when there is none.
    { key: 'site', path: 'site', permission: ['site', 'view'],
      sections: [{ key: 'today' }, { key: 'reports', offline: true }, { key: 'instructions' }, { key: 'visits' }] },
    { key: 'workOrders', path: 'work-orders', permission: ['work-orders', 'view'] },
    { key: 'quantities', path: 'quantities', permission: ['quantities', 'view'] },
  ] },
  { key: 'quality', tabs: [
    { key: 'qhse', path: 'qhse', permission: ['qhse', 'view'], sections: [
      { key: 'ncrs' }, { key: 'tests' }, { key: 'wirs' }, { key: 'itp' }, { key: 'punch' },
      // Incidents are kept on the HSE page; this shorter list is for roles that can open only the quality page.
      { key: 'incidents', unless: ['hse', 'view'] },
      { key: 'inspections', more: true }, { key: 'capa', more: true }, { key: 'certificates', more: true },
      { key: 'mockups', more: true }, { key: 'calibration', more: true },
    ] },
    { key: 'hse', path: 'hse', permission: ['hse', 'view'], sections: [
      { key: 'permits' }, { key: 'incidents' }, { key: 'nearmisses' },
      { key: 'dashboard', more: true }, { key: 'jsa', more: true }, { key: 'registers', more: true },
    ] },
  ] },
  { key: 'commercial', tabs: [
    // Also holds the certificates (valuations), so invoice viewers such as the quantity surveyor need it.
    // Each section needs the view grant of the module its API checks.
    { key: 'operations', path: 'operations', permission: ['procurement', 'view'], alternative: ['invoices', 'view'], sections: [
      { key: 'procurement', permission: ['procurement', 'view'] }, { key: 'materials', permission: ['materials', 'view'] },
      { key: 'inventory', permission: ['warehouses', 'view'] }, { key: 'valuations', permission: ['invoices', 'view'] },
      { key: 'commercial', permission: ['commercial', 'view'] },
      { key: 'contracts', permission: ['subcontractors', 'view'], alternative: ['commercial', 'view'] },
      { key: 'guarantees', permission: ['commercial', 'view'] }, { key: 'finance', permission: ['finance', 'view'] },
      { key: 'retention', permission: ['finance-ledger', 'view'], more: true },
    ] },
    { key: 'units', path: 'units', permission: ['sales', 'view'] },
  ] },
  { key: 'documents', tabs: [
    { key: 'documents', path: 'documents', permission: ['docs', 'view'], sections: [
      { key: 'library' }, { key: 'rfis' }, { key: 'submittals' }, { key: 'register' }, { key: 'transmittals' },
      { key: 'correspondence' }, { key: 'search', more: true },
    ] },
    { key: 'reports', path: 'reports', permission: ['reports', 'view'] },
  ] },
  { key: 'handover', tabs: [
    { key: 'handover', path: 'handover', permission: ['handover', 'view'],
      sections: [{ key: 'lifecycle' }, { key: 'package' }, { key: 'assets' }, { key: 'warranties' }, { key: 'claims' }] },
  ] },
];

export const UNIT_SALES_TYPES = ['residential', 'commercial', 'mixed'];

// Addresses that moved. They redirect (App.js) and keep the rule of the page they lead to.
const MOVED = { 'site-workspace': 'site' };
const pageAt = (path) => PROJECT_GROUPS.flatMap((group) => group.tabs).find((page) => page.path === (MOVED[path] || path));

export function hasProjectPermission(user, module, action, projectId) {
  const grants = user?.policy_permissions;
  if (!Array.isArray(grants)) return false;
  return grants.some((grant) => {
    const moduleMatch = grant.module === '*' ? (grant.action === '*' || grant.action === action) : grant.module === module;
    const actionMatch = grant.action === '*' || grant.action === action;
    const projectMatch = grant.project_id == null || Number(grant.project_id) === Number(projectId);
    return moduleMatch && actionMatch && projectMatch;
  });
}

const canOpenTab = (user, tab, projectId) => hasProjectPermission(user, ...tab.permission, projectId)
  || Boolean(tab.alternative && hasProjectPermission(user, ...tab.alternative, projectId));

// Route guard for /projects/:id (empty path) and its sub-pages: the same rule as the tab itself.
export function canOpenProjectPage(user, projectId, path = '') {
  const tab = pageAt(path);
  return tab ? canOpenTab(user, tab, projectId) : hasProjectPermission(user, 'projects', 'view', projectId);
}

export function visibleGroups(user, projectId, projectType) {
  return PROJECT_GROUPS.map((group) => {
    if (group.key === 'overview') {
      return { ...group, tabs: [], visible: hasProjectPermission(user, ...group.permission, projectId) };
    }
    const tabs = group.tabs.filter((tab) => canOpenTab(user, tab, projectId)
      && !(tab.path === 'units' && projectType && !UNIT_SALES_TYPES.includes(projectType)));
    return { ...group, tabs };
  }).filter((group) => group.key === 'overview' ? group.visible : group.tabs.length > 0);
}

// The sections of a page this user may open. A session stored before the grants were sent has no list: its page shows
// every section and the API decides.
export function pageSections(user, projectId, path) {
  const sections = pageAt(path)?.sections || [];
  if (!Array.isArray(user?.policy_permissions)) return sections;
  return sections.filter((section) => (!section.permission || canOpenTab(user, section, projectId))
    && !(section.unless && hasProjectPermission(user, ...section.unless, projectId)));
}

// The section an address opens: the wanted one when permitted, else the page's first (offline: the one that works offline).
export function openSection(sections, wanted) {
  return (sections.find((section) => section.key === wanted)
    || (!navigator.onLine && sections.find((section) => section.offline)) || sections[0])?.key;
}

// The second row: every page of a visible group, a page with sections as one entry per section.
export function groupEntries(group, user, projectId) {
  return group.tabs.flatMap((page) => {
    if (!page.sections) return [{ key: page.path, path: page.path, address: page.path, label: `projects.nav.tabs.${page.key}` }];
    return pageSections(user, projectId, page.path).map((section) => ({
      key: `${page.path}/${section.key}`, path: page.path, address: `${page.path}?tab=${section.key}`, more: section.more,
      label: `projects.nav.sections.${page.key}.${section.key}`,
    }));
  });
}

// Financial cards use the policy visibility flag grant rather than a legacy role list.
export const canSeeFinancials = (user, projectId) => Array.isArray(user?.policy_permissions)
  && user.policy_permissions.some((grant) => grant.action === 'see_internal_cost'
    && (grant.module === '*' || grant.module)
    && (grant.project_id == null || Number(grant.project_id) === Number(projectId)));

export function groupForPath(path) {
  const page = pageAt(path);
  return page ? PROJECT_GROUPS.find((group) => group.tabs.includes(page)).key : 'overview';
}
