import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import GuaranteesInsurances from './GuaranteesInsurances';
import { signInAs } from '../../testUtils/session';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key, options) => (options?.days ? `${key} ${options.days}` : key) }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

const guarantee = (id, days, status = 'active') => ({ id, guarantee_number: `GTE-${id}`, guarantee_type: 'performance', amount: '1000.00', currency: 'EGP', expires_on: '2027-01-05T00:00:00.000Z', days_to_expiry: days, status });

describe('guarantees and insurances of a project', () => {
  let container; let root; let previousFetch; let rows; let refuse;
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const open = async (address = '/x') => {
    await act(async () => { root.render(<MemoryRouter initialEntries={[address]}><GuaranteesInsurances projectId="7" /></MemoryRouter>); });
    await flush();
  };
  const button = (text, scope = container) => [...scope.querySelectorAll('button')].find((node) => node.textContent.includes(text));
  const click = async (node) => { await act(async () => { node.click(); }); await flush(); };
  const type = (selector, value) => act(async () => {
    const node = container.querySelector(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const writes = () => global.fetch.mock.calls.filter(([, options]) => options?.method && options.method !== 'GET')
    .map(([url, options]) => [options.method, String(url).split('/api')[1], JSON.parse(options.body)]);
  beforeEach(() => {
    signInAs('commercial_manager');
    refuse = null;
    rows = { '/commercial/guarantees': [guarantee(4, -100, 'released'), guarantee(1, -2), guarantee(2, 12), guarantee(3, 90)],
      '/commercial/contracts/7': [{ id: 5, contract_number: 'CC-5', title: 'Main' }], '/subcontractors/contracts/7': [{ id: 8, contract_number: 'SC-8', sub_name_en: 'Blocks Co' }] };
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url, options) => {
      const path = String(url).split('/api')[1].split('?')[0];
      if (refuse && options?.method === 'POST') return new Response(JSON.stringify({ success: false, error_code: refuse }), { status: 409 });
      return new Response(JSON.stringify({ success: true, data: options?.method ? {} : rows[path] || [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });

  test('marks what has expired and what expires within 30 days, open records first', async () => {
    await open();
    const text = [...container.querySelectorAll('tbody tr')].map((row) => row.textContent);
    expect(text.map((row) => row.match(/GTE-\d/)[0])).toEqual(['GTE-1', 'GTE-2', 'GTE-3', 'GTE-4']);
    expect(text[0]).toContain('commercial.guarantees.expired');
    expect(text[1]).toContain('commercial.guarantees.daysLeft 12');
    for (const row of [text[2], text[3]]) expect(row).not.toMatch(/guarantees\.(expired|daysLeft)/);
    expect(container.querySelector('[data-item-id="4"] button')).toBeNull();
  });

  test('adds a guarantee on a chosen contract and refuses dates in the wrong order', async () => {
    await open();
    await click(button('guarantees.guarantees.add'));
    await type('#guarantees-contract', 'sub:8'); await type('#guarantees-amount', '250.5');
    await type('#guarantees-starts', '2027-06-01'); await type('#guarantees-expires', '2027-05-01');
    await click(container.querySelector('form [type="submit"]'));
    expect(container.textContent).toContain('commercial.guarantees.datesInverted');
    expect(writes()).toEqual([]);
    await type('#guarantees-expires', '2027-12-01');
    await click(container.querySelector('form [type="submit"]'));
    expect(writes()).toEqual([['POST', '/commercial/guarantees', { project_id: 7, guarantee_type: 'advance_payment', sub_contract_id: 8, reference: null, amount: 250.5, currency: 'EGP', issued_on: '2027-06-01', expires_on: '2027-12-01', notes: null }]]);
    expect(container.querySelector('form')).toBeNull();
  });

  test('edits without the fields the API keeps, and a refused close keeps its dialog and says why', async () => {
    await open();
    const row = () => container.querySelector('[data-item-id="1"]');
    await click(button('common.edit', row()));
    expect(container.querySelector('#guarantees-type')).toBeNull();
    await type('#guarantees-expires', '2028-01-01');
    await click(container.querySelector('form [type="submit"]'));
    expect(writes()[0][0]).toBe('PUT');
    expect(writes()[0][1]).toBe('/commercial/guarantees/1');
    expect(Object.keys(writes()[0][2]).sort()).toEqual(['amount', 'currency', 'expires_on', 'issued_on', 'notes', 'reference']);

    await click(button('actions.released', row()));
    await type('#reason-dialog-input', 'returned to the bank');
    refuse = 'guarantee_not_active';
    await click(container.querySelector('.modal [type="submit"]'));
    expect(container.querySelector('.modal').textContent).toContain('errors.guarantee_not_active');
    refuse = null;
    await click(container.querySelector('.modal [type="submit"]'));
    expect(writes().pop()).toEqual(['POST', '/commercial/guarantees/1/close', { status: 'released', reason: 'returned to the bank' }]);
    expect(container.querySelector('.modal')).toBeNull();
  });

  test('the address opens the insurances, which are cancelled with a reason', async () => {
    rows['/commercial/insurances'] = [{ id: 6, insurance_number: 'INS-6', insurance_type: 'other', policy_number: 'P-9', coverage_amount: '5', currency: 'USD', expiry_date: '2027-01-05', days_to_expiry: 0, status: 'active' }];
    await open('/x?section=insurances&item=6');
    expect(container.querySelector('[data-item-id="6"]').textContent).toContain('commercial.guarantees.expiresToday');
    await click(button('actions.cancelled'));
    await type('#reason-dialog-input', 'replaced');
    await click(container.querySelector('.modal [type="submit"]'));
    expect(writes()).toEqual([['POST', '/commercial/insurances/6/cancel', { reason: 'replaced' }]]);
  });

  test('buttons follow the grants: the project manager edits but cannot close, the finance manager only reads', async () => {
    signInAs('project_manager', { projectId: 7 });
    await open();
    expect(button('guarantees.guarantees.add')).toBeTruthy();
    expect(button('common.edit')).toBeTruthy();
    expect(button('actions.released')).toBeUndefined();
    act(() => root.unmount()); root = createRoot(container);
    signInAs('finance_manager');
    await open();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(container.querySelectorAll('tbody button')).toHaveLength(0);
    expect(button('guarantees.guarantees.add')).toBeUndefined();
  });

  test('an empty list and a failed one say so', async () => {
    rows['/commercial/guarantees'] = [];
    await open();
    expect(container.textContent).toContain('guarantees.guarantees.empty');
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ success: false, error: 'raw detail' }), { status: 500 }));
    await click(button('projects.operations.refresh'));
    expect(container.querySelector('[role="alert"]').textContent).not.toContain('raw detail');
  });
});
