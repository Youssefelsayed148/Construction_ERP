import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AuthProvider } from './store';
import { LocaleProvider } from './i18n/LocaleContext';
import { ToastProvider } from './components/common/Toast';
import fixture from './testUtils/roleGrants.json';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const token = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.x`;
const user = (role) => {
  const grants = fixture.roles[role].map((entry) => entry.split(':'));
  return { id: 1, name: 'T', role, policy_modules: [...new Set(grants.map(([module]) => module))],
    policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: null })) };
};
const EN = { noAccess: 'You do not have access to this page', notFound: 'Page not found' };

describe('route guard', () => {
  let container; let root; let me;
  const open = async (path, session, locale = 'en') => {
    if (session) { localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(session)); }
    window.history.pushState({}, '', path);
    await act(async () => root.render(<LocaleProvider initialLocale={locale}><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></LocaleProvider>));
    // Pages load on demand: wait for the page's code, then for its first requests.
    for (let i = 0; i < 100 && (i < 2 || container.querySelector('.state-message[aria-busy]')); i += 1) {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    }
  };
  // The bell in the top bar reads the user's own notifications on every page.
  const calls = () => window.fetch.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('/auth/me') && !url.includes('/notifications?'));

  beforeEach(() => {
    localStorage.clear(); me = null;
    window.fetch = jest.fn(async (url) => new Response(JSON.stringify({ success: true, data: String(url).includes('/auth/me') ? me : [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); localStorage.clear(); });

  test.each([
    ['site_engineer', '/invoices'], ['site_engineer', '/hr/payroll'], ['storekeeper', '/projects/5/operations'], ['hr_manager', '/projects/5/boq'],
    ['accountant_ap', '/hr/payroll'], ['procurement_officer', '/projects/new'], ['site_manager', '/admin'], ['hr_manager', '/admin/users'],
    ['finance_manager', '/settings'], ['site_engineer', '/client-portal'], ['project_manager', '/client-portal'], ['client_executive', '/projects'], ['client_executive', '/supplier-portal'],
  ])('%s typing %s gets the no-access page and the page calls no API', async (role, path) => {
    await open(path, user(role));
    expect(container.textContent).toContain(EN.noAccess);
    expect(container.querySelector('.sidebar-nav')).not.toBeNull();
    // The project shell itself reads the project type for its tabs.
    expect(calls().filter((url) => !/\/projects\/5$/.test(url))).toEqual([]);
  });

  test('the no-access page is Arabic in an Arabic session', async () => {
    await open('/invoices', user('site_engineer'), 'ar');
    expect(container.querySelector('main h1').textContent).toBe('ليس لديك صلاحية لعرض هذه الصفحة');
    expect(container.querySelector('main .page-container').getAttribute('dir')).toBe('rtl');
  });

  test.each(['/nothing-here', '/projects/5/nothing', '/admin/nothing', '/admin/constructor'])('unknown address %s shows not found', async (path) => {
    await open(path, user('owner'));
    expect(container.textContent).toContain(EN.notFound);
  });

  test('internal roles start on My Work, a role without it on its first tab; portals keep theirs', async () => {
    await open('/', user('storekeeper'));
    expect(window.location.pathname).toBe('/my-actions');
    await act(async () => root.unmount()); root = createRoot(container);
    await open('/', user('viewer'));
    expect(window.location.pathname).toBe('/projects');
    await act(async () => root.unmount()); root = createRoot(container);
    await open('/', user('project_manager'));
    expect(window.location.pathname).toBe('/my-actions');
    await act(async () => root.unmount()); root = createRoot(container);
    await open('/', user('testing_lab'));
    expect(window.location.pathname).toBe('/supplier-portal');
  });

  test('an old approvals link opens the approvals tab of My Work and keeps the linked request', async () => {
    await open('/approvals?item=7', user('project_manager'));
    expect(window.location.pathname).toBe('/my-actions');
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ tab: 'approvals', item: '7' });
  });

  test('old project links arrive: site workspace on the Site page, incidents on the HSE page with the linked record', async () => {
    await open('/projects/5/site-workspace', user('site_engineer'));
    expect(window.location.pathname + window.location.search).toBe('/projects/5/site?tab=today');
    await act(async () => root.unmount()); root = createRoot(container);
    await open('/projects/5/qhse?tab=incidents&item=9', user('site_engineer'));
    expect(window.location.pathname + window.location.search).toBe('/projects/5/hse?tab=incidents&item=9');
    expect(calls().some((url) => url.includes('/hse/incidents'))).toBe(true);
  });

  test('without a connection the Site page opens on the daily reports', async () => {
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await open('/projects/5/site', user('site_engineer'));
    online.mockRestore();
    expect(window.location.search).toBe('?tab=reports');
  });

  test('/admin opens the first permitted area', async () => {
    await open('/admin', user('storekeeper'));
    expect(window.location.pathname).toBe('/admin/replenishment');
    expect(container.querySelector('main .admin-workspace')).not.toBeNull();
    expect(container.querySelector('.sidebar a[href="/admin"]').className).toContain('active');
  });

  test('the stock documents have their own page, and the old administration address leads there with its filters', async () => {
    await open('/admin/inventory-documents?type=returns&project_id=5', user('storekeeper'));
    expect(window.location.pathname).toBe('/inventory/documents');
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ tab: 'returns', project_id: '5' });
    expect(container.querySelector('main .stock-page')).not.toBeNull();
    expect(calls().some((url) => /\/inventory\/returns\?.*project_id=5/.test(url))).toBe(true);
  });

  test.each(['accountant_ap', 'client_executive'])('%s cannot open the stock documents by either address', async (role) => {
    await open('/inventory/documents', user(role));
    expect(container.textContent).toContain(EN.noAccess);
    await open('/admin/inventory-documents', user(role));
    expect(container.textContent).toContain(EN.noAccess);
    expect(calls().filter((url) => url.includes('/inventory/'))).toEqual([]);
  });

  test('an old session without a grant list keeps its pages', async () => {
    await open('/invoices', { id: 1, name: 'T', role: 'accountant', policy_modules: ['*'] });
    expect(container.textContent).not.toContain(EN.noAccess);
  });

  test('a page granted since login opens after the start-up refresh without showing "no access" first', async () => {
    const old = user('site_engineer');
    me = { ...old, policy_modules: [...old.policy_modules, 'invoices'], policy_permissions: [...old.policy_permissions, { module: 'invoices', action: 'view', project_id: null }] };
    const seen = [];
    const observer = new MutationObserver(() => seen.push(container.textContent)); observer.observe(container, { childList: true, subtree: true, characterData: true });
    await open('/invoices', old);
    observer.disconnect();
    expect(seen.some((text) => text.includes(EN.noAccess))).toBe(false);
    expect(container.querySelector('.sidebar a[href="/invoices"]')).not.toBeNull();
    expect(calls().some((url) => url.includes('/invoices'))).toBe(true);
  });
});
