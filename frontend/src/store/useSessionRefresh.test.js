import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider, useAuth } from './index';
import { mergeFreshUser, useSessionRefresh } from './useSessionRefresh';
import { apiFetch } from '../services/apiClient';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const token = (tag) => `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, tag }))}.x`;
const grant = (module) => ({ module, action: 'view', project_id: null });
const stored = { id: 7, name: 'A', role: 'site_engineer', policy_modules: ['projects'], policy_permissions: [grant('projects')] };
const reply = (status, data) => new Response(JSON.stringify({ success: status < 400, data }), { status, headers: { 'Content-Type': 'application/json' } });
const flush = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });

describe('permission refresh', () => {
  let root; let auth; let renders; let now;
  function Probe() { useSessionRefresh(); auth = useAuth(); renders.push([auth.verifying, auth.user?.policy_modules?.join()]); return null; }
  const mount = async () => { await act(async () => root.render(<AuthProvider><Probe /></AuthProvider>)); await flush(); };
  const savedUser = () => JSON.parse(localStorage.getItem('user'));

  beforeEach(() => {
    renders = []; now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    localStorage.setItem('token', token('a')); localStorage.setItem('user', JSON.stringify(stored));
    window.fetch = jest.fn(async () => reply(200, { ...stored, policy_modules: ['projects', 'approvals'], policy_permissions: [grant('approvals'), grant('projects')] }));
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => { act(() => root.unmount()); jest.restoreAllMocks(); localStorage.clear(); });

  test('app start re-reads the grants and keeps the token', async () => {
    const before = localStorage.getItem('token');
    await mount();
    expect(String(window.fetch.mock.calls[0][0])).toContain('/api/auth/me');
    expect(savedUser().policy_modules).toEqual(['projects', 'approvals']);
    expect(auth.user.policy_modules).toEqual(['projects', 'approvals']);
    expect(localStorage.getItem('token')).toBe(before);
    expect(auth.verifying).toBe(false);
    // The menu data is never empty in between.
    expect(renders.every(([, modules]) => modules)).toBe(true);
  });

  test.each([
    ['a network failure', async () => { throw new TypeError('offline'); }],
    ['a refused session', async () => reply(401)],
    ['a server error', async () => reply(500)],
    ['an answer without grants', async () => reply(200, { id: 7, name: 'A', role: 'project_manager' })],
    ['an answer for another user', async () => reply(200, { ...stored, id: 8, policy_permissions: [] })],
  ])('%s leaves the stored session and permissions in place', async (_label, answer) => {
    const unauthorized = jest.fn(); window.addEventListener('api:unauthorized', unauthorized);
    window.fetch = jest.fn(answer);
    await mount();
    expect(window.fetch).toHaveBeenCalledTimes(1);
    expect(savedUser()).toEqual(stored);
    expect(auth.isAuthenticated).toBe(true);
    expect(auth.verifying).toBe(false);
    expect(unauthorized).not.toHaveBeenCalled();
    window.removeEventListener('api:unauthorized', unauthorized);
  });

  test('offline start makes no request', async () => {
    jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await mount();
    expect(window.fetch).not.toHaveBeenCalled();
    expect(auth.user).toEqual(stored);
  });

  test('focus and 403 refresh again, both throttled', async () => {
    await mount();
    const fire = async (name) => { act(() => { window.dispatchEvent(new Event(name)); }); await flush(); };
    await fire('focus'); await fire('api:forbidden');
    expect(window.fetch).toHaveBeenCalledTimes(1);
    now += 16 * 1000; await fire('focus');
    expect(window.fetch).toHaveBeenCalledTimes(1);
    await fire('api:forbidden');
    expect(window.fetch).toHaveBeenCalledTimes(2);
    now += 61 * 1000; await fire('focus');
    expect(window.fetch).toHaveBeenCalledTimes(3);
  });

  test('any API call answered 403 announces it; a refresh that is itself refused does not loop', async () => {
    await mount();
    now += 16 * 1000;
    window.fetch = jest.fn(async () => reply(403));
    await act(async () => { await apiFetch('/api/invoices'); }); await flush();
    expect(window.fetch.mock.calls.map(([url]) => String(url).replace(/^.*\/api/, ''))).toEqual(['/invoices', '/auth/me']);
  });

  test('an answer that arrives after signing in as someone else is dropped', async () => {
    let answer; window.fetch = jest.fn(() => new Promise((resolve) => { answer = resolve; }));
    await mount();
    expect(auth.verifying).toBe(true);
    const other = { ...stored, id: 9 };
    localStorage.setItem('token', token('b')); localStorage.setItem('user', JSON.stringify(other));
    answer(reply(200, { ...stored, policy_permissions: [grant('hr')] })); await flush();
    expect(savedUser()).toEqual(other);
  });

  test('mergeFreshUser ignores a different grant order and derives missing modules', () => {
    const two = { ...stored, policy_modules: ['a', 'b'], policy_permissions: [grant('a'), grant('b')] };
    expect(mergeFreshUser(two, { ...two, policy_modules: ['b', 'a'], policy_permissions: [grant('b'), grant('a')] })).toBeNull();
    expect(mergeFreshUser(stored, { id: 7, role: 'coo', policy_permissions: [grant('hr'), grant('hr')] })).toMatchObject({ name: 'A', role: 'coo', policy_modules: ['hr'] });
  });
});
