import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import StockDocuments from './StockDocuments';
import en from '../locales/en/inventory.json';
import ar from '../locales/ar/inventory.json';

jest.mock('../hooks/useLocale', () => {
  const { translate } = require('../i18n/translate');
  const catalogs = { en: { inventory: require('../locales/en/inventory.json'), common: require('../locales/en/common.json'), enums: require('../locales/en/enums.json'), errors: require('../locales/en/errors.json') } };
  return { useLocale: () => ({ locale: 'en', dir: 'ltr', t: (key, params) => translate(catalogs, 'en', key, params) }) };
});
global.IS_REACT_ACT_ENVIRONMENT = true;

// The bodies the routes accept, read from backend/src/routes/inventory.js itself.
const fs = require('fs');
const path = require('path');
const route = fs.readFileSync(path.resolve(__dirname, '../../../backend/src/routes/inventory.js'), 'utf8');
const rulesOf = (text) => Object.fromEntries([...text.matchAll(/(\w+): (Joi\.(?:number|string|array)\(\)(?:\.\w+\((?:[^()]|\([^()]*\))*\))*)/g)].map(([, key, rule]) => [key, rule]));
const LINE = rulesOf(/const lineSchema = Joi\.object\(\{([\s\S]*?)\}\);/.exec(route)[1]);
const CREATE = rulesOf(/router\.post\(`\/\$\{plural\}`[\s\S]*?Joi\.object\(\{([\s\S]*?)\}\), req\.body/.exec(route)[1]);
const UPDATE = rulesOf(/router\.put\(`\/\$\{plural\}\/:id`[\s\S]*?Joi\.object\(\{([\s\S]*?)\}\)\.min/.exec(route)[1]);
function problems(rules, body) {
  const found = Object.keys(body).filter((key) => !rules[key]).map((key) => `unknown ${key}`);
  for (const [key, rule] of Object.entries(rules)) {
    const value = body[key];
    if (value === undefined) { if (rule.includes('.required()')) found.push(`missing ${key}`); continue; }
    if (value === null) { if (!/allow\([^)]*null/.test(rule)) found.push(`null ${key}`); continue; }
    if (value === '' && !rule.includes("allow(''")) found.push(`empty ${key}`);
    if (rule.startsWith('Joi.array')) value.forEach((line) => found.push(...problems(LINE, line)));
    else if (typeof value !== (rule.startsWith('Joi.number') ? 'number' : 'string')) found.push(`type ${key}`);
    else if (rule.includes('.integer()') && !Number.isInteger(value)) found.push(`integer ${key}`);
  }
  return found;
}

const session = (grants, projectId = null) => ({ id: 1, role: 'custom', policy_modules: [...new Set(grants.map((g) => g.split(':')[0]))],
  policy_permissions: grants.map((g) => ({ module: g.split(':')[0], action: g.split(':')[1], project_id: projectId })) });
const KEEPER = ['inventory:view', 'inventory:create', 'inventory:edit', 'warehouses:view', 'items:view', 'projects:view'];
const APPROVER = ['inventory:view', 'inventory:approve', 'inventory:void', 'warehouses:view', 'projects:view'];
const CEMENT = { item_id: 7, item_code: 'CEM', name_en: 'Cement', name_ar: 'أسمنت', unit: 'bag', available_quantity: '40.000' };
const STEEL = { item_id: 8, item_code: 'STL', name_en: 'Steel', name_ar: 'حديد', unit: 'ton', available_quantity: '2.500' };
const docLine = (values) => ({ id: 91, material_id: 7, material_code: 'CEM', material_name_en: 'Cement', material_name_ar: 'أسمنت', quantity: '5.000', lot_id: null, issue_line_id: null, notes: null, ...values });
const document_ = (values) => ({ id: 30, doc_number: 'MI-00030', status: 'draft', warehouse_id: 3, warehouse_name: 'Main store', project_id: 5, document_project_id: 5, reason: 'Slab', notes: null, created_at: '2026-01-02T00:00:00Z', lines: [docLine()], ...values });

describe('stock documents', () => {
  let container; let root; let address; let api; let calls;
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    calls = [];
    api = {
      'GET /projects': [{ id: 5, code: 'P5', name_en: 'Tower' }, { id: 6, code: 'P6', name_en: 'Villa' }],
      'GET /warehouses': [{ id: 3, name: 'Main store', project_id: 5, project_name: 'Tower' }, { id: 4, name: 'Company store', project_id: null }],
      'GET /warehouses/3': { stock: [CEMENT, STEEL] },
      'GET /items': [{ id: 8, code: 'STL', name_en: 'Steel', unit: 'ton' }, { id: 9, code: 'PNT', name_en: 'Paint', unit: 'liter' }],
    };
    global.fetch = jest.fn(async (url, options = {}) => {
      const [name, query] = String(url).replace(/^.*\/api/, '').split('?');
      const key = `${options.method || 'GET'} ${name}`;
      const body = options.body ? JSON.parse(options.body) : undefined;
      calls.push([key, body, query]);
      const answer = typeof api[key] === 'function' ? api[key](body) : api[key] ?? [];
      const refused = answer.error_code;
      const payload = refused ? { success: false, error: 'raw server text', ...answer } : { success: true, data: answer };
      return { ok: !refused, status: refused ? 409 : 200, json: async () => payload, headers: { get: () => null } };
    });
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); delete global.fetch; localStorage.clear(); });

  const Address = () => { const { pathname, search } = useLocation(); address = pathname + search; return null; };
  const flush = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
  const open = async (search = '', user = session(KEEPER)) => {
    localStorage.setItem('user', JSON.stringify(user));
    await act(async () => root.render(<MemoryRouter initialEntries={[`/inventory/documents${search}`]}><Address /><StockDocuments /></MemoryRouter>)); await flush();
  };
  const button = (text) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  const click = async (element) => { await act(async () => element.click()); await flush(); };
  const field = (text, scope = container) => {
    const label = [...scope.querySelectorAll('label')].find((l) => (l.querySelector('.form-label') || l).textContent.replace(' *', '') === text);
    return label && (label.htmlFor ? document.getElementById(label.htmlFor) : label.querySelector('input, select, textarea'));
  };
  const fill = async (element, value) => {
    const proto = { SELECT: HTMLSelectElement, TEXTAREA: HTMLTextAreaElement, INPUT: HTMLInputElement }[element.tagName].prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
      element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
    await flush();
  };
  const line = (number) => container.querySelectorAll('.stock-line')[number - 1];
  const options = () => [...container.querySelectorAll('[role="option"]')];
  const pick = async (number, name) => {
    await act(async () => field('Material', line(number)).focus()); await flush();
    await click(options().find((o) => o.textContent.includes(name)));
  };
  const send = async () => { await act(async () => container.querySelector('form').requestSubmit()); await flush(); };
  const sent = (key) => calls.filter(([called]) => called === key).map(([, body]) => body);
  const texts = (selector) => [...container.querySelectorAll(selector)].map((e) => e.textContent);

  test('the route text was read', () => {
    expect(Object.keys(LINE).sort()).toEqual(['issue_line_id', 'lot_id', 'material_id', 'notes', 'quantity']);
    expect(Object.keys(CREATE).sort()).toEqual(['lines', 'notes', 'project_id', 'reason', 'warehouse_id']);
    expect(Object.keys(UPDATE).sort()).toEqual(['lines', 'notes', 'project_id', 'reason']);
    expect(problems(CREATE, { extra: 1, project_id: 'x', lines: [{ material_id: null }] })).toEqual(['unknown extra', 'missing warehouse_id', 'type project_id', 'null material_id', 'missing quantity']);
  });

  test('lists documents by type; a row opens the document and the filters go to the API', async () => {
    api['GET /inventory/issues'] = [document_({ line_count: 2 })];
    api['GET /inventory/issues/30'] = document_();
    await open('?project_id=5');
    expect(container.querySelector('[data-item-id="30"]').textContent).toMatch(/MI-00030.*Slab.*Main store.*Tower.*Draft/);
    await fill(field('Status'), 'posted');
    expect(calls.filter(([key]) => key === 'GET /inventory/issues').pop()[2]).toBe('limit=50&offset=0&status=posted&project_id=5');
    await click(container.querySelector('[data-item-id="30"] a'));
    expect(address).toBe('/inventory/documents?tab=issues&project_id=5&item=30');
    expect(container.querySelector('.stock-document').textContent).toMatch(/MI-00030.*P5 - Tower.*CEM - Cement.*5 bag/);
  });

  test('empty and failed lists say so', async () => {
    await open('?tab=returns');
    expect(container.textContent).toContain('No material returns yet.');
    api['GET /inventory/adjustments'] = { error_code: 'database_conflict' };
    await click([...container.querySelectorAll('[role="tab"]')][2]);
    expect(address).toBe('/inventory/documents?tab=adjustments');
    expect(container.querySelector('[role="alert"]').textContent).not.toContain('raw server text');
    expect(button('Retry') || button('Try again')).toBeTruthy();
  });

  test('issue: items come from the warehouse with unit and available quantity; the draft is saved, then posted after a confirmation', async () => {
    api['POST /inventory/issues'] = document_(); api['GET /inventory/issues/30'] = document_();
    api['POST /inventory/issues/30/post'] = document_({ status: 'posted' });
    api['GET /inventory/lots'] = [{ lot_id: 12, lot_number: 'L-12', available: 10, status: 'active' }];
    await open('?tab=issues&new=1');
    expect(field('Material', line(1)).disabled).toBe(true);
    await fill(field('Warehouse'), '3');
    expect(field('Issued to project').value).toBe('5');
    await act(async () => field('Material', line(1)).focus()); await flush();
    expect(options().map((o) => o.textContent)).toEqual(['CEM - Cement40 bag available', 'STL - Steel2.500 ton available']);
    await fill(field('Material', line(1)), 'cem');
    expect(options()).toHaveLength(1);
    await click(options()[0]);
    await fill(field('Quantity (bag)', line(1)), '50');
    expect(line(1).textContent).toContain('More than the 40 bag available');
    await fill(field('Quantity (bag)', line(1)), '4.5');
    await fill(field('Lot', line(1)), '12');
    await fill(field('Note', line(1)), ' first pour ');
    await click(button('Add item')); await pick(2, 'Steel'); await fill(field('Quantity (ton)', line(2)), '1');
    await click(button('Add item'));
    await click(line(3).querySelector('.stock-remove'));
    await send();
    const [body] = sent('POST /inventory/issues');
    expect(body).toEqual({ warehouse_id: 3, project_id: 5, reason: null, notes: null, lines: [
      { material_id: 7, quantity: 4.5, lot_id: 12, notes: 'first pour' }, { material_id: 8, quantity: 1, lot_id: null, notes: null }] });
    expect(problems(CREATE, body)).toEqual([]);
    expect(calls.some(([key]) => key === 'GET /items')).toBe(false);
    expect(address).toBe('/inventory/documents?tab=issues&item=30');
    expect(container.textContent).toContain('MI-00030 saved as a draft.');
    await click(button('Post'));
    expect(sent('POST /inventory/issues/30/post')).toEqual([]);
    await click(container.querySelector('.modal .btn-primary'));
    expect(sent('POST /inventory/issues/30/post')).toEqual([{}]);
    expect(container.textContent).toContain('MI-00030 posted.');
    expect(button('Post')).toBeUndefined(); expect(button('Edit')).toBeUndefined();
  });

  test('return: the lines of a posted issue keep their link, and those without a quantity are left out', async () => {
    api['GET /inventory/issues'] = [document_({ status: 'posted' })];
    api['GET /inventory/issues/30'] = document_({ status: 'posted', document_project_id: 6, lines: [docLine({ lot_id: 12, lot_number: 'L-12' }), docLine({ id: 92, material_id: 8, material_code: 'STL', material_name_en: 'Steel' })] });
    api['POST /inventory/returns'] = document_({ id: 31, doc_number: 'MR-00031' }); api['GET /inventory/returns/31'] = document_({ id: 31 });
    await open('?tab=returns&new=1');
    await fill(field('Warehouse'), '3');
    expect(calls.find(([key]) => key === 'GET /inventory/issues')[2]).toBe('warehouse_id=3&status=posted&limit=100');
    await fill([...container.querySelectorAll('select')].find((s) => s.textContent.includes('MI-00030')), '30');
    expect(container.querySelectorAll('.stock-line')).toHaveLength(2);
    expect(line(1).textContent).toMatch(/Issued: 5 bag.*From an issue · Lot L-12/);
    await fill(field('Quantity (bag)', line(1)), '2');
    await send();
    const [body] = sent('POST /inventory/returns');
    expect(body).toEqual({ warehouse_id: 3, project_id: 6, reason: null, notes: null, lines: [{ material_id: 7, quantity: 2, lot_id: null, issue_line_id: 91, notes: null }] });
    expect(problems(CREATE, body)).toEqual([]);
  });

  test('adjustment: a reason, a signed quantity, and any item of the item list', async () => {
    api['POST /inventory/adjustments'] = document_({ id: 32 }); api['GET /inventory/adjustments/32'] = document_({ id: 32, doc_number: 'SA-00032', lines: [docLine({ quantity: '-1.000' })] });
    await open('?tab=adjustments&new=1');
    expect(field('Reason').required).toBe(true);
    await fill(field('Warehouse'), '3'); await fill(field('Reason'), 'Count');
    await pick(1, 'Paint');
    expect(line(1).textContent).toContain('Available: 0 liter');
    await fill(field('Quantity (liter)', line(1)), '3');
    await click(button('Add item')); await pick(2, 'Steel');
    await fill(field('Correction', line(2)), 'remove'); await fill(field('Quantity (ton)', line(2)), '1');
    await fill(field('Issued to project') || field('Project'), '');
    await send();
    const [body] = sent('POST /inventory/adjustments');
    expect(body).toEqual({ warehouse_id: 3, project_id: null, reason: 'Count', notes: null, lines: [
      { material_id: 9, quantity: 3, lot_id: null, notes: null }, { material_id: 8, quantity: -1, lot_id: null, notes: null }] });
    expect(problems(CREATE, body)).toEqual([]);
    // The storekeeper prepares an adjustment; posting it needs the approve grant.
    expect(button('Post')).toBeUndefined();
    expect(container.textContent).toContain('Waiting to be posted');
  });

  test('editing a draft sends no warehouse, and the project only when it changes', async () => {
    api['GET /inventory/issues/30'] = document_({ document_project_id: null });
    api['PUT /inventory/issues/30'] = document_();
    await open('?tab=issues&item=30');
    await click(button('Edit'));
    await fill(field('Quantity (bag)', line(1)), '6'); await send();
    await click(button('Edit'));
    await fill(field('Issued to project'), '6'); await send();
    const [same, moved] = sent('PUT /inventory/issues/30');
    expect(same).toEqual({ reason: 'Slab', notes: '', lines: [{ material_id: 7, quantity: 6, lot_id: null, notes: null }] });
    expect(moved.project_id).toBe(6);
    expect([...problems(UPDATE, same), ...problems(UPDATE, moved)]).toEqual([]);
  });

  test('refusals show next to their line, when saving and when posting', async () => {
    api['POST /inventory/issues'] = { error_code: 'lot_scope_mismatch', error_params: { line: 2 } };
    await open('?tab=issues&new=1');
    await fill(field('Warehouse'), '3'); await pick(1, 'Cement');
    await send();
    expect(line(1).querySelector('[role="alert"]').textContent).toBe('Enter a quantity greater than zero.');
    expect(sent('POST /inventory/issues')).toEqual([]);
    await fill(field('Quantity (bag)', line(1)), '1');
    await click(button('Add item')); await pick(2, 'Steel'); await fill(field('Quantity (ton)', line(2)), '1'); await send();
    expect(line(1).querySelector('[role="alert"]')).toBeNull();
    expect(line(2).querySelector('[role="alert"]').textContent).toBe('This lot belongs to another warehouse or material.');
    api['POST /inventory/issues'] = { error_code: 'validation_error', error_params: { field: 'lines.0.quantity' } };
    await send();
    expect(line(1).querySelector('[role="alert"]')).not.toBeNull(); expect(line(2).querySelector('[role="alert"]')).toBeNull();
  });

  test('a posting refused for stock marks the line that is short', async () => {
    api['GET /inventory/issues/30'] = document_({ lines: [docLine(), docLine({ id: 92, material_id: 8, material_code: 'STL', material_name_en: 'Steel', quantity: '9.000' })] });
    api['POST /inventory/issues/30/post'] = { error_code: 'insufficient_stock', error_params: {} };
    await open('?tab=issues&item=30');
    await click(button('Post')); await click(container.querySelector('.modal .btn-primary'));
    expect(texts('.stock-line-refused .form-error')).toEqual(['There is not enough usable stock for this request.']);
    expect(container.querySelector('.stock-line-refused').textContent).toContain('Steel');
  });

  test('buttons follow the grants of each route', async () => {
    const buttons = () => ['Post', 'Edit', 'Void'].filter((name) => button(name) || button(`${name}`) || (name === 'Void' && button(en.documents.void)));
    const see = async (type, doc, user) => {
      api[`GET /inventory/${type}/30`] = document_(doc);
      act(() => root.unmount()); root = createRoot(container);
      await open(`?tab=${type}&item=30`, user);
      return buttons();
    };
    expect(await see('issues', {}, session(KEEPER))).toEqual(['Post', 'Edit']);
    expect(await see('adjustments', {}, session(KEEPER))).toEqual(['Edit']);
    expect(await see('adjustments', {}, session(APPROVER))).toEqual(['Post', 'Void']);
    expect(await see('issues', {}, session(APPROVER))).toEqual(['Void']);
    expect(await see('issues', { status: 'posted' }, session(APPROVER))).toEqual(['Void']);
    expect(await see('returns', { status: 'posted' }, session(APPROVER))).toEqual([]);
    expect(await see('issues', { status: 'void' }, session([...KEEPER, ...APPROVER]))).toEqual([]);
    expect(await see('issues', { project_id: 6 }, session(KEEPER, 5))).toEqual([]);
  });

  test('without the create grant there is no form; with a project grant only its warehouses and projects are offered', async () => {
    await open('?new=1', session(APPROVER));
    expect(container.querySelector('form')).toBeNull(); expect(button('Issue material')).toBeUndefined();
    act(() => root.unmount()); root = createRoot(container);
    await open('?new=1', session(KEEPER, 5));
    expect([...field('Warehouse').options].map((o) => o.textContent)).toEqual(['Select', 'Main store · Tower']);
    expect([...field('Issued to project').options].map((o) => o.textContent)).toEqual(['No project', 'P5 - Tower']);
  });

  test('a void asks for its reason', async () => {
    api['GET /inventory/issues/30'] = document_({ status: 'posted' }); api['POST /inventory/issues/30/void'] = document_({ status: 'void', void_reason: 'Wrong' });
    await open('?tab=issues&item=30', session(APPROVER));
    await click(button(en.documents.void));
    await fill(container.querySelector('.modal textarea, .modal input'), 'Wrong');
    await act(async () => container.querySelector('form.modal').requestSubmit()); await flush();
    expect(sent('POST /inventory/issues/30/void')).toEqual([{ reason: 'Wrong' }]);
    expect(container.textContent).toContain('MI-00030 voided.');
  });

  test('typed lines are kept until the user agrees to leave', async () => {
    await open('?tab=issues&new=1');
    await fill(field('Reason'), 'Slab');
    await click([...container.querySelectorAll('[role="tab"]')][1]);
    expect(address).toBe('/inventory/documents?tab=issues&new=1');
    await click(button('Leave'));
    expect(address).toBe('/inventory/documents?tab=returns');
  });

  test('both languages carry the same texts', () => {
    const keys = (value, at = '') => (typeof value === 'string' ? [at] : Object.entries(value).flatMap(([key, child]) => keys(child, `${at}.${key}`)));
    expect(keys(ar.documents)).toEqual(keys(en.documents));
  });
});
