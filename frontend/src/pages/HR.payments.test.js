import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import HR from './HR';

jest.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: require('../testUtils/systemText').systemText }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

const ok = (body) => ({ ok: true, json: async () => body });

describe('HR labour payments', () => {
  let container; let root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') return Promise.resolve(ok({ success: true }));
      if (url.includes('/hr/laborers')) return Promise.resolve(ok({ success: true, data: [{ id: 3, code: 'L-3', full_name: 'Ali', daily_rate: '200.00' }] }));
      if (url.includes('/projects?')) return Promise.resolve(ok({ success: true, data: [{ id: 5, code: 'PRJ-005', name_en: 'Tower' }] }));
      if (url.includes('/hr/labor-payments')) return Promise.resolve(ok({ success: true, data: [{ id: 1, project_id: 5, full_name: 'Ali', payment_date: '2026-03-01', days_worked: '2.00', daily_rate: '200.00', total_amount: '400.00' }] }));
      return Promise.resolve(ok({ success: true, data: [] }));
    });
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete global.fetch;
    jest.restoreAllMocks();
  });

  const click = (text) => act(async () => { [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text)).click(); });
  const set = (element, value) => act(async () => {
    const proto = element.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });

  test('lists the stored columns and posts only the fields the API accepts', async () => {
    await act(async () => root.render(<MemoryRouter><HR /></MemoryRouter>));
    await click('Labor Payments');
    const row = container.querySelector('tbody tr').textContent;
    expect(row).toContain('Ali');
    expect(row).toContain('400');

    await click('Add Payment');
    const modal = container.querySelector('.modal');
    const [laborer, project] = modal.querySelectorAll('select');
    await set(laborer, '3');
    await set(project, '5');
    await set(modal.querySelector('input[type="number"]'), '2');
    await set(modal.querySelector('input[type="date"]'), '2026-03-02');
    await act(async () => { modal.querySelector('.modal-footer .btn-primary').click(); });

    const post = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(post[0]).toBe('/api/hr/labor-payments');
    expect(JSON.parse(post[1].body)).toEqual({ laborer_id: 3, project_id: 5, payment_date: '2026-03-02', days_worked: 2, daily_rate: 200 });
  });
});
