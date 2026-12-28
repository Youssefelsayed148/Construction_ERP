import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Invoices from './Invoices';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key, locale: 'en' }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('Invoice edit payload', () => {
  let container; let root; let previousFetch;
  beforeEach(() => {
    previousFetch = global.fetch;
    window.localStorage.setItem('token', 'test-token');
    global.fetch = jest.fn(async (url) => ({
      ok: true, status: 200, headers: new Headers(),
      json: async () => ({ success: true, data: /\/invoices\?/.test(String(url))
        ? [{ id: 9, invoice_number: 'INV-9', project_id: 7, client_id: 3, amount: '500.00', issue_date: '2026-10-01T00:00:00Z', due_date: null, description: 'Stage 1', status: 'sent' }]
        : [] }),
    }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  test('without the finance grant the totals are neither asked for nor shown as zeros', async () => {
    window.localStorage.setItem('user', JSON.stringify({ role: 'project_manager', policy_modules: ['invoices'], policy_permissions: [{ module: 'invoices', action: 'view', project_id: null }] }));
    await act(async () => { root.render(<Invoices />); });
    await flush();
    expect(container.textContent).toContain('INV-9');
    expect(container.textContent).not.toContain('finance.system.totalCollected');
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/finance/summary'))).toBe(false);
  });

  test('does not send project_id, which the update route refuses', async () => {
    await act(async () => { root.render(<Invoices />); });
    await flush();
    const view = container.querySelector('button[title="finance.system.viewDetails"]');
    await act(async () => { view.nextElementSibling.click(); });
    await flush();
    expect(container.querySelector('.modal select').disabled).toBe(true);
    const save = [...container.querySelectorAll('.modal-footer button')].find((button) => button.textContent.includes('common.save'));
    await act(async () => { save.click(); });
    await flush();
    const [url, options] = global.fetch.mock.calls.find(([, request]) => request?.method === 'PUT');
    expect(url).toContain('/api/invoices/9');
    expect(JSON.parse(options.body)).toEqual({ client_id: 3, amount: 500, issue_date: '2026-10-01', due_date: null, description: 'Stage 1' });
  });
});
