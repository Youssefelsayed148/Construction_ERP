// Locations as a tree that can be edited, and the review of measured quantities (project page and My Work).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LocationDashboard from './LocationDashboard';
import QuantityReview from './QuantityReview';
import QuantitiesWaiting from './mywork/QuantitiesWaiting';
import { branchIds, orderedTree, pickable } from '../utils/locationTree';

jest.mock('../hooks/useLocale', () => { const t = (key) => key; return { useLocale: () => ({ locale: 'en', dir: 'ltr', t }) }; });
global.IS_REACT_ACT_ENVIRONMENT = true;

const PLACES = [
  { id: 3, parent_id: 2, code: 'F1', name: 'First floor', location_type_code: 'floor', is_active: false },
  { id: 1, parent_id: null, code: 'ROOT', name: 'Tower', location_type_code: 'site' },
  { id: 2, parent_id: 1, code: 'B1', name: 'Block one', name_en: 'Block one', location_type_code: 'building', sort_order: 4 },
];

describe('location tree', () => {
  test('orders children under their parent and never hides one whose parent is missing', () => {
    expect(orderedTree(PLACES).map((row) => [row.id, row.depth])).toEqual([[1, 0], [2, 1], [3, 2]]);
    expect(orderedTree([PLACES[0]]).map((row) => [row.id, row.depth])).toEqual([[3, 0]]);
    expect([...branchIds(PLACES, 2)].sort()).toEqual([2, 3]);
    expect(pickable(PLACES).map((row) => row.id)).toEqual([1, 2]);
    expect(pickable(PLACES, '3')).toHaveLength(3);
  });
});

