import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../i18n/LocaleContext';
import Approvals from './Approvals';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const row = { id: 11, module_name: 'sub_contracts', request_type: 'sub_contract', request_id: 4, stage: 'contracts_review', status: 'pending', requester_name: 'R', created_at: '2026-01-02T00:00:00Z' };

describe('Approvals: deciding on behalf of another role', () => {
  let container; let root; let rows; let decide;
  const decisions = () => window.fetch.mock.calls.filter(([, options]) => options?.method === 'PUT').map(([url, options]) => [String(url).replace(/^.*\/approvals/, ''), JSON.parse(options.body)]);
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const click = async (element) => { await act(async () => element.dispatchEvent(new MouseEvent('click', { bubbles: true }))); await flush(); };
  const type = (element, value) => act(() => {
    const proto = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const submit = async () => { await act(async () => container.querySelector('[role="dialog"] form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await flush(); };
  const mount = async (user, locale = 'en') => {
    localStorage.setItem('user', JSON.stringify({ id: 1, ...user }));
    await act(async () => root.render(<LocaleProvider initialLocale={locale}><MemoryRouter><Approvals /></MemoryRouter></LocaleProvider>)); await flush();
  };
  const approver = { role: 'contracts_manager', policy_modules: ['approvals'], policy_permissions: [{ module: 'approvals', action: 'view', project_id: null }] };

  beforeEach(() => {
    rows = [row]; decide = () => [200, { success: true }];
    window.fetch = jest.fn(async (url, options) => {
      const [status, body] = options?.method === 'PUT' ? decide() : String(url).includes('/details')
        ? [200, { success: true, request: rows[0], source: null, timeline: [{ stage: 'contracts_review', state: 'current' }] }]
        : [200, { success: true, requests: rows }];
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); localStorage.clear(); });

  test.each([['en', 'Contracts review'], ['ar', 'مراجعة العقود']])('the pending tab follows the grant and names the contracts stage (%s)', async (locale, label) => {
    await mount(approver, locale);
    expect(String(window.fetch.mock.calls[0][0])).toContain('/approvals/pending');
    expect(container.querySelector('tbody .badge').textContent).toBe(label);
  });

  test('an ordinary decision keeps its optional note', async () => {
    await mount(approver);
    await click(container.querySelector('tbody .btn-success'));
    expect(container.querySelector('#text-entry-dialog-value').required).toBe(false);
    await submit();
    expect(decisions()).toEqual([['/11/approve', { notes: null }]]);
  });

  test.each([['approve', '.btn-success'], ['reject', '.btn-danger']])('inline %s of a flagged row needs a reason of 3 characters', async (action, button) => {
    rows = [{ ...row, needs_reason: true }];
    await mount(approver);
    await click(container.querySelector(`tbody ${button}`));
    const input = container.querySelector('#text-entry-dialog-value');
    expect(input.required).toBe(true);
    await submit();
    type(input, ' ab '); await submit();
    expect(container.querySelector('[role="alert"]').textContent).toContain('at least 3');
    expect(decisions()).toEqual([]);
    type(input, 'site stop'); await submit();
    expect(decisions()).toEqual([[`/11/${action}`, { notes: 'site stop' }]]);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  test.each([['approve', '.btn-success'], ['reject', '.btn-danger']])('%s in the detail window needs the same reason', async (action, button) => {
    rows = [{ ...row, needs_reason: true }];
    await mount(approver);
    await click(container.querySelector('tbody tr'));
    await click(container.querySelector(`.modal-footer ${button}`));
    expect(container.querySelector('.modal [role="alert"]').textContent).toContain('at least 3');
    expect(decisions()).toEqual([]);
    type(container.querySelector('#approval-decision-notes'), 'site stop');
    await click(container.querySelector(`.modal-footer ${button}`));
    expect(decisions()).toEqual([[`/11/${action}`, { notes: 'site stop' }]]);
  });

  test('when only the API knows a reason is needed, the open dialog starts to require it and shows no raw server text', async () => {
    decide = () => [400, { success: false, error: 'raw server text', error_code: 'approval_override_reason_required' }];
    await mount(approver);
    await click(container.querySelector('tbody .btn-success'));
    await submit();
    expect(container.querySelector('#text-entry-dialog-value').required).toBe(true);
    expect(container.querySelector('[role="dialog"]').textContent).not.toContain('raw server text');
  });
});
