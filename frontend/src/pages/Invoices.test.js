import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import Invoices from './Invoices';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key, locale: 'en' }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('Invoice edit payload', () => {
  let container; let root; let previousFetch; let path;
  beforeEach(() => {
    previousFetch = global.fetch; path = '/invoices';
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
    await act(async () => { root.render(<MemoryRouter initialEntries={[path]}><Invoices /></MemoryRouter>); });
    await flush();
    expect(container.textContent).toContain('INV-9');
    expect(container.textContent).not.toContain('finance.system.totalCollected');
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/finance/summary'))).toBe(false);
  });

  test('a link to one invoice opens it, and its row is labelled for the phone layout', async () => {
    path = '/invoices?item=9';
    const list = global.fetch;
    global.fetch = jest.fn((url, options) => (/\/invoices\/9$/.test(String(url)) ? Promise.resolve({ ok: true, status: 200, headers: new Headers(),
      json: async () => ({ success: true, data: { id: 9, invoice_number: 'INV-9', amount: '500.00', status: 'sent', payments: [] } }) }) : list(url, options)));
    await act(async () => { root.render(<MemoryRouter initialEntries={[path]}><Invoices /></MemoryRouter>); });
    await flush();
    expect(container.querySelector('.modal-title').textContent).toContain('INV-9');
    const row = container.querySelector('tr[data-item-id="9"]');
    expect([...row.querySelectorAll('[data-label]')].map((cell) => cell.dataset.label)).toContain('finance.system.remaining');
  });

  test('/invoices?status=overdue lists what the API reports as overdue; another filter replaces it', async () => {
    path = '/invoices?status=overdue';
    const rows = [{ id: 1, invoice_number: 'INV-1', amount: '10', status: 'sent' }, { id: 2, invoice_number: 'INV-2', amount: '10', status: 'overdue' }, { id: 3, invoice_number: 'INV-3', amount: '10', status: 'overdue' }];
    global.fetch = jest.fn(async (url) => {
      const offset = Number(new URL(String(url), 'http://x').searchParams.get('offset'));
      return { ok: true, status: 200, headers: new Headers({ 'X-Total-Count': '3' }), json: async () => ({ success: true, data: /\/invoices\?/.test(String(url)) ? (offset ? rows.slice(2) : rows.slice(0, 2)) : [] }) };
    });
    await act(async () => { root.render(<MemoryRouter initialEntries={[path]}><Invoices /></MemoryRouter>); });
    await flush();
    expect([...container.querySelectorAll('tr[data-item-id]')].map((row) => row.dataset.itemId)).toEqual(['2', '3']);
    const chip = (name) => [...container.querySelectorAll('.filter-chips button')].find((button) => button.textContent.trim() === name);
    expect(chip('Overdue').className).toContain('btn-primary');
    await act(async () => { chip('Draft').click(); }); await flush();
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('status=draft'))).toBe(true);
    expect(chip('Draft').className).toContain('btn-primary');
  });

  test('a view-only user gets no add, edit, void or payment buttons', async () => {
    window.localStorage.setItem('user', JSON.stringify({ role: 'viewer', policy_modules: ['invoices'], policy_permissions: [{ module: 'invoices', action: 'view' }] }));
    await act(async () => { root.render(<MemoryRouter initialEntries={[path]}><Invoices /></MemoryRouter>); });
    await flush();
    expect(container.querySelector('.page-header .btn')).toBeNull();
    expect([...container.querySelectorAll('.cell-actions button')].map((b) => b.getAttribute('aria-label'))).toEqual(['finance.system.viewDetails']);
  });

  test('a failed load says so instead of showing an empty register', async () => {
    global.fetch = jest.fn(async () => { throw new TypeError('offline'); });
    await act(async () => { root.render(<MemoryRouter initialEntries={[path]}><Invoices /></MemoryRouter>); });
    await flush();
    expect(container.querySelector('[role="alert"]').textContent).toContain('errors.networkError');
    expect(container.textContent).not.toContain('noInvoicesAddYourFirstInvoice');
  });

  test('does not send project_id, which the update route refuses', async () => {
    await act(async () => { root.render(<MemoryRouter initialEntries={[path]}><Invoices /></MemoryRouter>); });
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
