import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import TopBar from './TopBar';
import { projectTarget } from './ProjectSwitcher';
import { AuthProvider } from '../../store';
import { LocaleProvider } from '../../i18n/LocaleContext';
import fixture from '../../testUtils/roleGrants.json';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const token = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.x`;
const user = (role) => {
  const grants = fixture.roles[role].map((entry) => entry.split(':'));
  return { id: 1, name: 'T', role, policy_modules: [...new Set(grants.map(([module]) => module))],
    policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: null })) };
};
const NOTES = [
  { id: 1, title: 'NCR raised', status: 'unread', created_at: '2026-01-01T08:00:00Z', link: '/projects/5/qhse?tab=ncrs&item=9' },
  { id: 2, title: 'Old news', status: 'read', created_at: '2026-01-01T07:00:00Z', link: null },
];
const PROJECTS = [{ id: 5, code: 'P5', name_en: 'Marina', name_ar: 'المارينا' }, { id: 6, code: 'P6', name_en: 'Hilltop', name_ar: 'التل' }];
const FOUND = [
  { type: 'project', id: 6, title: 'Hilltop', subtitle: 'P6', link: '/projects/6' },
  { type: 'client', id: 3, title: 'Hill Co', subtitle: 'C3', link: '/clients?item=3' },
];

describe('top bar', () => {
  let container; let root; let address; let answers; let visibility;
  const Address = () => { const { pathname, search } = useLocation(); address = pathname + search; return null; };
  const flush = async (ms = 0) => act(async () => { jest.advanceTimersByTime(ms); for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
  const show = async (role, path = '/projects', locale = 'en') => {
    localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(user(role)));
    await act(async () => root.render(<LocaleProvider initialLocale={locale}><AuthProvider><MemoryRouter initialEntries={[path]}><TopBar /><Address /></MemoryRouter></AuthProvider></LocaleProvider>));
    await flush();
  };
  const calls = (part) => window.fetch.mock.calls.map(([url, options]) => `${options?.method || 'GET'} ${String(url).replace(/^.*\/api/, '')}`).filter((call) => call.includes(part));
  const button = (label) => [...container.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent).includes(label));
  const click = async (element) => { await act(async () => element.click()); await flush(); };
  const search = () => container.querySelector('[role="combobox"]');
  const type = async (input, value) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const press = async (element, key, more = {}) => { await act(async () => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))); await flush(); };

  beforeEach(() => {
    jest.useFakeTimers(); localStorage.clear(); visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    answers = { '/notifications': () => ({ data: NOTES, unread: 1 }), '/projects': () => ({ data: PROJECTS }), '/search': () => ({ data: FOUND }) };
    window.fetch = jest.fn(async (url) => {
      const path = Object.keys(answers).find((key) => String(url).includes(`/api${key}`));
      const body = await answers[path](String(url));
      return new Response(JSON.stringify({ success: !body.error, ...body }), { status: body.error || 200, headers: { 'Content-Type': 'application/json' } });
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); localStorage.clear(); delete document.visibilityState; jest.useRealTimers(); });

  test('portal roles get no search and no project switcher, and no request is made for them', async () => {
    for (const role of ['client', 'consultant', 'subcontractor_manager', 'supplier_sales']) {
      await show(role);
      expect(container.querySelector('.topbar')).toBeNull();
      await act(async () => root.unmount()); root = createRoot(container);
    }
    expect(window.fetch).not.toHaveBeenCalled();
  });

  test('typing asks once per pause and an older answer never replaces a newer one', async () => {
    await show('project_manager');
    const waiting = {};
    answers['/search'] = (url) => new Promise((resolve) => { waiting[new URL(url, 'http://x').searchParams.get('q')] = resolve; });
    await type(search(), 'h'); await flush(300);
    expect(calls('/search')).toEqual([]);
    await type(search(), 'hi'); await flush(100); await type(search(), 'hil'); await flush(250);
    expect(calls('/search')).toEqual(['GET /search?q=hil&locale=en']);
    await type(search(), 'hill'); await flush(250);
    await act(async () => waiting.hill({ data: FOUND })); await flush();
    await act(async () => waiting.hil({ data: [{ type: 'client', id: 1, title: 'Stale', link: '/clients?item=1' }] })); await flush();
    expect(container.textContent).toContain('Hill Co');
    expect(container.textContent).not.toContain('Stale');
  });

  test('results are grouped and work from the keyboard', async () => {
    await show('project_manager');
    await press(document.body, '/');
    expect(document.activeElement).toBe(search());
    await type(search(), 'hill'); await flush(250);
    expect([...container.querySelectorAll('.topbar-group')].map((g) => g.textContent)).toEqual(['Projects', 'Clients']);
    const selected = () => document.getElementById(search().getAttribute('aria-activedescendant')).textContent;
    expect(selected()).toContain('Hilltop');
    await press(search(), 'ArrowDown');
    expect(selected()).toContain('Hill Co');
    await press(search(), 'Enter');
    expect(address).toBe('/clients?item=3');
    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });

  test('Ctrl+K opens the search, Escape closes it, and a dialog keeps the keyboard', async () => {
    await show('project_manager');
    const dialog = document.createElement('div'); dialog.className = 'modal-overlay'; document.body.appendChild(dialog);
    await press(document.body, 'k', { code: 'KeyK', ctrlKey: true });
    expect(container.querySelector('.topbar-searching')).toBeNull();
    dialog.remove();
    await press(document.body, 'k', { code: 'KeyK', ctrlKey: true });
    expect(container.querySelector('.topbar-searching')).not.toBeNull();
    await press(search(), 'Escape');
    expect(container.querySelector('.topbar-searching')).toBeNull();
  });

  test('an empty and a failed search say so', async () => {
    await show('project_manager');
    answers['/search'] = () => ({ data: [] });
    await type(search(), 'zz'); await flush(250);
    expect(container.textContent).toContain('Nothing found');
    answers['/search'] = () => ({ error: 500 });
    await type(search(), 'zzz'); await flush(250);
    expect(container.textContent).toContain('The search did not work');
  });

  test('the switcher loads projects when opened and keeps the page', async () => {
    await show('project_manager', '/projects/5/qhse?tab=ncrs&item=9');
    expect(calls('/projects')).toEqual([]);
    await click(button('Switch project'));
    expect(calls('/projects')).toHaveLength(1);
    await type(container.querySelector('.topbar-filter'), 'hill');
    expect([...container.querySelectorAll('.topbar-option')].map((o) => o.textContent)).toEqual(['HilltopP6']);
    await press(container.querySelector('.topbar-filter'), 'Enter');
    expect(address).toBe('/projects/6/qhse?tab=ncrs');
  });

  test('a page the user may not open in the other project leads to its overview', () => {
    const me = { policy_permissions: [{ module: 'projects', action: 'view', project_id: null }, { module: 'boq', action: 'view', project_id: 5 }] };
    expect(projectTarget(me, 6, { pathname: '/projects/5/boq', search: '' })).toBe('/projects/6');
    expect(projectTarget(me, 5, { pathname: '/projects/6/boq', search: '' })).toBe('/projects/5/boq');
    expect(projectTarget(me, 6, { pathname: '/projects/new', search: '' })).toBe('/projects/6');
    expect(projectTarget(me, 6, { pathname: '/invoices', search: '?tab=x' })).toBe('/projects/6');
  });

  test('the bell refreshes every minute only while the page is seen', async () => {
    await show('project_manager');
    expect(button('Notifications, 1 unread')).toBeTruthy();
    expect(calls('/notifications')).toEqual(['GET /notifications?limit=10&offset=0']);
    await flush(60000);
    expect(calls('/notifications')).toHaveLength(2);
    visibility = 'hidden'; act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush(180000);
    expect(calls('/notifications')).toHaveLength(2);
    visibility = 'visible'; act(() => { document.dispatchEvent(new Event('visibilitychange')); }); await flush();
    expect(calls('/notifications')).toHaveLength(3);
  });

  test('a refused bell stops asking', async () => {
    answers['/notifications'] = () => ({ error: 403 });
    await show('project_manager'); await flush(180000);
    expect(calls('/notifications')).toHaveLength(1);
  });

  test('a notification opens its record and is marked read; "mark all read" clears the count', async () => {
    await show('project_manager');
    await click(button('Notifications'));
    await click([...container.querySelectorAll('.topbar-option')].find((o) => o.textContent.includes('NCR raised')));
    expect(address).toBe('/projects/5/qhse?tab=ncrs&item=9');
    expect(calls('POST')).toEqual(['POST /notifications/1/read']);
    expect(container.querySelector('.topbar-badge')).toBeNull();
    await flush(60000); // the server still says 1
    await click(button('Notifications'));
    await click(button('Mark all read'));
    expect(calls('POST')).toContain('POST /notifications/read-all');
    expect(container.querySelector('.topbar-badge')).toBeNull();
    expect(container.querySelector('a[href="/my-actions?tab=notifications"]')).not.toBeNull();
  });

  test('a role that may only read gets no way to mark, and Arabic shows Arabic', async () => {
    await show('viewer', '/projects', 'ar');
    await click(button('الإشعارات'));
    expect(button('تعليم الكل كمقروء')).toBeUndefined();
    await click([...container.querySelectorAll('.topbar-option')].find((o) => o.textContent.includes('NCR raised')));
    expect(calls('POST')).toEqual([]);
    expect(search().placeholder).toContain('بحث');
  });
});
