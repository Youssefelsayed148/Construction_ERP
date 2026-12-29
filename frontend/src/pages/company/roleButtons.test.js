// Which write buttons of the company pages each role gets, with the grants of the migrated database
// (testUtils/roleGrants.json). `needs` is what the route behind the button asks for: the grants, and the roles that
// route names when it names any (backend/src/routes, services/policy.js).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import fixture from '../../testUtils/roleGrants.json';
import { roleMatches } from '../../utils/roles';
import Items from '../Items';
import Suppliers from '../Suppliers';
import Assets from '../Assets';
import Clients from '../Clients';
import Legal from '../Legal';
import Expenses from '../Expenses';
import Invoices from '../Invoices';
import Payroll from '../Payroll';
import HR from '../HR';
import Projects from '../Projects';
import CompanyRecords from '../CompanyRecords';
import Reservations from '../Reservations';
import AgentActivity from '../AgentActivity';
import ProcurementReview from '../ProcurementReview';
import { canEdit, canPost, canVoid, mayDo } from '../stock/documents';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key, locale: 'en', dir: 'ltr' }) }));
jest.mock('../../components/common/Toast', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

const userFor = (role) => {
  const grants = fixture.roles[role].map((entry) => entry.split(':'));
  return { id: 1, role, policy_modules: [...new Set(grants.map(([module]) => module))],
    policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: null })) };
};
const holds = (role, grant) => fixture.roles[role].includes('*:*') || fixture.roles[role].includes(grant);

const label = (name) => (page) => Boolean(page.querySelector(`[aria-label="${name}"]`));
const text = (name) => (page) => [...page.querySelectorAll('button')].some((button) => button.textContent.includes(name));
const master = (module, add) => ({
  add: [text(add), [`${module}:create`]], edit: [label('common.edit'), [`${module}:edit`]], remove: [label('common.delete'), [`${module}:delete`]],
});
const TOP = ['owner', 'admin'];

