import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import SiteManagement from './SiteManagement';
import { siteReportQueueStore, syncQueuedSiteReports } from '../services/siteReportQueue';
import { signInAs } from '../testUtils/session';

jest.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: require('../testUtils/systemText').systemText }),
}));
jest.mock('../services/siteReportQueue', () => ({
  ...jest.requireActual('../services/siteReportQueue'),
  syncQueuedSiteReports: jest.fn(),
  siteReportQueueStore: { add: jest.fn(), list: jest.fn(), update: jest.fn(), remove: jest.fn() },
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

const page = (path) => <MemoryRouter initialEntries={[path]}><Routes><Route path="/projects/:id/site" element={<SiteManagement />} /></Routes></MemoryRouter>;
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

describe('daily site report that the server does not confirm', () => {
  let container; let root; let fail;
  beforeEach(() => {
    localStorage.setItem('token', 'test');
    localStorage.setItem('user', JSON.stringify({ ...signInAs(), id: 7 }));
    siteReportQueueStore.add.mockResolvedValue();
    siteReportQueueStore.list.mockResolvedValue([]);
    syncQueuedSiteReports.mockResolvedValue({ synced: 0 });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = jest.fn((url, options) => (options?.method === 'POST' ? fail() : Promise.resolve(ok({ success: true, data: [] }))));
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    delete global.fetch;
  });

  test.each([
    ['the connection drops', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the service is unavailable', () => Promise.resolve({ ok: false, status: 503, headers: { get: () => null }, clone: () => ({ json: async () => ({}) }), json: async () => ({}) })],
  ])('is queued on the device when %s', async (_name, failure) => {
    fail = failure;
    await act(async () => root.render(page('/projects/5/site?tab=reports')));
    await act(async () => { [...container.querySelectorAll('button')].find((b) => b.textContent.includes('File Today')).click(); });
    const summary = container.querySelector('.modal textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(summary, 'Poured slab');
      summary.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { container.querySelector('.modal-footer .btn-primary').click(); });

    expect(siteReportQueueStore.add).toHaveBeenCalledTimes(1);
    const queued = siteReportQueueStore.add.mock.calls[0][0];
    const post = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(queued.idempotencyKey).toBe(post[1].headers instanceof Headers ? post[1].headers.get('Idempotency-Key') : post[1].headers['Idempotency-Key']);
    expect(queued.payload.work_summary).toBe('Poured slab');
    expect(container.querySelector('.modal')).toBe(null);
  });
});
