import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import CompanyRecords from './CompanyRecords';
import HR from './HR';

jest.mock('../hooks/useLocale', () => {
  const { translate } = require('../i18n/translate');
  const catalogs = { en: Object.fromEntries(['admin', 'hr', 'common', 'enums', 'errors'].map((name) => [name, require(`../locales/en/${name}.json`)])) };
  const locale = { locale: 'en', dir: 'ltr', t: (key, params) => translate(catalogs, 'en', key, params) };
  return { useLocale: () => locale };
});
global.IS_REACT_ACT_ENVIRONMENT = true;

const session = (role, grants) => ({ id: 1, role, policy_modules: [...new Set(grants.map((g) => g.split(':')[0]))],
  policy_permissions: grants.map((g) => ({ module: g.split(':')[0], action: g.split(':')[1], project_id: null })) });
const COO = session('coo', ['organizations:view', 'organizations:create', 'organizations:edit', 'organizations:view_bank_accounts', 'organizations:manage_bank_accounts', 'organizations:view_full_bank_accounts', 'users:view', 'hr:view']);
const PAYABLES = session('accountant_ap', ['organizations:view_bank_accounts', 'organizations:view_full_bank_accounts']);
const HR_MANAGER = session('hr_manager', ['hr:view', 'hr:create', 'hr:edit', 'hr:decide_leave', 'organizations:view', 'organizations:create', 'organizations:edit', 'users:view']);
const COMPANY = { id: 1, legal_name_en: 'Osiris', legal_name_ar: 'أوزيريس', currency: 'EGP', phone: null, fee_schedule: { tender: 5 }, updated_at: '2026-01-01' };
const ACCOUNT = { id: 5, organization_id: 9, organization_name_en: 'Steel Co', bank_name: 'CIB', iban: 'EG380019000500000000263180002', account_no: null, currency: 'EGP', is_primary: false };
const LEAVE = { id: 4, employee_id: 7, name_en: 'Sara Adel', leave_type: 'sick', start_date: '2031-03-01T00:00:00.000Z', end_date: '2031-03-04T00:00:00.000Z', reason: 'Surgery', status: 'pending' };

