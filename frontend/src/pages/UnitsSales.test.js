import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import UnitsSales from './UnitsSales';
import { signInAs } from '../testUtils/session';

jest.mock('react-router-dom', () => ({ useParams: () => ({ id: '5' }) }));
jest.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: require('../testUtils/systemText').systemText }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

const ok = (body) => ({ ok: true, json: async () => body });

describe('Units screen reservation', () => {
  let container; let root;
  beforeEach(() => {
    signInAs();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') return Promise.resolve(ok({ success: true }));
      if (url.includes('/clients?')) return Promise.resolve(ok({ success: true, data: [{ id: 9, code: 'CLI-0009', name_en: 'Buyer' }] }));
      if (url.includes('/buildings/2/units')) return Promise.resolve(ok({ success: true, data: [{ id: 7, code: 'A-101', status: 'available', client_id: null }] }));
      if (url.includes('/sales/buildings?')) return Promise.resolve(ok({ success: true, data: [{ id: 2, code: 'A', name: 'Block A' }] }));
      return Promise.resolve(ok({ success: true, data: {} }));
    });
  });
  afterEach(() => { window.localStorage.clear();
    act(() => root.unmount());
    container.remove();
    delete global.fetch;
  });

  test('reserving asks for a client and posts it with the status', async () => {
    await act(async () => root.render(<UnitsSales />));
    await act(async () => { [...container.querySelectorAll('button')].find((b) => b.textContent === '→ Reserved').click(); });
    expect(global.fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);

    const modal = container.querySelector('.modal');
    expect(modal.textContent).toContain('Reserve unit A-101');
    await act(async () => {
      const select = modal.querySelector('select');
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, '9');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => { modal.querySelector('button[type="submit"]').click(); });

    const post = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(post[0]).toBe('/api/sales/units/7/status');
    expect(JSON.parse(post[1].body)).toEqual({ status: 'reserved', client_id: 9 });
    expect(container.querySelector('.modal')).toBe(null);
  });
});
