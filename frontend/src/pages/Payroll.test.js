import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import Payroll from './Payroll';

jest.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: require('../testUtils/systemText').systemText }),
}));
jest.mock('../components/common/Toast', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

const ok = (body) => ({ ok: true, json: async () => body });

describe('Payroll screen', () => {
  let container; let root; let path;
  beforeEach(() => {
    path = '/hr/payroll';
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner', policy_modules: ['*'], policy_permissions: [{ module: '*', action: '*', project_id: null }] }));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    localStorage.clear();
    act(() => root.unmount());
    container.remove();
    delete global.fetch;
    jest.restoreAllMocks();
  });

  const render = () => act(() => root.render(<MemoryRouter initialEntries={[path]}><Payroll /></MemoryRouter>));
  const flush = () => act(async () => {});

  test('shows the empty state when there are no payroll periods', async () => {
    global.fetch = jest.fn().mockResolvedValue(ok({ success: true, data: [] }));
    render(); await flush();
    expect(container.querySelector('tbody')).toBe(null);
    expect(container.textContent).toContain('No payroll periods found. Create your first payroll.');
  });

  test('renders one row per payroll period', async () => {
    global.fetch = jest.fn().mockResolvedValue(ok({ success: true, data: [
      { id: 1, month: 1, year: 2026, status: 'draft' },
    ] }));
    render(); await flush();
    const rows = container.querySelectorAll('tbody tr');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('January 2026');
  });

  test('generating posts the selected month/year and shows the success message', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(ok({ success: true, data: [] }))
      .mockResolvedValueOnce(ok({ success: true }));
    render(); await flush();
    await act(async () => {
      [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Create Payroll')).click();
    });
    expect(container.querySelector('.modal')).not.toBe(null);
    await act(async () => { container.querySelector('.modal-footer .btn-primary').click(); });
    await flush();
    const [url, options] = global.fetch.mock.calls[1];
    expect(url).toBe('/api/payroll');
    expect(options.method).toBe('POST');
    const body = JSON.parse(options.body);
    expect(typeof body.month).toBe('number');
    expect(body.month).toBe(new Date().getMonth() + 1);
    expect(body.year).toBe(new Date().getFullYear());
    expect(container.textContent).toContain('Payroll generated successfully!');
  });

  test('a failed generation shows the server error and no success message', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(ok({ success: true, data: [] }))
      .mockResolvedValueOnce(ok({ success: false, error: 'Period already exists' }));
    render(); await flush();
    await act(async () => {
      [...container.querySelectorAll('button')].find((b) => b.textContent.includes('Create Payroll')).click();
    });
    await act(async () => { container.querySelector('.modal-footer .btn-primary').click(); });
    await flush();
    const alert = container.querySelector('.alert-danger');
    expect(alert).not.toBe(null);
    expect(alert.textContent).toBe('Period already exists');
    expect(container.querySelector('.alert-success')).toBe(null);
  });
  test('expanding a period lists its payroll details', async () => {
    global.fetch = jest.fn((url) => Promise.resolve(ok(url.endsWith('/payroll/1')
      ? { success: true, data: { id: 1, month: 1, year: 2026, details: [{ id: 4, name: 'Mona', basic_salary: '1000.00', net_salary: '900.00' }] } }
      : { success: true, data: [{ id: 1, month: 1, year: 2026, status: 'draft', posted_to_finance: true }] })));
    render(); await flush();
    expect(container.querySelector('tbody tr').textContent).toContain('Yes');
    await act(async () => { container.querySelector('tbody tr').click(); });
    await flush();
    expect(container.textContent).toContain('Mona');
  });

  test('a link to one period opens its employees', async () => {
    path = '/hr/payroll?item=1';
    global.fetch = jest.fn((url) => Promise.resolve(ok(url.endsWith('/payroll/1')
      ? { success: true, data: { id: 1, details: [{ id: 4, name: 'Mona', net_salary: '900.00' }] } }
      : { success: true, data: [{ id: 1, month: 1, year: 2026, status: 'draft' }] })));
    render(); await flush(); await flush();
    expect(container.textContent).toContain('Mona');
    const toggle = container.querySelector('.row-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await act(async () => { toggle.click(); });
    expect(container.textContent).not.toContain('Mona');
  });

  test('the search asks the API once the typing stops, and says when nothing matches', async () => {
    jest.useFakeTimers();
    try {
      global.fetch = jest.fn((url) => Promise.resolve(ok({ success: true, data: url.includes('search=') ? [] : [{ id: 1, month: 1, year: 2026, status: 'draft' }] })));
      await act(async () => render());
      const type = (value) => act(async () => {
        const input = container.querySelector('input[type="search"], input[placeholder*="earch"]');
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await type('Ma'); await type('March');
      const searches = () => global.fetch.mock.calls.map(([url]) => new URL(url, 'http://localhost').searchParams).filter((params) => params.has('search'));
      expect(searches()).toEqual([]);
      await act(async () => { jest.advanceTimersByTime(300); });
      expect(searches().map((params) => params.get('search'))).toEqual(['March']);
      expect(container.querySelector('tbody')).toBe(null);
      expect(container.textContent).toContain('common.states.noResults');
    } finally { jest.useRealTimers(); }
  });
});
