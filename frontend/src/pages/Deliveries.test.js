import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../i18n/LocaleContext';
import Deliveries from './Deliveries';

global.IS_REACT_ACT_ENVIRONMENT = true;

const ORDER = { id: 9, order_number: 'PO-9', status: 'partially_delivered', project_id: 5, needed_by: null, supplier_name_en: 'Nile Cement', supplier_name_ar: 'أسمنت النيل',
  lines: [{ id: 31, material_name_en: 'Cement', material_name_ar: 'أسمنت', description: '50 kg bags', unit: 'bag', ordered_quantity: '10', delivered_quantity: '4', remaining_quantity: '6' }] };
const RECEIVING = { purchase_orders: [ORDER], warehouses: [{ id: 2, name: 'Site store', project_id: 5 }],
  deliveries: [{ id: 1, delivery_number: 'DLV-1', order_number: 'PO-9', delivery_date: '2026-12-01', status: 'received', warehouse_name: 'Site store', supplier_name_en: 'Nile Cement' }] };
const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('Deliveries', () => {
  let container; let root; let previousFetch; let routes; let path;
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const render = async (locale = 'en') => {
    await act(async () => root.render(<MemoryRouter initialEntries={[path]}><LocaleProvider initialLocale={locale}><Deliveries /></LocaleProvider></MemoryRouter>));
    await flush();
  };
  const change = (element, value) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, value);
    element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const choose = async (id = '5') => { await change(container.querySelector('select'), id); await flush(); };
  const submitButton = () => container.querySelector('form button');
  const posts = () => window.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
  const fill = async () => { await change(container.querySelector('input[type="number"]'), '3'); await change(container.querySelector('form select'), '2'); };

  beforeEach(() => {
    localStorage.clear(); previousFetch = window.fetch; path = '/deliveries';
    routes = {
      projects: async () => reply({ success: true, data: [{ id: 5, code: 'P5', name_en: 'Tower', name_ar: 'البرج' }, { id: 6, code: 'P6', name_en: 'Villa' }] }),
      receiving: async () => reply({ success: true, data: RECEIVING }, 200, { 'X-Total-Count': '1' }),
      record: async () => reply({ success: true, data: { id: 2, delivery_number: 'DLV-2' } }, 201),
    };
    window.fetch = jest.fn(async (url, options = {}) => (options.method === 'POST' ? routes.record() : String(url).includes('/deliveries/receiving') ? routes.receiving(String(url)) : routes.projects()));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); window.fetch = previousFetch; localStorage.clear(); });

  test('shows the open orders and recent deliveries of the chosen project', async () => {
    await render();
    expect(container.textContent).toContain('Choose a project');
    await choose();
    for (const text of ['PO-9', 'Nile Cement', 'Cement', '50 kg bags', 'Partially delivered', 'DLV-1', 'Received']) expect(container.textContent).toContain(text);
    expect(submitButton().disabled).toBe(true);
  });

  test('records the entered quantities once, then reloads', async () => {
    let finish; routes.record = () => new Promise((resolve) => { finish = () => resolve(reply({ success: true, data: { id: 2, delivery_number: 'DLV-2' } }, 201)); });
    await render(); await choose(); await fill();
    expect(submitButton().disabled).toBe(false);
    await act(async () => submitButton().click());
    expect(submitButton().disabled).toBe(true);
    await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(posts()[0][1].body)).toMatchObject({ purchase_order_id: 9, warehouse_id: 2, lines: [{ purchase_order_line_id: 31, quantity: 3 }] });
    await act(async () => finish()); await flush();
    expect(container.querySelector('.alert-success').textContent).toContain('DLV-2');
    expect(container.querySelector('input[type="number"]').value).toBe('');
    expect(window.fetch.mock.calls.filter(([url]) => String(url).includes('/receiving'))).toHaveLength(2);
  });

  test('a refused delivery shows a localized message and keeps what was typed', async () => {
    routes.record = async () => reply({ success: false, error: 'raw server text', error_code: 'amount_exceeds_limit' }, 400);
    await render(); await choose(); await fill();
    await act(async () => submitButton().click()); await flush();
    expect(container.querySelector('[role="alert"]').textContent).toBe('The amount or quantity exceeds the permitted limit.');
    expect(container.querySelector('input[type="number"]').value).toBe('3');
  });

  test('load failure offers a retry; empty lists say so', async () => {
    routes.receiving = async () => reply({ success: false, error: 'x', error_code: 'internal_error' }, 500);
    await render(); await choose();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    routes.receiving = async () => reply({ success: true, data: { purchase_orders: [], warehouses: [], deliveries: [] } });
    await act(async () => container.querySelector('[role="alert"] button').click()); await flush();
    expect(container.textContent).toContain('No open purchase orders for this project.');
    expect(container.textContent).toContain('No deliveries recorded for this project yet.');
  });

  test('a slow answer for the previous project never replaces the current one', async () => {
    let slow; routes.receiving = (url) => (url.includes('project_id=5') ? new Promise((resolve) => { slow = () => resolve(reply({ success: true, data: RECEIVING })); })
      : Promise.resolve(reply({ success: true, data: { purchase_orders: [], warehouses: [], deliveries: [] } })));
    await render(); await choose('5'); await choose('6');
    await act(async () => slow()); await flush();
    expect(container.textContent).not.toContain('PO-9');
  });

  test('opens the project of the link, else the only one, else the one used last on this device', async () => {
    path = '/deliveries?project=5';
    await render(); await flush();
    expect(container.querySelector('tr[data-item-id="1"]').textContent).toContain('DLV-1');
    expect(localStorage.getItem('deliveriesProject')).toBe('5');
    act(() => root.unmount()); root = createRoot(container); path = '/deliveries';
    await render(); await flush();
    expect(container.querySelector('select').value).toBe('5');
    act(() => root.unmount()); root = createRoot(container); localStorage.clear();
    routes.projects = async () => reply({ success: true, data: [{ id: 6, code: 'P6', name_en: 'Villa' }] });
    await render(); await flush();
    expect(container.querySelector('select').value).toBe('6');
  });

  test('the only warehouse is already chosen, and a disabled button says what is missing', async () => {
    await render(); await choose();
    expect(container.querySelector('form select').value).toBe('2');
    expect(container.querySelector('.form-hint').textContent).toContain('enter at least one received quantity');
    const input = container.querySelector('input[type="number"]');
    expect(input.inputMode || input.getAttribute('inputmode')).toBe('decimal');
    await change(input, '3');
    expect(submitButton().disabled).toBe(false);
    expect(container.querySelector('.form-hint')).toBeNull();
  });

  test('is Arabic in an Arabic session', async () => {
    await render('ar'); await flush(); await choose();
    for (const text of ['التوريدات', 'أسمنت النيل', 'تم التوريد جزئيًا']) expect(container.textContent).toContain(text);
    expect(container.textContent).not.toContain('⟦');
  });
});
