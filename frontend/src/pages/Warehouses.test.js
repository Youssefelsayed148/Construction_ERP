import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import Warehouses from './Warehouses';

jest.mock('../hooks/useLocale', () => {
  const { translate } = require('../i18n/translate');
  const catalogs = { en: { inventory: require('../locales/en/inventory.json'), common: require('../locales/en/common.json'), enums: require('../locales/en/enums.json'), errors: require('../locales/en/errors.json') } };
  return { useLocale: () => ({ locale: 'en', dir: 'ltr', t: (key, params) => translate(catalogs, 'en', key, params) }) };
});
global.IS_REACT_ACT_ENVIRONMENT = true;

const session = (grants, projectId = null) => ({ id: 1, role: 'custom', policy_modules: [...new Set(grants.map((g) => g.split(':')[0]))],
  policy_permissions: grants.map((g) => ({ module: g.split(':')[0], action: g.split(':')[1], project_id: projectId })) });
const KEEPER = ['warehouses:view', 'warehouses:create', 'warehouses:edit', 'warehouses:manage', 'projects:view'];
const MAIN = { id: 3, name: 'Main store', name_en: 'Main store', name_ar: 'الرئيسي', warehouse_type: 'central', type: 'central', project_id: null, storage_capacity: '100.000' };
const SITE = { id: 4, name: 'Tower store', name_en: 'Tower store', name_ar: null, warehouse_type: 'site', type: 'site', project_id: 5, project_name: 'Tower', storage_capacity: null };
const CEMENT = { item_id: 7, item_code: 'CEM', name_en: 'Cement', unit: 'bag', quantity: '50', reserved_quantity: '10', quarantined_quantity: '0', available_quantity: '40', reorder_level: '5' };
const TRANSFER = { id: 9, status: 'draft', from_project_id: null, to_project_id: 5, from_name: 'Main store', to_name: 'Tower store', created_at: '2026-01-02T00:00:00Z', items: [{ item_id: 7, code: 'CEM', name_en: 'Cement', unit: 'bag', quantity: 60 }] };