const PAGES = [
  ['Items', Items, 'items:view', '/', { '/items': [{ id: 1 }] }, master('items', 'addItem')],
  ['Suppliers', Suppliers, 'suppliers:view', '/', { '/suppliers': [{ id: 1, is_active: true }] }, master('suppliers', 'suppliers.system.addSupplier')],
  ['Assets', Assets, 'assets:view', '/', { '/assets': [{ id: 1, status: 'active' }] }, master('assets', 'assets.system.addEquipment')],
  ['Clients', Clients, 'clients:view', '/', { '/clients': [{ id: 1 }] }, master('clients', 'clients.system.addClient')],
  ['Legal', Legal, 'legal:view', '/', { '/legal': [{ id: 1, status: 'pending' }] }, {
    ...master('legal', 'legal.system.addDocument'), add: [text('legal.system.addDocument'), ['legal:create', 'projects:view']],
    verify: [label('legal.system.verify'), ['legal:edit']], reject: [label('legal.system.reject'), ['legal:edit']],
  }],
  ['Expenses', Expenses, 'expenses:view', '/', { '/expenses': [{ id: 1, status: 'pending' }] }, {
    ...master('expenses', 'expenses.system.addExpense'), send: [label('common.actionsMenu.sendForApproval'), ['approvals:create']],
  }],
  ['Invoices', Invoices, 'invoices:view', '/', { '/invoices': [{ id: 1, status: 'sent', amount: '5' }], '/finance/summary': {} }, {
    add: [text('finance.system.addInvoice'), ['invoices:create', 'clients:view']],
    edit: [label('common.edit'), ['invoices:edit']], remove: [label('finance.void.action'), ['invoices:void']],
  }],
  ['an invoice', Invoices, 'invoices:view', '/?item=1', { '/invoices': [], '/invoices/1': { id: 1, status: 'sent', amount: '5', payments: [{ id: 2, amount: '1' }] }, '/finance/summary': {} }, {
    pay: [text('finance.system.recordPayment'), ['payments:create']], voidPayment: [label('finance.void.action'), ['payments:void']],
  }],
  ['Payroll', Payroll, 'payroll:view', '/', { '/payroll': ['draft', 'rejected', 'approved', 'paid'].map((status, id) => ({ id, status, month: 1, year: 2026 })) }, {
    add: [text('payroll.system.createPayroll'), ['payroll:create'], ['owner', 'admin', 'finance_manager', 'hr_manager']],
    send: [text('common.actionsMenu.sendForApproval'), ['approvals:create']], reopen: [text('payroll.system.backToDraft'), ['payroll:edit']],
    // The API compares the roles as written here, without equivalents (PAYING_ROLES or a company authority).
    pay: [text('payroll.system.markPaid'), ['payroll:edit'], (role) => ['owner', 'admin', 'owner_ceo', 'coo', 'finance_manager', 'accountant'].includes(role)],
  }],
  ['Employees', HR, 'hr:view', '/?tab=employees', { '/hr/employees': [{ id: 1, status: 'active' }] }, {
    add: [text('hr.system.addEmployee'), ['hr:create'], [...TOP, 'hr_manager']], edit: [label('common.edit'), ['hr:edit'], [...TOP, 'hr_manager']],
    remove: [label('common.delete'), ['hr:delete'], TOP],
  }],
  ['Attendance', HR, 'hr:view', '/?tab=attendance', {}, { add: [text('hr.system.recordAttendance'), ['hr:create']] }],
  ['Leave requests', HR, 'hr:view', '/?tab=leaves', { '/hr/leaves': [{ id: 1, status: 'pending' }] }, {
    add: [text('hr.leaves.add'), ['hr:create']], decide: [text('hr.leaves.approve'), ['hr:decide_leave'], [...TOP, 'hr_manager', 'owner_ceo', 'coo']],
  }],
  ['Company details', CompanyRecords, 'organizations:view', '/', { '/organizations/company': [{ id: 1 }] }, { save: [text('common.save'), ['organizations:create'], TOP] }],
  ['Departments', CompanyRecords, 'organizations:view', '/?tab=departments', { '/organizations/departments': [{ id: 1, is_active: true }] }, {
    add: [text('departments.add'), ['organizations:create'], [...TOP, 'hr_manager']], edit: [text('common.edit'), ['organizations:edit'], [...TOP, 'hr_manager']],
  }],
  ['Bank accounts', CompanyRecords, 'organizations:view_bank_accounts', '/?tab=banks', { '/organizations/bank-accounts': [{ id: 1, organization_id: 2, bank_name: 'CIB' }] }, {
    add: [text('banks.add'), ['organizations:manage_bank_accounts'], [...TOP, 'finance_manager']],
    edit: [text('common.edit'), ['organizations:manage_bank_accounts'], [...TOP, 'finance_manager']], primary: [text('banks.makePrimary'), ['organizations:manage_bank_accounts'], [...TOP, 'finance_manager']],
  }],
  ['Laborers', HR, 'hr:view', '/?tab=laborers', { '/hr/laborers': [{ id: 1 }] }, master('hr', 'hr.system.addLaborer')],
  ['Labour payments', HR, 'hr:view', '/?tab=payments', {}, { add: [text('hr.system.addPayment'), ['hr:create', 'projects:view']] }],
  ['Projects', Projects, 'projects:view', '/', {}, { add: [text('projects.system.newProject'), ['projects:create']] }],
  ['Reservations', Reservations, 'warehouses:view', '/', { '/warehouses/reservations': [{ id: 1, status: 'active' }] }, {
    add: [text('inventory.reservations.reserve'), ['warehouses:create', 'items:view']], release: [text('inventory.reservations.release'), ['warehouses:create', 'items:view']],
  }],
  ['Agent requests', AgentActivity, 'agent:view', '/', { '/agent/requests': [{ id: 1, requesting_user_id: 9, required_approver_role: 'owner' }] }, {
    decide: [text('agents.system.reject'), ['agent:create'], TOP],
  }],
  ['Procurement documents', ProcurementReview, '*:see_supplier_value', '/', { '/procurement/rfq/0/comparison': { rfq_number: 'R', rows: [] } }, {
    download: [text('procurement.comparison.documents.rfq'), ['procurement:view'], [...TOP, 'purchasing_mgr', 'project_manager']],
  }],
];

