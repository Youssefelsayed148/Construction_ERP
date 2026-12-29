import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { authService } from '../../services/api';
import MobileNav, { mobileDestinations } from './MobileNav';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

const userOf = (role, ...grants) => {
  const permissions = grants.map((grant) => { const [module, action = 'view'] = grant.split(':'); return { module, action }; });
  return { id: 3, role, policy_modules: [...new Set(permissions.map((p) => p.module))], policy_permissions: permissions };
};
const paths = (user) => mobileDestinations(user).map((item) => item.path);

describe('phone destinations follow the user\'s own menu', () => {
  test('a storekeeper gets the store jobs, an accountant the money jobs', () => {
    expect(paths(userOf('storekeeper', 'actions', 'projects', 'inventory', 'warehouses', 'procurement:receive')))
      .toEqual(['/my-actions', '/projects', '/deliveries', '/inventory']);
    expect(paths(userOf('accountant_ap', 'dashboard', 'actions', 'projects', 'invoices', 'expenses', 'clients')))
      .toEqual(['/my-actions', '/projects', '/invoices', '/expenses']);
  });
  test('the owner keeps the dashboard at hand', () => {
    expect(paths({ role: 'owner', policy_modules: ['*'], policy_permissions: [{ module: '*', action: '*' }] })).toEqual(['/my-actions', '/projects', '/dashboard', '/invoices']);
  });
  test('nothing without a grant, and nothing for portal roles', () => {
    expect(paths(userOf('site_engineer', 'projects'))).toEqual(['/projects']);
    expect(paths(userOf('client_executive', 'client-portal', 'projects'))).toEqual([]);
    expect(paths(null)).toEqual([]);
  });
});

describe('the bar', () => {
  let container; let root; const onOpenMenu = jest.fn();
  const mount = (user, path) => {
    authService.setSession('fixture-token', user);
    act(() => root.render(<MemoryRouter initialEntries={[path]}><input id="field" /><input id="check" type="checkbox" /><MobileNav onOpenMenu={onOpenMenu} /></MemoryRouter>));
  };
  beforeEach(() => { jest.useFakeTimers(); localStorage.clear(); container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); localStorage.clear(); jest.useRealTimers(); });

  test('marks the current page and opens the menu', () => {
    mount(userOf('storekeeper', 'projects', 'inventory'), '/projects/5/site');
    expect([...container.querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href'))).toEqual(['/projects']);
    expect(document.documentElement.classList.contains('has-mobile-nav')).toBe(true);
    act(() => container.querySelector('nav button').click());
    expect(onOpenMenu).toHaveBeenCalledTimes(1);
  });

  test('leaves while a text field has the focus and returns shortly after', () => {
    mount(userOf('storekeeper', 'projects'), '/projects');
    const nav = container.querySelector('nav');
    act(() => container.querySelector('#check').focus());
    expect(nav.hidden).toBe(false);
    act(() => container.querySelector('#field').focus());
    expect(nav.hidden).toBe(true);
    act(() => container.querySelector('#field').blur());
    expect(nav.hidden).toBe(true);
    act(() => jest.advanceTimersByTime(300));
    expect(nav.hidden).toBe(false);
  });

  test('pressing a button, which takes the focus, does not bring the bar back under the finger', () => {
    mount(userOf('storekeeper', 'projects'), '/projects');
    const nav = container.querySelector('nav');
    act(() => container.querySelector('#field').focus());
    act(() => container.querySelector('#check').focus());
    expect(nav.hidden).toBe(true);
    act(() => jest.advanceTimersByTime(300));
    expect(nav.hidden).toBe(false);
  });

  test('portal users have one page and no bar', () => {
    mount(userOf('client_executive', 'client-portal'), '/client-portal');
    expect(container.querySelector('nav')).toBeNull();
    expect(document.documentElement.classList.contains('has-mobile-nav')).toBe(false);
  });
});