describe('company records and leave requests', () => {
  let container; let root; let api; let calls;
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); calls = [];
    api = { 'GET /organizations/company': [COMPANY], 'GET /organizations': [{ id: 9, code: 'S1', name_en: 'Steel Co', status: 'active' }], 'GET /organizations/bank-accounts': [ACCOUNT],
      'GET /organizations/departments': [{ id: 1, code: 'ENG', name_en: 'Engineering', name_ar: 'الهندسة', is_active: true }, { id: 2, code: 'QS', name_en: 'Quantities', name_ar: 'الكميات', parent_department_id: 1, parent_name_en: 'Engineering', is_active: true }],
      'GET /users': [{ id: 30, name: 'Omar', role: 'coo' }], 'GET /hr/leaves': [LEAVE], 'GET /hr/employees': [{ id: 7, code: 'E7', name_en: 'Sara Adel', status: 'active' }, { id: 8, code: 'E8', name_en: 'Gone', status: 'terminated' }] };
    global.fetch = jest.fn(async (url, options = {}) => {
      const [path, search] = String(url).replace(/^.*\/api/, '').split('?');
      const key = `${options.method || 'GET'} ${path}`;
      calls.push([key, options.body ? JSON.parse(options.body) : search]);
      const answer = api[key] ?? {};
      return { ok: !answer.error_code, status: answer.error_code ? 409 : 200, json: async () => (answer.error_code ? { error: 'raw server text', ...answer } : { success: true, data: answer }), headers: { get: () => null } };
    });
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); delete global.fetch; localStorage.clear(); });

  const flush = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
  const open = async (Page, search, user) => {
    localStorage.setItem('user', JSON.stringify(user));
    await act(async () => root.render(<MemoryRouter initialEntries={[`/${search}`]}><Page /></MemoryRouter>)); await flush();
  };
  const button = (text, scope = container) => [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  const click = async (element) => { await act(async () => element.click()); await flush(); };
  const fill = async (id, value) => {
    const element = container.querySelector(`#${id}`);
    const proto = { SELECT: HTMLSelectElement, TEXTAREA: HTMLTextAreaElement }[element.tagName] || HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
  };
  const send = async () => { await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await flush(); };
  const sent = (key) => calls.filter(([name]) => name === key).map(([, body]) => body);

  test('saves the company details and leaves alone what the form does not show', async () => {
    await open(CompanyRecords, '', COO);
    await fill('company-phone', ' 0100 '); await send();
    const [body] = sent('POST /organizations/company');
    expect(body).toMatchObject({ legal_name_en: 'Osiris', phone: '0100', currency: 'EGP' });
    expect(body).not.toHaveProperty('fee_schedule');
    expect(container.querySelector('[role="status"]').textContent).toBe('Company details saved.');
  });

  test('adds a department under another one with a head chosen by name', async () => {
    await open(CompanyRecords, '?tab=departments', COO);
    expect(container.querySelectorAll('tbody tr')[1].textContent).toContain('Engineering');
    await click(button('Add department'));
    await fill('department-code', 'PL'); await fill('department-name_en', 'Planning'); await fill('department-name_ar', 'التخطيط');
    await fill('department-parent_department_id', '1'); await fill('department-head', '30'); await send();
    expect(sent('POST /organizations/departments')).toEqual([{ code: 'PL', name_en: 'Planning', name_ar: 'التخطيط', parent_department_id: 1, head_user_id: 30 }]);
  });

  test('bank numbers are masked in the list and full only in the form', async () => {
    await open(CompanyRecords, '?tab=banks', COO);
    expect(container.textContent).toContain('•••• 0002');
    expect(container.innerHTML).not.toContain(ACCOUNT.iban);
    await click(button('Edit'));
    expect(container.querySelector('#bank-iban').value).toBe(ACCOUNT.iban);
    await fill('bank-iban', ''); await send();
    expect(sent('PUT /organizations/bank-accounts/5')).toEqual([]);
    expect(container.querySelector('#bank-iban-error').textContent).toBe('Enter an IBAN or an account number.');
    await fill('bank-iban', 'eg38 0019'); await send();
    expect(sent('PUT /organizations/bank-accounts/5')).toEqual([{ bank_name: 'CIB', iban: 'EG380019', account_no: '', currency: 'EGP' }]);
  });

  test('the payables accountant reads the bank accounts and nothing else of the company', async () => {
    await open(CompanyRecords, '', PAYABLES);
    expect([...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).toEqual(['Bank accounts']);
    expect(container.textContent).toContain('CIB');
    expect([...container.querySelector('.stock-filters select').options].map((o) => o.textContent)).toContain('Steel Co');
    for (const name of ['Add bank account', 'Edit', 'Make main account']) expect(button(name)).toBeUndefined();
    expect(container.innerHTML).not.toContain(ACCOUNT.iban);
    await click(button('Show number'));
    expect(container.textContent).toContain(ACCOUNT.iban);
    await click(button('Hide number'));
    expect(container.innerHTML).not.toContain(ACCOUNT.iban);
    expect([...new Set(calls.map(([name]) => name))]).toEqual(['GET /organizations/bank-accounts']);
  });

  test('a reader without the full numbers is offered no way to show them', async () => {
    await open(CompanyRecords, '?tab=banks', session('project_manager', ['organizations:view', 'organizations:view_bank_accounts']));
    expect(container.textContent).toContain('CIB');
    expect(button('Show number')).toBeUndefined();
  });

  test('changing the main account asks first', async () => {
    await open(CompanyRecords, '?tab=banks', COO);
    await click(button('Make main account'));
    expect(sent('POST /organizations/bank-accounts/5/make-primary')).toEqual([]);
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('CIB the main account of Steel Co');
    await click(button('Make main account', dialog));
    expect(sent('POST /organizations/bank-accounts/5/make-primary')).toEqual([{ organization_id: 9 }]);
  });

  test('HR finds the departments on its own page; those with the administration area do not see them twice', async () => {
    const tabs = () => [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    await open(HR, '', HR_MANAGER);
    expect(tabs()).toContain('Departments');
    act(() => root.unmount()); root = createRoot(container);
    await open(HR, '', COO);
    expect(tabs()).toContain('Leave');
    expect(tabs()).not.toContain('Departments');
  });

  test('records a leave request for a working employee and refuses reversed dates', async () => {
    await open(HR, '?tab=leaves', HR_MANAGER);
    await click(button('New leave request'));
    expect([...container.querySelector('#leave-employee_id').options].map((o) => o.value)).toEqual(['', '7']);
    await fill('leave-employee_id', '7'); await fill('leave-start_date', '2031-05-10'); await fill('leave-end_date', '2031-05-09'); await send();
    expect(sent('POST /hr/leaves')).toEqual([]);
    expect(container.querySelector('#leave-end_date-error').textContent).toBe('The last day is before the first day.');
    await fill('leave-end_date', '2031-05-12'); await send();
    expect(sent('POST /hr/leaves')).toEqual([{ employee_id: 7, leave_type: 'annual', start_date: '2031-05-10', end_date: '2031-05-12', reason: '' }]);
  });

  test('a decision is confirmed first; a refusal is shown in words and the list is read again', async () => {
    await open(HR, '?tab=leaves', HR_MANAGER);
    expect([...container.querySelectorAll('tbody td')].map((cell) => cell.textContent).slice(0, 6)).toEqual(['Sara Adel', 'Sick', '01/03/2031 – 04/03/2031', '4', 'Surgery', 'Pending']);
    api['PUT /hr/leaves/4'] = { error_code: 'leave_already_decided' };
    await click(button('Approve'));
    expect(sent('PUT /hr/leaves/4')).toEqual([]);
    const reads = sent('GET /hr/leaves').length;
    await click(button('Approve', document.querySelector('[role="dialog"]')));
    expect(sent('PUT /hr/leaves/4')).toEqual([{ status: 'approved' }]);
    expect(container.querySelector('[role="alert"]').textContent).toContain('already decided');
    expect(sent('GET /hr/leaves')).toHaveLength(reads + 1);
  });

  test('the filters go to the server', async () => {
    await open(HR, '?tab=leaves', COO);
    expect(button('Approve')).toBeUndefined();
    const status = container.querySelectorAll('.stock-filters select')[1];
    await act(async () => { status.value = 'pending'; status.dispatchEvent(new Event('change', { bubbles: true })); }); await flush();
    expect(sent('GET /hr/leaves').at(-1)).toContain('status=pending');
  });
});