describe('write buttons follow the grants', () => {
  let container; let root; let rows; let previousFetch;
  beforeEach(() => {
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url) => ({ ok: true, status: 200, headers: new Headers(),
      json: async () => ({ success: true, data: rows[String(url).split('/api')[1].split('?')[0]] || [] }) }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; localStorage.clear(); });
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  test.each(PAGES)('%s', async (name, Page, view, path, data, buttons) => {
    rows = data;
    const wrong = [];
    for (const role of Object.keys(fixture.roles).filter((key) => holds(key, view))) {
      localStorage.setItem('user', JSON.stringify(userFor(role)));
      await act(async () => { root.render(<MemoryRouter key={role} initialEntries={[path]}><Page /></MemoryRouter>); });
      await flush();
      if (Page === ProcurementReview) {
        await act(async () => { container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
        await flush();
      }
      for (const [key, [find, grants, roles]] of Object.entries(buttons)) {
        const allowed = grants.every((grant) => holds(role, grant)) && (!roles || (typeof roles === 'function' ? roles(role) : roleMatches(role, roles)));
        if (find(container) !== allowed) wrong.push(`${role} ${key}: ${allowed ? 'missing' : 'shown without the grant'}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test('stock documents: create, edit, post and void each follow their own inventory grant', () => {
    for (const role of Object.keys(fixture.roles)) {
      const user = userFor(role); const draft = { status: 'draft', project_id: null };
      expect([role, mayDo(user, 'create'), canEdit(user, draft), canPost(user, 'issues', draft), canPost(user, 'adjustments', draft), canVoid(user, 'issues', draft)])
        .toEqual([role, ...['create', 'edit', 'create', 'approve', 'void'].map((action) => holds(role, `inventory:${action}`))]);
    }
  });

  // These two use the names-only project lists of the invoice and expense forms (owner approval of 2026-12-28).
  test('roles that may create a record but not read the projects', () => {
    const without = (grant) => Object.keys(fixture.roles).filter((role) => holds(role, grant) && !holds(role, 'projects:view'));
    expect(without('invoices:create')).toEqual(['accountant_ar']);
    expect(without('expenses:create')).toEqual(['accountant_ap']);
  });

  const asked = (path) => global.fetch.mock.calls.some(([url]) => String(url).split('/api')[1].startsWith(path));
  const open = async (role, page) => {
    localStorage.setItem('user', JSON.stringify(userFor(role)));
    await act(async () => { root.render(<MemoryRouter key={role}>{page}</MemoryRouter>); }); await flush();
  };
  const click = async (selector) => { await act(async () => { container.querySelector(selector).click(); }); await flush(); };
  const add = async (name) => { await act(async () => { [...container.querySelectorAll('button')].find((node) => node.textContent.includes(name)).click(); }); await flush(); };
  const choose = async (selector, value) => {
    const select = container.querySelector(selector);
    await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); });
  };
  const sent = (method) => JSON.parse(global.fetch.mock.calls.find(([, options]) => options?.method === method)[1].body);

  test('accounts payable picks a project for a new expense, and an existing expense keeps its own', async () => {
    rows = { '/expenses': [{ id: 1, status: 'pending', description: 'Fuel', amount: '5', project_id: 7, project_code: 'P7', project_name_en: 'Tower' }],
      '/expenses/projects': [{ id: 8, code: 'P8', name: 'Mall', name_en: 'Mall' }] };
    await open('accountant_ap', <Expenses />);
    await click('[aria-label="common.edit"]');
    expect(container.querySelector('#expense-project-id').disabled).toBe(true);
    expect(container.querySelector('#expense-project-id').selectedOptions[0].textContent).toBe('Tower (P7)');
    expect(container.textContent).toContain('expenses.system.projectStays');
    expect(asked('/projects')).toBe(false);
    await click('.modal-footer .btn-primary');
    expect(sent('PUT')).not.toHaveProperty('project_id');

    await add('expenses.system.addExpense');
    expect(container.querySelector('#expense-project-id').disabled).toBe(false);
    expect(asked('/projects?')).toBe(false);
    await choose('#expense-project-id', '8');
    await act(async () => { container.querySelector('#expense-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush();
    expect(sent('POST').project_id).toBe(8);
  });

  test('accounts receivable picks the project from the names-only list and the client by hand', async () => {
    rows = { '/invoices': [], '/finance/summary': {}, '/clients': [{ id: 3, code: 'C3', name_en: 'Owner' }],
      '/invoices/projects': [{ id: 8, code: 'P8', name: 'Mall', name_en: 'Mall' }] };
    await open('accountant_ar', <Invoices />);
    await add('finance.system.addInvoice');
    await choose('#invoice-project-id', '8');
    expect(container.querySelector('#invoice-project-id').selectedOptions[0].textContent).toBe('Mall (P8)');
    expect(container.querySelector('#invoice-client-id').value).toBe('');
    await choose('#invoice-client-id', '3');
    expect(asked('/projects?')).toBe(false);
    await act(async () => { container.querySelector('#invoice-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush();
    expect(sent('POST')).toMatchObject({ project_id: 8, client_id: 3 });
  });
});

describe('side lists, statuses and failed loads', () => {
  let container; let root; let previousFetch; let answer;
  const ok = (data) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ success: true, data }) });
  beforeEach(() => {
    previousFetch = global.fetch; global.fetch = jest.fn(async (url, options) => answer(String(url).split('/api')[1], options));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    localStorage.setItem('user', JSON.stringify(userFor('owner')));
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; localStorage.clear(); });
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const open = async (page, path = '/') => { await act(async () => { root.render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>); }); await flush(); };
  const click = async (node) => { await act(async () => { node.click(); }); await flush(); };
  const button = (name) => [...container.querySelectorAll('button')].find((node) => node.textContent.includes(name));

  test.each([['employees', 'noEmployees'], ['attendance', 'noAttendance'], ['laborers', 'noLaborers'], ['payments', 'noPayments']])(
    'HR %s: a failed load offers a retry instead of an empty list', async (tab, empty) => {
      let fail = true;
      answer = (path) => { if (fail && path.startsWith('/hr/')) throw new TypeError('offline'); return ok([]); };
      await open(<HR />, `/?tab=${tab}`);
      expect(container.querySelector('[role="alert"]').textContent).toContain('errors.networkError');
      expect(container.textContent).not.toContain(empty);
      fail = false;
      await click(button('common.states.retry'));
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(container.textContent).toContain(empty);
    });

  test('attendance offers the four states the API accepts and names the employee it sends', async () => {
    answer = (path) => ok(path.startsWith('/hr/attendance') ? [{ id: 1, name: 'Mona', status: 'on_leave' }] : [{ id: 4, code: 'E4', name_en: 'Mona' }]);
    await open(<HR />, '/?tab=attendance');
    expect(container.querySelector('tbody tr').textContent).toContain('Mona');
    expect(container.querySelector('tbody tr').textContent).toContain('On Leave');
    await click(button('hr.system.recordAttendance'));
    expect([...container.querySelectorAll('#hr-attendance-status option')].map((option) => option.value)).toEqual(['present', 'absent', 'late', 'on_leave']);
  });

  test('a labour payment whose lists fail says so and can try again', async () => {
    let fail = true;
    answer = (path) => { if (fail && path.startsWith('/hr/laborers')) throw new TypeError('offline'); return ok(path.startsWith('/hr/laborers') ? [{ id: 3, code: 'L3', full_name: 'Ali' }] : []); };
    await open(<HR />, '/?tab=payments');
    await click(button('hr.system.addPayment'));
    fail = false;
    await click(button('common.states.retry'));
    expect(container.querySelector('#hr-labor-payment-laborer-id').textContent).toContain('Ali');
  });

  test('equipment shows its real state and the edit form saves a new one', async () => {
    answer = (path) => ok(path.startsWith('/assets') ? [{ id: 1, code: 'EQ1', name_en: 'Crane', name_ar: 'رافعة', category: 'lifting', equipment_type: 'owned', status: 'active' }] : []);
    await open(<Assets />);
    expect(container.querySelector('tbody .badge').textContent).toBe('assets.system.inService');
    await click(container.querySelector('[aria-label="common.edit"]'));
    const select = container.querySelector('#asset-status');
    expect([...select.options].map((option) => option.value)).toEqual(['active', 'maintenance', 'repair', 'out_of_service']);
    await act(async () => { select.value = 'repair'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await click(container.querySelector('.modal-footer .btn-primary'));
    const put = global.fetch.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(JSON.parse(put[1].body).status).toBe('repair');
  });

  test.each([['Expenses', Expenses, { id: 1, description: 'Site fuel', amount: '1' }, 'fuel'], ['Legal', Legal, { id: 1, title: 'Permit 12' }, 'permit'],
    ['Payroll', Payroll, { id: 1, month: 3, year: 2026 }, 'march']])('%s search asks the server for the whole list', async (_name, Page, row, wanted) => {
    // The server knows the wanted word only; the screen shows what it answers.
    const asked = (path) => new URL(path, 'http://x').searchParams.get('search');
    answer = (path) => ok(asked(path) && asked(path) !== wanted ? [] : [row]);
    await open(<Page />);
    const type = (value) => act(async () => {
      const input = container.querySelector('.search-box input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    await type(wanted);
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes(`search=${wanted}`))).toBe(true);
    expect(container.querySelectorAll('tr[data-item-id]')).toHaveLength(1);
    await type('zzz');
    expect(container.querySelectorAll('tr[data-item-id]')).toHaveLength(0);
    expect(container.textContent).toContain('common.states.noResults');
  });

  test('payroll details that fail to load can be asked for again', async () => {
    let fail = true;
    answer = (path) => { if (path === '/payroll/1') { if (fail) throw new TypeError('offline'); return ok({ details: [{ name: 'Mona' }] }); } return ok([{ id: 1, month: 1, year: 2026, status: 'draft' }]); };
    await open(<Payroll />);
    await click(container.querySelector('.row-toggle'));
    expect(container.textContent).not.toContain('noDetailsAvailable');
    fail = false;
    await click(button('common.states.retry'));
    expect(container.textContent).toContain('Mona');
  });
});