describe('warehouses and transfers', () => {
  let container; let root; let api; let calls;
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); calls = [];
    api = { 'GET /projects': [{ id: 5, code: 'P5', name_en: 'Tower' }], 'GET /warehouses': [MAIN, SITE], 'GET /warehouses/3': { ...MAIN, stock: [CEMENT] }, 'GET /warehouses/transfers': [TRANSFER] };
    global.fetch = jest.fn(async (url, options = {}) => {
      const key = `${options.method || 'GET'} ${String(url).replace(/^.*\/api/, '').split('?')[0]}`;
      const body = options.body ? JSON.parse(options.body) : undefined;
      calls.push([key, body]);
      const answer = api[key] ?? { id: 77, ...body };
      const refused = answer.error_code;
      return { ok: !refused, status: refused ? 400 : 200, json: async () => (refused ? { success: false, error: 'raw server text', ...answer } : { success: true, data: answer }), headers: { get: () => null } };
    });
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); delete global.fetch; localStorage.clear(); });

  const flush = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
  const open = async (search = '', user = session(KEEPER)) => {
    localStorage.setItem('user', JSON.stringify(user));
    await act(async () => root.render(<MemoryRouter initialEntries={[`/warehouses${search}`]}><Warehouses /></MemoryRouter>)); await flush();
  };
  const buttons = (text) => [...container.querySelectorAll('button')].filter((b) => b.textContent.trim() === text);
  const click = async (element) => { await act(async () => element.click()); await flush(); };
  const field = (text) => {
    const label = [...container.querySelectorAll('label')].find((l) => (l.querySelector('.form-label') || l).textContent.replace(' *', '') === text);
    return label.htmlFor ? document.getElementById(label.htmlFor) : label.querySelector('input, select');
  };
  const fill = async (element, value) => {
    const proto = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
      element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };
  const send = async () => { await act(async () => container.querySelector('form.stock-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await flush(); };
  const sent = (key) => calls.filter(([name]) => name === key).map(([, body]) => body);

  test('adds a warehouse with both names, type and project', async () => {
    await open();
    expect(container.textContent).toContain('Company (all projects)');
    await click(buttons('Add warehouse')[0]);
    await fill(field('Name (English)'), ' North store '); await fill(field('Name (Arabic)'), 'الشمال');
    await fill(field('Type'), 'site'); await fill(field('Project'), '5'); await fill(field('Storage capacity'), '12.5');
    await send();
    expect(sent('POST /warehouses')).toEqual([{ name: 'North store', name_en: 'North store', name_ar: 'الشمال', warehouse_type: 'site', storage_capacity: 12.5, project_id: 5 }]);
    expect(container.querySelector('[role="status"]').textContent).toContain('North store saved');
  });

  test('an edit sends the project only when it changes, and shows a refusal in words', async () => {
    api['PUT /warehouses/4'] = { error_code: 'warehouse_project_in_use', error_params: {} };
    await open();
    await click(buttons('Edit')[1]);
    await fill(field('Name (English)'), 'Tower B'); await send();
    expect(sent('PUT /warehouses/4')[0]).not.toHaveProperty('project_id');
    expect(container.querySelector('[role="alert"]').textContent).toContain('stock history');
    await fill(field('Project'), 'company'); await send();
    expect(sent('PUT /warehouses/4')[1].project_id).toBeNull();
  });

  test('reading only: no add, edit or complete buttons', async () => {
    await open('', session(['warehouses:view', 'projects:view']));
    expect([...buttons('Add warehouse'), ...buttons('Edit')]).toEqual([]);
    expect(buttons('View stock')).toHaveLength(2);
    await click([...container.querySelectorAll('[role="tab"]')][1]);
    expect(container.textContent).toContain('Transfer #9');
    expect([...buttons('New transfer'), ...buttons('Complete')]).toEqual([]);
  });

  test('a grant for one project does not offer company warehouses', async () => {
    await open('?tab=transfers', session(KEEPER, 5));
    expect(buttons('Complete')).toEqual([]);
    await click(buttons('New transfer')[0]);
    expect([...field('From warehouse').options].map((o) => o.value)).toEqual(['', '4']);
  });

  test('sets the low-stock level from the stock view', async () => {
    await open('?item=3');
    await fill(container.querySelector('.stock-level input'), '8'); await click(buttons('Save')[0]);
    expect(sent('PUT /warehouses/3/stock/7/reorder-level')).toEqual([{ reorder_level: 8 }]);
  });

  test('a transfer offers what the source holds and refuses more than is available', async () => {
    await open('?tab=transfers&new=1');
    await fill(field('From warehouse'), '3');
    expect([...field('To warehouse').options].map((o) => o.value)).toEqual(['', '4']);
    await fill(field('To warehouse'), '4');
    await act(async () => field('Material').focus()); await flush();
    expect(container.querySelector('[role="option"]').textContent).toContain('40 bag available');
    await click(container.querySelector('[role="option"]'));
    await fill(field('Quantity (bag)'), '41'); await send();
    expect(sent('POST /warehouses/transfers')).toEqual([]);
    expect(container.querySelector('.stock-line [role="alert"]').textContent).toBe('More than the 40 bag available');
    await fill(field('Quantity (bag)'), '4.5'); await send();
    expect(sent('POST /warehouses/transfers')).toEqual([{ from_warehouse_id: 3, to_warehouse_id: 4, items: [{ item_id: 7, quantity: 4.5 }] }]);
    expect(container.textContent).toContain('Transfer #77 saved as a draft');
  });

  test('completing asks first and names the material that is short', async () => {
    api['PUT /warehouses/transfers/9/complete'] = { error_code: 'insufficient_stock', error_params: { material_id: 7, usable: 40, requested: 60 } };
    await open('?tab=transfers');
    await click(buttons('Complete')[0]);
    expect(sent('PUT /warehouses/transfers/9/complete')).toHaveLength(0);
    await click(document.querySelector('[role="dialog"] .btn-primary'));
    expect(sent('PUT /warehouses/transfers/9/complete')).toHaveLength(1);
    expect(container.querySelector('.form-error').textContent).toBe('Not enough CEM - Cement: 40 bag available, 60 bag needed.');
  });
});
