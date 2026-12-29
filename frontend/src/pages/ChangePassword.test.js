import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { AuthProvider } from '../store/AuthContext';
import { authService } from '../services/api';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ t: key => key, locale: 'en', setLocale: () => {} }) }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const b64 = value => window.btoa(JSON.stringify(value)).replace(/=+$/, '');
const jwt = name => `${b64({ alg: 'none' })}.${b64({ exp: Math.floor(Date.now() / 1000) + 3600, name })}.x`;
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function setValue(element, value) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('own password screen', () => {
  let container; let root;
  const open = async (path, user) => {
    authService.setSession(jwt('old'), { id: 3, name: 'User', role: 'supplier_sales', ...user });
    window.history.pushState({}, '', path);
    container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root.render(<AuthProvider><App /></AuthProvider>); });
  };
  const fill = (values) => act(() => Object.entries(values).forEach(([key, value]) => setValue(container.querySelector(`#password-${key}`), value)));
  const submit = () => act(async () => {
    container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  beforeEach(() => { localStorage.clear(); window.fetch = jest.fn(async () => response(200, { success: true, data: {} })); });
  afterEach(() => { act(() => root.unmount()); container.remove(); localStorage.clear(); });

  test('checks length and confirmation before calling the API, then continues with the new session token', async () => {
    await open('/account/password');
    window.fetch.mockClear();
    fill({ current: 'old-password-1', new: 'short', confirm: 'short' });
    await submit();
    expect(container.querySelector('[role="alert"]').textContent).toBe('auth.password.tooShort');
    fill({ new: 'new-password-22', confirm: 'new-password-23' });
    await submit();
    expect(container.querySelector('[role="alert"]').textContent).toBe('auth.password.mismatch');
    expect(window.fetch).not.toHaveBeenCalled();
    const renewed = jwt('new');
    window.fetch.mockImplementation(async () => response(200, { success: true, data: { token: renewed } }));
    fill({ confirm: 'new-password-22' });
    await submit();
    const [url, options] = window.fetch.mock.calls[0];
    expect(String(url)).toContain('/auth/change-password');
    expect(JSON.parse(options.body)).toEqual({ currentPassword: 'old-password-1', newPassword: 'new-password-22' });
    expect(localStorage.getItem('token')).toBe(renewed);
    expect(container.querySelector('[role="status"]').textContent).toBe('auth.password.saved');
    expect(container.querySelector('#password-current').value).toBe('');
  });

  test('a refused change shows the translated reason and keeps the session', async () => {
    await open('/account/password');
    const token = localStorage.getItem('token');
    window.fetch.mockImplementation(async () => response(400, { success: false, error: 'x', error_code: 'password_current_incorrect' }));
    fill({ current: 'wrong-password-1', new: 'new-password-22', confirm: 'new-password-22' });
    await submit();
    expect(container.querySelector('[role="alert"]').textContent).toBe('errors.password_current_incorrect');
    expect(localStorage.getItem('token')).toBe(token);
  });

  test('after an administrator reset every page leads here until a new password is chosen', async () => {
    await open('/supplier-portal', { must_change_password: true });
    expect(window.location.pathname).toBe('/account/password');
    expect(container.textContent).toContain('auth.password.forcedNotice');
    window.fetch.mockImplementation(async () => response(200, { success: true, data: { token: jwt('new') } }));
    fill({ current: 'temporary-pass-9', new: 'new-password-22', confirm: 'new-password-22' });
    await submit();
    expect(window.location.pathname).toBe('/supplier-portal');
    expect(authService.getCurrentUser().must_change_password).toBe(false);
  });

  test('signs out everywhere after a confirmation, and stays signed in when the server refuses', async () => {
    await open('/account/password');
    const button = (scope) => [...document.querySelectorAll(`${scope} button`)].find(item => item.textContent === 'auth.signOutAll.action');
    const confirm = async () => {
      act(() => button('section').click());
      await act(async () => { button('[role="dialog"]').click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    };
    window.fetch = jest.fn(async () => response(500, { success: false, error: 'raw', error_code: 'internal_error' }));
    act(() => button('section').click());
    expect(window.fetch).not.toHaveBeenCalled();
    act(() => [...document.querySelectorAll('[role="dialog"] button')].find(item => item.textContent === 'common.cancel').click());
    await confirm();
    expect(container.querySelector('section [role="alert"]').textContent).toBe('errors.serverError');
    expect(localStorage.getItem('token')).not.toBeNull();

    window.fetch = jest.fn(async () => response(200, { success: true }));
    await confirm();
    expect(String(window.fetch.mock.calls[0][0])).toContain('/auth/logout-all');
    expect(window.fetch.mock.calls[0][1].method).toBe('POST');
    expect(localStorage.getItem('token')).toBeNull();
    expect(window.location.pathname).toBe('/login');
  });
});