describe('screens', () => {
  let container; let root; let previousFetch; let calls; let answer;
  const session = (grants) => ({ id: 9, role: 'x', policy_permissions: grants.map((entry) => { const [module, action, project] = entry.split(':'); return { module, action, project_id: project ? Number(project) : null }; }) });
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const open = async (element, grants) => {
    localStorage.setItem('user', JSON.stringify(session(grants)));
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/x']}><Routes><Route path="/projects/:id/x" element={element} /></Routes></MemoryRouter>); });
    await flush();
  };
  const button = (text, within = container) => [...within.querySelectorAll('button')].find((node) => node.textContent.includes(text));
  const click = async (node) => { await act(async () => { node.click(); }); await flush(); };
  const type = (id, value) => act(async () => {
    const node = document.getElementById(id);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const save = async () => { await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush(); };
  beforeEach(() => {
    calls = []; answer = () => ({ data: [] }); previousFetch = global.fetch;
    global.fetch = jest.fn(async (url, options = {}) => {
      const path = String(url).split('/api')[1]; const method = options.method || 'GET';
      if (method !== 'GET') calls.push([method, path, options.body ? JSON.parse(options.body) : undefined]);
      const { status = 200, headers = {}, ...body } = answer(path, method) || { data: [] };
      return new Response(JSON.stringify({ success: status < 400, ...body }), { status, headers: { 'Content-Type': 'application/json', ...headers } });
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; localStorage.clear(); });

  const places = (path, method) => (method === 'GET' && path.startsWith('/locations/project/7') ? { data: PLACES } : { data: { id: 5 } });

  test('a place is added inside the selected one', async () => {
    answer = places;
    await open(<LocationDashboard />, ['locations:view', 'locations:create']);
    expect(button('locations.deactivate')).toBeUndefined();
    await click(button('Block one'));
    await click(button('locations.addInside'));
    await save();
    expect(calls).toEqual([]);
    expect(container.querySelector('#location-code-error')).not.toBeNull();
    await type('location-code', ' F2 '); await type('location-name_en', 'Second floor'); await type('location-name_ar', 'الثاني');
    await save();
    expect(calls).toEqual([['POST', '/locations', { project_id: 7, location_type_code: 'floor', parent_id: 2, code: 'F2', name: 'Second floor', name_en: 'Second floor', name_ar: 'الثاني', sort_order: 0 }]]);
    expect(container.querySelector('form')).toBeNull();
  });

  test('a place cannot be moved under its own branch, and a refused save keeps the window with the reason', async () => {
    answer = (path, method) => (method === 'PUT' ? { status: 409, error: 'x', error_code: 'location_code_exists' } : places(path, method));
    await open(<LocationDashboard />, ['locations:view', 'locations:edit']);
    await click(button('Block one'));
    await click(button('common.edit'));
    expect([...document.getElementById('location-parent_id').options].map((option) => option.value)).toEqual(['', '1']);
    await save();
    expect(calls[0]).toEqual(['PUT', '/locations/2', { name: 'Block one', name_en: 'Block one', name_ar: '', sort_order: 4, code: 'B1', parent_id: 1 }]);
    expect(container.querySelector('form [role="alert"]').textContent).toBe('errors.location_code_exists');
  });

  test('the root offers no delete; another place asks first; a viewer has no buttons', async () => {
    answer = places;
    await open(<LocationDashboard />, ['locations:view', 'locations:edit', 'locations:delete']);
    expect(button('common.delete')).toBeUndefined();
    await click(button('Block one'));
    await click(button('common.delete'));
    expect(calls).toEqual([]);
    await click(button('common.delete', container.querySelector('[role="dialog"]')));
    expect(calls).toEqual([['DELETE', '/locations/2', undefined]]);
    act(() => root.unmount()); root = createRoot(container);
    await open(<LocationDashboard />, ['locations:view']);
    expect(['locations.add', 'common.edit', 'common.delete', 'locations.deactivate'].map((text) => button(text))).toEqual([undefined, undefined, undefined, undefined]);
  });

  const measured = (id, extra = {}) => ({ id, project_id: 7, project_name: 'Tower', boq_item_code: 'C1', boq_item_description: 'Concrete', quantity: '5.000', boq_unit: 'm3', location_name: 'Slab', measured_date: '2026-10-01', measured_by: 4, measured_by_name: 'Site Person', source_type: 'daily_report', approval_state: 'pending', ...extra });
  const row = (id) => container.querySelector(`tr[data-item-id="${id}"]`);

  test('waiting quantities are listed first and approved; one\'s own and a work order\'s are not decided here', async () => {
    const seen = [];
    answer = (path, method) => { if (method === 'GET') seen.push(path); return { data: method === 'GET' ? [measured(1), measured(2, { measured_by: 9 }), measured(3, { source_type: 'work_completion', work_order_id: 12 })] : {} }; };
    await open(<QuantityReview />, ['quantities:view', 'quantities:approve']);
    expect(seen[0]).toContain('project_id=7'); expect(seen[0]).toContain('state=pending');
    expect(row(1).textContent).toContain('Site Person');
    expect(row(2).querySelectorAll('button')).toHaveLength(0); expect(row(2).textContent).toContain('site.quantities.own');
    expect(row(3).querySelector('a').getAttribute('href')).toBe('/projects/7/work-orders?item=12');
    await click(button('site.quantities.approve', row(1)));
    expect(calls).toEqual([['POST', '/quantities/measurements/1/review', { state: 'approved' }]]);
    await click(button('site.quantities.reject', row(1)));
    expect(calls).toHaveLength(1);
    await click(button('site.quantities.reject', container.querySelector('[role="dialog"]')));
    expect(calls[1][2]).toEqual({ state: 'rejected' });
  });

  test('a viewer reads the list without buttons; a failure offers a retry', async () => {
    answer = () => ({ data: [measured(1)] });
    await open(<QuantityReview />, ['quantities:view']);
    expect(row(1)).not.toBeNull(); expect(button('site.quantities.approve')).toBeUndefined();
    act(() => root.unmount()); root = createRoot(container);
    answer = () => ({ status: 500, error: 'x', error_code: 'internal_error' });
    await open(<QuantityReview />, ['quantities:view']);
    expect(button('common.states.retry')).toBeTruthy();
  });

  test('My Work counts the waiting quantities of the projects one may approve on, and asks nothing for others', async () => {
    answer = () => ({ data: [measured(1), measured(2), measured(3, { project_id: 8, project_name: 'Other' })] });
    const onCount = jest.fn();
    await open(<QuantitiesWaiting user={session(['quantities:view', 'quantities:approve:7'])} onCount={onCount} />, []);
    expect([...container.querySelectorAll('.work-row-title a')].map((link) => link.getAttribute('href'))).toEqual(['/projects/7/quantities']);
    expect(onCount).toHaveBeenLastCalledWith(2);
    act(() => root.unmount()); root = createRoot(container); global.fetch.mockClear();
    await open(<QuantitiesWaiting user={session(['quantities:view'])} />, []);
    expect(global.fetch).not.toHaveBeenCalled();
    expect(container.textContent).toBe('');
  });
});
