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

  describe('cancelling a transfer', () => {
    const reasonDialog = () => container.querySelector('[role="dialog"]');
    const type = async (value) => { await act(async () => {
      const input = reasonDialog().querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true }));
    }); };

    test('needs a reason, keeps the dialog on a refusal, then reports', async () => {
      api['PUT /warehouses/transfers/9/cancel'] = { error_code: 'transfer_already_processed', error_params: {} };
      await open('?tab=transfers');
      await click(buttons('Cancel transfer')[0]);
      await click(reasonDialog().querySelector('[type="submit"]'));
      expect(sent('PUT /warehouses/transfers/9/cancel')).toEqual([]);
      await type(' no truck '); await click(reasonDialog().querySelector('[type="submit"]'));
      expect(reasonDialog().textContent).toContain('already been processed');
      delete api['PUT /warehouses/transfers/9/cancel'];
      await click(reasonDialog().querySelector('[type="submit"]'));
      expect(sent('PUT /warehouses/transfers/9/cancel')).toEqual([{ reason: 'no truck' }, { reason: 'no truck' }]);
      expect(reasonDialog()).toBeNull(); expect(container.textContent).toContain('Transfer #9 cancelled.');
    });

    test('is offered like completing: not without the grant, not for the other project, not once decided', async () => {
      await open('?tab=transfers', session(['warehouses:view', 'warehouses:edit']));
      expect(buttons('Cancel transfer')).toEqual([]);
      act(() => root.unmount()); root = createRoot(container);
      await open('?tab=transfers', session(KEEPER, 5));
      expect(buttons('Cancel transfer')).toEqual([]);
      act(() => root.unmount()); root = createRoot(container);
      api['GET /warehouses/transfers'] = [{ ...TRANSFER, status: 'cancelled', cancel_reason: 'no truck', cancelled_at: '2026-01-03T00:00:00Z' }];
      await open('?tab=transfers');
      expect([...buttons('Cancel transfer'), ...buttons('Complete')]).toEqual([]);
      expect(container.textContent).toContain('Reason: no truck');
    });
  });

  describe('lots and unit conversions', () => {
    const STOCK = ['inventory:view', 'inventory:create', 'inventory:edit', 'items:view'];
    const LOT = { lot_id: 21, lot_number: 'L-21', material_id: 7, material_code: 'CEM', material_name_en: 'Cement', unit: 'bag', warehouse_id: 3, warehouse_name: 'Main store', project_id: null,
      physical: 12, quarantined: 2, available: 10, status: 'active', received_date: '2026-01-02T00:00:00Z', expiry_date: '2020-01-02T00:00:00Z' };
    const BAG = { id: 31, material_id: 7, material_code: 'CEM', material_name_en: 'Cement', from_unit: 'bag', to_unit: 'kg', factor: '50.000000', notes: null };
    beforeEach(() => { Object.assign(api, { 'GET /inventory/lots': [LOT], 'GET /inventory/lots/expiring': [{ ...LOT, days_to_expiry: 4 }], 'GET /inventory/conversions': [BAG], 'GET /items': [{ id: 7, code: 'CEM', name_en: 'Cement', unit: 'bag' }] }); });
    const dialogButton = () => document.querySelector('[role="dialog"] .modal-footer button:last-child');
    const lastQuery = (path) => new URL([...global.fetch.mock.calls].map(([url]) => String(url)).filter((url) => url.split('?')[0].endsWith(path)).pop(), 'http://x').searchParams;

    test('the tabs need the inventory grant', async () => {
      await open();
      expect([...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['Warehouses', 'Transfers']);
      await open('?tab=lots', session(['warehouses:view', 'inventory:view']));
      expect(calls.some(([key]) => key === 'GET /inventory/lots')).toBe(false);
    });

    test('a lot past its date shows as expired; blocking asks first; a reader gets no buttons', async () => {
      await open('?tab=lots', session([...KEEPER, ...STOCK]));
      expect(container.querySelector('.badge').textContent).toBe('Expired');
      expect(container.textContent).toContain('In stock: 12 bag'); expect(container.textContent).toContain('Waiting for inspection: 2 bag');
      await click(buttons('Block')[0]);
      expect(sent('PUT /inventory/lots/21/status')).toEqual([]);
      await click(dialogButton());
      expect(sent('PUT /inventory/lots/21/status')).toEqual([{ status: 'blocked' }]);
      expect(container.textContent).toContain('Lot L-21 is blocked.');
      act(() => root.unmount()); root = createRoot(container);
      await open('?tab=lots', session(['warehouses:view', 'inventory:view']));
      expect([...buttons('Block'), ...buttons('New lot')]).toEqual([]);
    });

    test('expiring soon asks for the chosen period', async () => {
      await open('?tab=lots', session([...KEEPER, ...STOCK]));
      await fill(field('Show'), 'expiring'); await fill(field('Expires within'), '60'); await fill(field('Warehouse'), '3');
      expect(Object.fromEntries(lastQuery('/inventory/lots/expiring'))).toMatchObject({ within_days: '60', warehouse_id: '3' });
      expect(container.textContent).toContain('Days left: 4');
    });

    test('creates a lot for a chosen material and then lists the empty lots', async () => {
      await open('?tab=lots&new=1', session([...KEEPER, ...STOCK]));
      await fill(field('Warehouse'), '3'); await fill(field('Lot number'), ' L-9 '); await fill(field('Expiry date'), '2030-01-10');
      await send();
      expect(sent('POST /inventory/lots')).toEqual([]); expect(container.textContent).toContain('Choose a material.');
      await act(async () => field('Material').focus()); await flush();
      await click(container.querySelector('[role="option"]'));
      await send();
      expect(sent('POST /inventory/lots')).toEqual([{ warehouse_id: 3, material_id: 7, lot_number: 'L-9', expiry_date: '2030-01-10' }]);
      expect(container.textContent).toContain('Lot L-9 saved.');
      expect(lastQuery('/inventory/lots').get('include_empty')).toBe('true');
    });

    test('adds and edits a conversion; deleting needs its own grant and a confirmation', async () => {
      await open('?tab=conversions', session([...KEEPER, ...STOCK]));
      expect(container.textContent).toContain('1 bag = 50 kg'); expect(buttons('Delete')).toEqual([]);
      await click(buttons('Edit')[0]);
      await fill(field('One bag equals'), '49.5'); await send();
      expect(sent('PUT /inventory/conversions/31')).toEqual([{ from_unit: 'bag', to_unit: 'kg', factor: 49.5, notes: '' }]);
      expect(container.textContent).toContain('Conversion saved.');
      api['POST /inventory/conversions'] = { error_code: 'unit_conversion_exists', error_params: {} };
      await click(buttons('New conversion')[0]);
      await fill(field('From unit'), 'box'); await fill(field('To unit'), 'piece'); await fill(field('One box equals'), '12'); await send();
      expect(sent('POST /inventory/conversions')).toEqual([{ from_unit: 'box', to_unit: 'piece', factor: 12, notes: '', material_id: null }]);
      expect(container.querySelector('[role="alert"]').textContent).toBe('This conversion is already in the list.');
      act(() => root.unmount()); root = createRoot(container);
      await open('?tab=conversions', session([...KEEPER, ...STOCK, 'inventory:delete']));
      await click(buttons('Delete')[0]);
      expect(sent('DELETE /inventory/conversions/31')).toEqual([]);
      await click(dialogButton());
      expect(sent('DELETE /inventory/conversions/31')).toHaveLength(1);
    });

    test('converts a quantity, and says when no conversion links the units', async () => {
      api['GET /inventory/conversions/convert'] = { quantity: 2, from: 'bag', to: 'kg', result: 100 };
      await open('?tab=conversions', session(['warehouses:view', 'inventory:view']));
      await fill(field('Quantity'), '2'); await fill(field('From unit'), 'bag'); await fill(field('To unit'), 'kg'); await send();
      expect(container.querySelector('.stock-result').textContent).toBe('2 bag = 100 kg');
      api['GET /inventory/conversions/convert'] = { error_code: 'unit_conversion_missing', error_params: {} };
      await send();
      expect(container.querySelector('[role="alert"]').textContent).toBe('No conversion links these two units.');
    });
  });
});
