// Sections of project pages that are reached by address: one record opened by a link, incidents in one place, and the
// day's site summary, which needs the network.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import HSE from './HSE';
import QHSE from './QHSE';
import SiteManagement from './SiteManagement';
import WorkOrders from './WorkOrders';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key }) }));
jest.mock('../services/siteReportQueue', () => ({
  currentQueueOwnerId: () => null, notifySiteReportQueueChanged: jest.fn(),
  siteReportQueueStore: { list: jest.fn().mockResolvedValue([]) }, syncQueuedSiteReports: jest.fn().mockResolvedValue({ synced: 0 }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('project sections by address', () => {
  let container; let root; let previousFetch; let address; let rows;
  const Address = () => { const { pathname, search } = useLocation(); address = pathname + search; return null; };
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const open = async (path, grants = ['*:*']) => {
    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'x', policy_permissions: grants.map((grant) => { const [module, action] = grant.split(':'); return { module, action, project_id: null }; }) }));
    await act(async () => { root.render(<MemoryRouter initialEntries={[path]}><Address /><Routes>
      <Route path="/projects/:id/qhse" element={<QHSE />} /><Route path="/projects/:id/hse" element={<HSE />} />
      <Route path="/projects/:id/site" element={<SiteManagement />} /><Route path="/projects/:id/work-orders" element={<WorkOrders />} />
    </Routes></MemoryRouter>); });
    await flush();
  };
  const button = (text) => [...container.querySelectorAll('button')].find((node) => node.textContent.includes(text));
  const type = (node, value) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  });
  beforeEach(() => {
    rows = {}; previousFetch = global.fetch;
    global.fetch = jest.fn(async (url) => {
      const path = String(url).split('/api')[1].split('?')[0];
      return new Response(JSON.stringify({ success: true, data: rows[path] || [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; localStorage.clear(); jest.restoreAllMocks(); });

  test('a link to one work order opens its details', async () => {
    rows['/work-orders/project/7'] = [{ id: 3, title: 'Slab', status: 'planned' }, { id: 4, title: 'Walls', status: 'planned' }];
    await open('/projects/7/work-orders?item=4');
    expect(container.querySelector('[data-item-id="4"]').textContent).toContain('workorders.system.collapse');
    expect(container.querySelector('[data-item-id="3"]').textContent).toContain('workorders.system.details');
  });

  test('incidents of the quality page open on the HSE page for whoever may open it, and stay for the others', async () => {
    await open('/projects/7/qhse?tab=incidents&item=9');
    expect(address).toBe('/projects/7/hse?tab=incidents&item=9');
    act(() => root.unmount()); root = createRoot(container);
    rows['/qhse/incidents'] = [{ id: 9, description: 'Fall', severity: 'minor', status: 'open' }];
    await open('/projects/7/qhse?tab=incidents&item=9', ['qhse:view']);
    expect(address).toBe('/projects/7/qhse?tab=incidents&item=9');
    expect(container.querySelector('tr[data-item-id="9"]')).not.toBeNull();
  });

  test('the HSE incident records what the quality page could: date, type and corrective action', async () => {
    rows['/hse/incidents'] = [{ id: 1, description: 'Slip', severity: 'minor', status: 'open', injured_party: 'Mason', corrective_action: 'Clean floor' }];
    await open('/projects/7/hse?tab=incidents');
    expect(container.querySelector('tr[data-item-id="1"]').textContent).toContain('Mason');
    expect(container.querySelector('tr[data-item-id="1"]').textContent).toContain('Clean floor');
    await act(async () => { button('hse.system.reportIncident').click(); });
    await type(container.querySelector('form textarea'), 'Fell from ladder');
    await type(container.querySelector('form input[type="date"]'), '2026-12-01');
    await type(container.querySelector('input[placeholder="hse.system.incidentType"]'), 'fall');
    await type(container.querySelector('input[placeholder="hse.system.correctiveAction"]'), 'New ladder');
    await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    const [, request] = global.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(request.body)).toMatchObject({ project_id: 7, description: 'Fell from ladder', incident_date: '2026-12-01', incident_type: 'fall', corrective_action: 'New ladder' });
  });

  test('the Site page keeps the open section when the connection drops', async () => {
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await open('/projects/7/site');
    expect(address).toBe('/projects/7/site?tab=today');
    online.mockReturnValue(false);
    await open('/projects/7/site');
    expect(address).toBe('/projects/7/site?tab=today');
  });

  test('the day summary that cannot load leads to the daily reports, which work offline', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await open('/projects/7/site?tab=today');
    await act(async () => { container.querySelector('a[href="/projects/7/site?tab=reports"]').click(); });
    await flush();
    expect(address).toBe('/projects/7/site?tab=reports');
    expect(button('File Today') || button('site.system.')).toBeTruthy();
  });
});
