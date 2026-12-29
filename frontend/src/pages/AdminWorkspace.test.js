import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AdminWorkspace, { ADMIN_AREAS, canAccessAdminArea, permittedAdminAreas } from './AdminWorkspace';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ t: key => key, locale: 'en' }) }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const response = (status, body, total = '1') => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'X-Total-Count': total },
});

function mount(path = '/admin/organizations') {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/admin/:area" element={<AdminWorkspace />} /></Routes></MemoryRouter>));
  return { container, root };
}

let container;
let root;

function setValue(element, value) {
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value');
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

async function fillRequiredFields(container, config) {
  for (const field of config.fields) {
    if (!field.required) continue;
    const input = container.querySelector(`#admin-${field.name}`);
    if (!input) continue;
    if (field.type === 'checklist') {
      if (!input.querySelector('input:checked')) await act(async () => input.querySelector('input').click());
      continue;
    }
    let value = 'value';
    if (['select', 'lookup'].includes(field.type)) value = [...input.options].find(option => option.value)?.value || 'value';
    else if (field.type === 'number') value = '1';
    else if (field.type === 'date') value = '2026-12-01';
    else if (field.type === 'email') value = 'person@example.test';
    else if (field.type === 'url') value = 'https://example.test/hook';
    else if (field.type === 'textarea') value = 'value';
    await act(async () => setValue(input, value));
  }
}

function adminRow(config) {
  const row = { id: 41, key: 'storekeeper', is_active: true, status: 'draft', rule_key: 'replenishment_policy:material:cement' };
  for (const field of config.fields) row[field.name] = field.type === 'checkbox' ? true : field.type === 'checklist' ? (field.required ? ['project.created'] : null) : field.type === 'recipeLines' ? [] : field.type === 'lookup' ? 41 : field.required ? (field.type === 'number' ? 1 : 'existing') : '';
  return row;
}

// The lists of names a form offers; the area's own list answers with its row.
const listOf = (url, row) => (String(url).includes('openapi.json') ? undefined : [row]);
const AREAS = Object.keys(ADMIN_AREAS).filter(area => !ADMIN_AREAS[area].link);

async function executeWrite(area, action) {
  const config = ADMIN_AREAS[area];
  const row = adminRow(config);
  window.fetch.mockImplementation(async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    return method === 'GET'
      ? response(200, { success: true, data: listOf(url, row), 'x-webhook-events': ['project.created'] }, '1')
      : response(200, { success: true, data: { id: row.id, secret: 'rotated-secret', token: 'new-token' } }, '1');
  });
  ({ container, root } = mount(`/admin/${area}${['variations', 'numbering', 'sla', 'commercial-contracts', 'subcontractor-contracts', 'subcontractor-verifications'].includes(area) ? '?project_id=7' : ''}`));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  if (action === 'create') {
    await fillRequiredFields(container, config);
    await act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  } else if (action === 'update') {
    const edit = [...container.querySelectorAll('button')].find(button => button.textContent === 'common.edit');
    await act(async () => edit.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await fillRequiredFields(container, config);
    await act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  } else if (action === 'deactivate') {
    const button = [...container.querySelectorAll('button')].find(item => item.textContent === 'admin.actions.deactivate');
    await act(async () => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  } else if (action === 'rotate') {
    const button = [...container.querySelectorAll('button')].find(item => item.textContent === 'admin.actions.rotateSecret');
    await act(async () => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  } else if (action === 'sweep') {
    const button = [...container.querySelectorAll('button')].find(item => item.textContent === 'admin.actions.runSweep');
    await act(async () => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  }
  const endpointKey = action === 'rotate' ? 'rotate' : action;
  const endpoint = config[endpointKey];
  const params = new URLSearchParams(['variations', 'numbering', 'commercial-contracts', 'subcontractor-contracts'].includes(area) ? 'project_id=7' : '');
  const expected = typeof endpoint === 'function'
    ? action === 'create' ? endpoint(params) : endpoint(row.id, params)
    : endpoint;
  return { calls: window.fetch.mock.calls.filter(([, options = {}]) => (options.method || 'GET').toUpperCase() !== 'GET'), expected };
}

async function submitWithFailure(area, status) {
  const config = ADMIN_AREAS[area];
  const row = adminRow(config);
  window.fetch.mockImplementation(async (url, options = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    if (method !== 'GET') return response(status, { error: { code: status === 422 ? 'validation_error' : 'internal_error', message: 'request failed' } });
    return response(200, { success: true, data: listOf(url, row), 'x-webhook-events': ['project.created'] }, '1');
  });
  ({ container, root } = mount(`/admin/${area}${['variations', 'numbering', 'commercial-contracts', 'subcontractor-contracts', 'subcontractor-verifications'].includes(area) ? '?project_id=7' : ''}`));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  if (!config.create) {
    const edit = [...container.querySelectorAll('button')].find(button => button.textContent === 'common.edit');
    await act(async () => edit.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  }
  await fillRequiredFields(container, config);
  await act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  return container.querySelector('[role="alert"]')?.textContent || '';
}

describe('R5 administrative workspaces', () => {
  beforeEach(() => {
    localStorage.setItem('token', 'test-token');
    localStorage.setItem('user', JSON.stringify({ role: 'owner', policy_modules: ['*'], policy_permissions: [{ module: '*', action: '*' }] }));
    window.fetch = jest.fn();
  });
  afterEach(() => { if (root) act(() => root.unmount()); container?.remove(); });

  test.each(AREAS)('defines a permission-scoped list screen for %s', area => {
    expect(canAccessAdminArea({ role: 'owner', policy_modules: ['*'] }, area)).toBe(true);
    expect(ADMIN_AREAS[area].list).toBeTruthy();
  });

  test.each(AREAS)('renders and loads the %s workspace', async area => {
    window.fetch.mockResolvedValue(response(200, { success: true, data: [] }, '0'));
    const search = ['variations', 'sla', 'numbering', 'commercial-contracts', 'subcontractor-contracts'].includes(area) ? '?project_id=7' : '';
    ({ container, root } = mount(`/admin/${area}${search}`));
    await act(async () => Promise.resolve());
    expect(container.querySelector('h1').textContent).toBe(`admin.${ADMIN_AREAS[area].title}.title`);
    expect(window.fetch).toHaveBeenCalled();
  });

  test('users: sets a temporary password for another account and never offers it for your own', async () => {
    localStorage.setItem('user', JSON.stringify({ id: 7, role: 'coo', policy_modules: ['users'], policy_permissions: [{ module: 'users', action: 'view' }, { module: 'users', action: 'edit' }, { module: 'users', action: 'create' }] }));
    window.fetch.mockImplementation(async (url, options = {}) => (options.method === 'POST'
      ? response(200, { success: true, data: { id: 41, must_change_password: true } })
      : response(200, { success: true, data: String(url).includes('preview') ? [{ key: 'staff' }] : [
        { id: 41, name: 'Storekeeper', email: 's@test.io', role: 'staff', is_active: true },
        { id: 7, name: 'Me', email: 'm@test.io', role: 'coo', is_active: true }] }, '2')));
    ({ container, root } = mount('/admin/users'));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const buttons = text => [...container.querySelectorAll('button')].filter(button => button.textContent === text);
    expect(buttons('admin.actions.resetPassword')).toHaveLength(1);
    expect(buttons('admin.actions.deactivate')).toHaveLength(0); // this session holds no users.delete grant
    act(() => buttons('admin.actions.resetPassword')[0].click());
    const input = container.querySelector('#admin-temporary-password');
    act(() => setValue(input, 'short'));
    expect(buttons('admin.actions.confirmReset')[0].disabled).toBe(true);
    act(() => setValue(input, 'temporary-pass-9'));
    await act(async () => { buttons('admin.actions.confirmReset')[0].click(); await new Promise(resolve => setTimeout(resolve, 0)); });
    const [url, options] = window.fetch.mock.calls.find(([, request]) => request?.method === 'POST');
    expect(String(url)).toContain('/users/41/reset-password');
    expect(JSON.parse(options.body)).toEqual({ temporary_password: 'temporary-pass-9' });
    expect(container.textContent).toContain('admin.messages.passwordReset');
    expect(container.querySelector('#admin-temporary-password')).toBeNull();
    expect(container.innerHTML).not.toContain('temporary-pass-9');
  });

  test('denies users without the route role or module grant', () => {
    expect(canAccessAdminArea({ role: 'staff', policy_modules: ['*'] }, 'users')).toBe(false);
    expect(canAccessAdminArea({ role: 'owner', policy_modules: ['inventory'] }, 'organizations')).toBe(false);
  });

  const signIn = (role, grants) => {
    const user = { id: 3, role, policy_modules: [...new Set(grants.map(item => item.split(':')[0]))],
      policy_permissions: grants.map(item => ({ module: item.split(':')[0], action: item.split(':')[1], project_id: null })) };
    localStorage.setItem('user', JSON.stringify(user));
    return user;
  };

  test('areas follow grants: canonical roles get what they can manage, API-restricted areas stay with the company authorities', () => {
    expect(permittedAdminAreas(signIn('commercial_manager', ['commercial:view', 'commercial:create', 'subcontractors:view'])))
      .toEqual(['variations', 'commercial-contracts']);
    expect(permittedAdminAreas(signIn('document_controller', ['docs:view', 'docs:edit']))).toEqual(['numbering']);
    expect(permittedAdminAreas(signIn('site_engineer', ['docs:view', 'materials:view']))).toEqual([]);
    expect(permittedAdminAreas(signIn('hr_manager', ['users:view', 'users:edit', 'organizations:view', 'organizations:edit']))).toEqual([]);
    expect(permittedAdminAreas(signIn('coo', ['users:view', 'organizations:view']))).toEqual(['organizations', 'company', 'users', 'roles-matrix']);
    expect(permittedAdminAreas(signIn('client_executive', ['docs:view', 'docs:edit']))).toEqual([]);
  });

  test('a role without the create grant sees the list without a create form or edit buttons', async () => {
    signIn('project_manager', ['maintenance:view']);
    window.fetch.mockImplementation(async () => response(200, { success: true, data: [{ id: 41, status: 'draft' }] }));
    ({ container, root } = mount('/admin/maintenance?project_id=7'));
    await act(async () => Promise.resolve());
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.querySelector('form.admin-form')).toBeNull();
    expect([...container.querySelectorAll('button')].some(button => button.textContent === 'common.edit')).toBe(false);
  });

  const roleOptionsAfterEdit = async (area, rows) => {
    window.fetch.mockImplementation(async url => response(200, { success: true, data: String(url).includes('/users/preview/roles')
      ? ['owner', 'owner_ceo', 'engineer', 'staff', 'client', 'site_engineer', 'commercial_manager', 'client_executive', 'viewer'].map(key => ({ key })) : rows }));
    ({ container, root } = mount(`/admin/${area}`));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const edit = [...container.querySelectorAll('button')].find(button => button.textContent === 'common.edit');
    await act(async () => edit.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    return { select: container.querySelector('#admin-role'), options: [...container.querySelectorAll('#admin-role option')].map(option => option.value).filter(Boolean) };
  };

  test('the user role select offers canonical roles, and a legacy role only to the user who has it', async () => {
    const canonical = ['owner_ceo', 'site_engineer', 'commercial_manager', 'client_executive', 'viewer'];
    const legacy = await roleOptionsAfterEdit('users', [{ id: 5, name: 'A', role: 'engineer', is_active: true }]);
    expect(legacy.options).toEqual([...canonical, 'engineer']);
    expect(legacy.select.value).toBe('engineer');
    act(() => root.unmount()); container.remove();
    expect((await roleOptionsAfterEdit('users', [{ id: 6, name: 'B', role: 'viewer', is_active: true }])).options).toEqual(canonical);
  });

  test('approval limits show and edit the stored role and action', async () => {
    const { select } = await roleOptionsAfterEdit('approval-limits', [{ role_key: 'owner', action_key: 'record_payment', max_amount: '10.00', currency: 'EGP', enabled: true }]);
    expect(select.value).toBe('owner');
    expect(container.querySelector('#admin-action').value).toBe('record_payment');
  });

  test('renders a permission denied state before making requests', async () => {
    localStorage.setItem('user', JSON.stringify({ role: 'staff', policy_modules: ['*'] }));
    ({ container, root } = mount('/admin/users'));
    await act(async () => Promise.resolve());
    expect(container.textContent).toContain('admin.messages.permissionDenied');
    expect(window.fetch).not.toHaveBeenCalled();
  });

  test('renders organizations, validates required fields, then creates successfully', async () => {
    window.fetch.mockResolvedValueOnce(response(200, { success: true, data: [] }));
    ({ container, root } = mount());
    await act(async () => Promise.resolve());
    expect(container.querySelector('h1').textContent).toBe('admin.organizations.title');
    await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(container.querySelector('[role="alert"]').textContent).toBe('common.validation.required');

    const fill = async (id, value) => act(async () => {
      const input = container.querySelector(`#admin-${id}`);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(input, value);
      if (input.tagName === 'SELECT') input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await fill('code', 'ORG-1'); await fill('org_type', 'supplier'); await fill('name_en', 'Example'); await fill('name_ar', 'مثال');
    window.fetch.mockResolvedValueOnce(response(201, { success: true, data: { id: 1 } }));
    window.fetch.mockResolvedValueOnce(response(200, { success: true, data: [] }));
    await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(window.fetch.mock.calls.some(([url, options]) => String(url).includes('/organizations') && options.method === 'POST')).toBe(true);
  });

  test('shows typed save failures without losing the form', async () => {
    window.fetch.mockResolvedValueOnce(response(200, { success: true, data: [] }));
    ({ container, root } = mount());
    await act(async () => Promise.resolve());
    await act(async () => {
      const input = container.querySelector('#admin-code');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, 'ORG-ERR');
      input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
      for (const [id, value] of [['admin-org_type', 'other'], ['admin-name_en', 'Example'], ['admin-name_ar', 'مثال']]) {
        const element = container.querySelector(`#${id}`);
        if (element.tagName === 'SELECT') element.value = value;
        else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, value);
        element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    window.fetch.mockResolvedValueOnce(response(409, { error: { code: 'validation_error', message: 'Invalid request' } }));
    await act(async () => container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(container.querySelector('form')).not.toBeNull();
    expect(container.querySelector('[role="alert"]').textContent).toBe('errors.validation_error');
  });

  test('shows a newly created API token once and clears it when dismissed', async () => {
    window.fetch.mockResolvedValueOnce(response(200, { success: true, data: [] }, '0'));
    ({ container, root } = mount('/admin/api-tokens'));
    await act(async () => Promise.resolve());
    await act(async () => {
      for (const [id, value] of [['admin-name', 'Integration'], ['admin-scopes_text', 'projects:read'], ['admin-expires_in_days', '30']]) {
        const input = container.querySelector(`#${id}`);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    window.fetch.mockResolvedValueOnce(response(201, { success: true, data: { token: 'once-only-token' } }));
    window.fetch.mockResolvedValueOnce(response(200, { success: true, data: [] }, '0'));
    await act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(container.textContent).toContain('once-only-token');
    const close = [...container.querySelectorAll('button')].find(button => button.textContent === 'common.close');
    await act(async () => close.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(container.textContent).not.toContain('once-only-token');
  });

  test('organization Load More appends a distinct row and stops at X-Total-Count', async () => {
    window.fetch.mockImplementation(url => {
      const offset = Number(new URL(String(url), 'http://localhost').searchParams.get('offset') || 0);
      return Promise.resolve(response(200, { success: true, data: [{ id: offset + 1, code: `ORG-${offset + 1}`, name_en: `Organization ${offset + 1}`, org_type: 'supplier', status: 'active' }] }, '2'));
    });
    ({ container, root } = mount());
    await act(async () => Promise.resolve());
    const button = [...container.querySelectorAll('button')].find(item => item.textContent === 'common.pagination.loadMore');
    expect(button).not.toBeNull();
    await act(async () => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.textContent).toContain('Organization 2');
    expect(window.fetch.mock.calls.some(([url]) => new URL(String(url), 'http://localhost').searchParams.get('offset') === '1')).toBe(true);
    expect([...container.querySelectorAll('button')].some(item => item.textContent === 'common.pagination.loadMore')).toBe(false);
  });

  test.each([
    ['organizations', 'create'], ['organizations', 'update'], ['organizations', 'deactivate'],
    ['users', 'update'], ['users', 'deactivate'], ['delegations', 'create'], ['delegations', 'deactivate'],
    ['approval-limits', 'update'], ['variations', 'create'], ['variations', 'update'],
    ['webhooks', 'create'], ['webhooks', 'update'], ['webhooks', 'deactivate'], ['webhooks', 'rotate'],
    ['api-tokens', 'create'], ['api-tokens', 'deactivate'], ['numbering', 'update'],
    ['replenishment', 'create'], ['replenishment', 'update'], ['replenishment', 'deactivate'], ['replenishment', 'sweep'],
  ])('%s %s action sends its configured write request', async (area, action) => {
    const { calls, expected } = await executeWrite(area, action);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.map(([url]) => String(url))).toEqual(expect.arrayContaining([expect.stringContaining(expected)]));
  });

  test.each(Object.keys(ADMIN_AREAS))('%s denies a permitted role when its module grant is absent without calling the API', async area => {
    const config = ADMIN_AREAS[area];
    localStorage.setItem('user', JSON.stringify({ role: config.roles[0], policy_modules: ['unrelated'], policy_permissions: [] }));
    ({ container, root } = mount(`/admin/${area}?project_id=7`));
    await act(async () => Promise.resolve());
    expect(container.textContent).toContain('admin.messages.permissionDenied');
    expect(window.fetch).not.toHaveBeenCalled();
  });

  test.each(AREAS.filter(area => !['sla', 'notification-rules', 'roles-matrix', 'workflow-templates'].includes(area)))('%s surfaces a validation response without dropping its form', async area => {
    expect(await submitWithFailure(area, 422)).toBe('errors.validation_error');
    expect(container.querySelector('form.admin-form')).not.toBeNull();
  });

  test.each(AREAS.filter(area => !['sla', 'notification-rules', 'roles-matrix', 'workflow-templates'].includes(area)))('%s surfaces a server failure without dropping its form', async area => {
    expect(await submitWithFailure(area, 500)).toBe('errors.serverError');
    expect(container.querySelector('form.admin-form')).not.toBeNull();
  });

  test('workflow-templates loads, opens the ordered step editor, saves a step edit, and hides from unauthorized users', async () => {
    const templateRow = { id: 3, key: 'purchase_order', name: 'Purchase order', entity_type_scope: 'purchase_orders', is_active: true, step_count: 2 };
    const detail = {
      ...templateRow,
      steps: [
        { id: 11, step_key: 'manager_review', name: 'Manager review', sort_order: 1, mode: 'sequential', resolver_type: 'role', resolver_value: 'project_manager', sla_hours: 24 },
        { id: 12, step_key: 'owner_release', name: 'Owner release', sort_order: 2, mode: 'sequential', resolver_type: 'requester', resolver_value: null, sla_hours: null },
      ],
    };
    window.fetch.mockImplementation(async (url, options = {}) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'PUT' && String(url).includes('/workflow-templates/3/steps/11')) {
        return response(200, { success: true, data: { ...detail.steps[0], sla_hours: 48 } });
      }
      if (method === 'GET' && String(url).includes('/workflow-templates/3')) {
        return response(200, { success: true, data: detail });
      }
      return response(200, { success: true, data: [templateRow] }, '1');
    });
    ({ container, root } = mount('/admin/workflow-templates'));
    await act(async () => Promise.resolve());
    expect(container.querySelector('h1').textContent).toBe('admin.workflowTemplates.title');
    expect(container.textContent).toContain('purchase_order');
    const stepsButton = [...container.querySelectorAll('button')].find(button => button.textContent === 'admin.actions.viewSteps');
    await act(async () => stepsButton.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.textContent).toContain('admin.workflowTemplates.newInstancesNote');
    const slaInput = container.querySelector('input[aria-label="admin.fields.sla_hours"]');
    await act(async () => setValue(slaInput, '48'));
    const save = [...container.querySelectorAll('button')].find(button => button.textContent === 'common.save');
    await act(async () => save.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const put = window.fetch.mock.calls.find(([, options = {}]) => (options.method || 'GET').toUpperCase() === 'PUT');
    expect(put[0]).toContain('/workflow-templates/3/steps/11');
    expect(JSON.parse(put[1].body)).toEqual({ resolver_value: 'project_manager', sla_hours: 48 });
    act(() => root.unmount());
    window.fetch.mockResolvedValue(response(500, { error: { code: 'internal_error', message: 'request failed' } }));
    ({ container, root } = mount('/admin/workflow-templates'));
    await act(async () => Promise.resolve());
    expect(container.textContent).toContain('errors.serverError');
    act(() => root.unmount());
    localStorage.setItem('user', JSON.stringify({ role: 'staff', policy_modules: ['*'], policy_permissions: [{ module: '*', action: '*' }] }));
    window.fetch = jest.fn();
    ({ container, root } = mount('/admin/workflow-templates'));
    await act(async () => Promise.resolve());
    expect(container.textContent).toContain('admin.messages.permissionDenied');
    expect(window.fetch).not.toHaveBeenCalled();
  });

  // The write routes refuse unknown fields, so each body may only carry what that route accepts.
  const body = async (area, action) => JSON.parse((await executeWrite(area, action)).calls[0][1].body);

  test('a new API token sends its scopes as a list', async () => {
    const sent = await body('api-tokens', 'create');
    expect(sent).toEqual({ name: 'value', scopes: ['value'], expires_in_days: 1 });
  });

  test.each([
    ['organizations', 'update', ['code', 'org_type']],
    ['materials-recipes', 'create', ['is_active']],
    ['materials-recipes', 'update', ['project_id']],
    ['maintenance', 'create', ['status', 'actual_hours', 'actual_cost', 'completion_date', 'completion_notes']],
    ['variations', 'create', ['recommended_amount']],
    ['commercial-contracts', 'create', ['status']],
    ['subcontractor-verifications', 'create', ['status']],
    ['webhooks', 'update', ['project_ids']],
  ])('%s %s omits fields its route refuses', async (area, action, refused) => {
    const sent = await body(area, action);
    refused.forEach(key => expect(sent).not.toHaveProperty(key));
    // After a create the form is empty again: fields only the update route takes must not be offered.
    if (action === 'create') refused.forEach(key => expect(container.querySelector(`form.admin-form #admin-${key}`)).toBeNull());
  });

  test('fields the update route refuses are read-only while editing', async () => {
    window.fetch.mockResolvedValue(response(200, { success: true, data: [{ id: 41, code: 'ORG', org_type: 'supplier', name_en: 'A', name_ar: 'B' }] }));
    ({ container, root } = mount('/admin/organizations'));
    await act(async () => Promise.resolve());
    await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'common.edit').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(container.querySelector('#admin-code').disabled).toBe(true);
    expect(container.querySelector('#admin-org_type').disabled).toBe(true);
    expect(container.querySelector('#admin-name_en').disabled).toBe(false);
  });

  test('the stock documents area keeps its access rule and leads to the stock documents screen', async () => {
    expect(permittedAdminAreas(signIn('storekeeper', ['inventory:view', 'inventory:create']))).toEqual(['inventory-documents']);
    window.fetch.mockResolvedValue(response(200, { success: true, data: [] }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    act(() => root.render(<MemoryRouter initialEntries={['/admin/inventory-documents']}><Routes><Route path="/admin/:area" element={<AdminWorkspace />} /><Route path="/inventory/documents" element={<p>stock documents</p>} /></Routes></MemoryRouter>));
    expect(container.textContent).toBe('stock documents');
  });

  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  const serve = (lists, writes = {}) => window.fetch.mockImplementation(async (url, options = {}) => {
    const { pathname } = new URL(String(url), 'http://localhost');
    const path = pathname.replace(/^\/api/, '');
    return (options.method || 'GET') === 'GET' ? response(200, { success: true, data: lists[path] || [] }, String((lists[path] || []).length)) : response(200, { success: true, data: writes[path] || {} });
  });
  const optionsOf = id => [...container.querySelectorAll(`#${id} option`)].map(option => option.textContent);
  const writesOf = () => window.fetch.mock.calls.filter(([, options = {}]) => options.method && options.method !== 'GET').map(([url, options]) => [options.method, new URL(String(url), 'http://localhost').pathname, options.body && JSON.parse(options.body)]);

  test('a subcontract is filled from names: project, subcontractor and the BOQ items of that project', async () => {
    serve({ '/projects': [{ id: 7, code: 'P-7', name: 'Tower' }, { id: 8, code: 'P-8', name: 'Mall' }], '/subcontractors': [{ id: 3, code: 'S-3', name_en: 'Steel Co' }], '/boq/items/7': [{ id: 21, code: 'B-1', description: 'Slabs' }] });
    ({ container, root } = mount('/admin/subcontractor-contracts?project_id=7'));
    await settle();
    expect(container.querySelector('#admin-project_id').value).toBe('7'); // the project the screen is on
    expect(optionsOf('admin-subcontractor_id')).toContain('S-3 - Steel Co');
    expect(optionsOf('admin-boq_item_id')).toContain('B-1 - Slabs');
    await act(async () => { setValue(container.querySelector('#admin-subcontractor_id'), '3'); setValue(container.querySelector('#admin-boq_item_id'), '21'); });
    await act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(writesOf()[0]).toEqual(['POST', '/api/subcontractors/contracts', { project_id: 7, subcontractor_id: 3, boq_item_id: 21 }]);
    await settle();
    await act(async () => setValue(container.querySelector('#admin-boq_item_id'), '21'));
    await act(async () => setValue(container.querySelector('#admin-project_id'), '8'));
    expect(container.querySelector('#admin-boq_item_id').value).toBe('');
  });

  test('a list the role may not read leaves a number field, not a failing request', async () => {
    signIn('quantity_surveyor', ['commercial:view', 'commercial:create', 'projects:view']);
    serve({ '/projects': [{ id: 7, code: 'P-7', name: 'Tower' }] });
    ({ container, root } = mount('/admin/commercial-contracts?project_id=7'));
    await settle();
    expect(container.querySelector('#admin-client_id').type).toBe('number');
    expect(window.fetch.mock.calls.some(([url]) => String(url).includes('/clients'))).toBe(false);
  });

  test('a recipe keeps its lines as rows; a removed line is deleted, an incomplete one is not sent', async () => {
    const lines = [{ id: 1, material_id: 5, material_code: 'CEM', material_name_en: 'Cement', factor_per_unit: '7.5', wastage_pct: '3', unit: 'bag' }, { id: 2, material_id: 6, material_code: 'SND', material_name_en: 'Sand', factor_per_unit: '0.4', wastage_pct: '0', unit: 'm3' }];
    serve({ '/materials/recipes': [{ id: 41, name: 'Mix', is_active: true, lines }] });
    ({ container, root } = mount('/admin/materials-recipes'));
    await settle();
    await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'common.edit').click());
    expect(container.querySelector('#admin-lines').textContent).toContain('CEM - Cement');
    await act(async () => container.querySelectorAll('.stock-remove')[1].click());
    const submit = () => act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const factor = () => container.querySelector('#admin-lines input[type="number"]');
    await act(async () => setValue(factor(), ''));
    await submit();
    expect(writesOf()).toEqual([]);
    expect(container.querySelector('.alert-danger').textContent).toBe('admin.lookup.linesIncomplete');
    await act(async () => setValue(factor(), '8'));
    await submit();
    expect(writesOf().map(([method, path]) => `${method} ${path}`)).toEqual(['PUT /api/materials/recipes/41', 'DELETE /api/materials/recipes/41/lines/2']);
    expect(writesOf()[0][2].lines).toEqual([{ material_id: 5, factor_per_unit: 8, wastage_pct: 3, unit: 'bag', notes: null }]);
  });

  test('clearing the projects of a webhook sends that, an untouched empty list is left out', async () => {
    serve({ '/v1/webhooks': [{ id: 41, url: 'https://example.test/hook', events: ['rfi.*'], project_ids: [7], is_active: true }], '/projects': [{ id: 7, code: 'P-7', name: 'Tower' }] });
    ({ container, root } = mount('/admin/webhooks'));
    await settle();
    await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'common.edit').click());
    await settle();
    await act(async () => container.querySelector('#admin-project_ids input:checked').click());
    await act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(writesOf()[0][2]).toMatchObject({ events: ['rfi.*'], project_ids: null });
  });

  test('users: an administrator and the CEO create accounts; someone without auth:create gets no form', async () => {
    const { calls } = await executeWrite('users', 'create');
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toMatch(/\/api\/auth\/register$/);
    const body = JSON.parse(calls[0][1].body);
    expect(Object.keys(body).sort()).toEqual(['all_projects', 'email', 'name', 'password', 'role']);
    act(() => root.unmount()); container.remove();

    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner_ceo', policy_modules: ['users', 'auth'], policy_permissions: [{ module: 'auth', action: 'create' }, ...['view', 'create', 'edit', 'delete'].map(action => ({ module: 'users', action }))] }));
    ({ container, root } = mount('/admin/users'));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.querySelector('form.admin-form')).not.toBeNull();
    act(() => root.unmount()); container.remove();

    localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner_ceo', policy_modules: ['users'], policy_permissions: ['view', 'create', 'edit'].map(action => ({ module: 'users', action })) }));
    ({ container, root } = mount('/admin/users'));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(container.querySelector('form.admin-form')).toBeNull();
  });
  test('users: editing shows the email read-only and no password', async () => {
    const { calls } = await executeWrite('users', 'update');
    expect(calls).toHaveLength(1);
    const body = JSON.parse(calls[0][1].body);
    expect(body).not.toHaveProperty('password');
    expect(body).not.toHaveProperty('email');
  });

  async function editForm(area, row, changes) {
    window.fetch.mockImplementation(async (url, options = {}) => response(200, { success: true, data: (options.method || 'GET') === 'GET' ? [row] : row }, '1'));
    ({ container, root } = mount(`/admin/${area}?project_id=7`));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'common.edit').click());
    for (const [name, value] of Object.entries(changes)) await act(async () => setValue(container.querySelector(`#admin-${name}`), value));
    await act(async () => container.querySelector('form.admin-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const put = window.fetch.mock.calls.find(([, options = {}]) => options.method === 'PUT');
    return put && JSON.parse(put[1].body);
  }

  test('an emptied contract percentage is saved as 0 and the field says so', async () => {
    const sent = await editForm('commercial-contracts', { id: 41, contract_number: 'C-1', title: 'Main', client_id: 41, original_value: 100, retention_percent: '10.000', advance_percent: '5.000', status: 'active' }, { retention_percent: '', advance_percent: '' });
    expect(sent).toMatchObject({ retention_percent: 0, advance_percent: 0 });
  });

  test.each([
    ['numbering', { id: 41, doc_type: 'rfi', seq_pad: 4, rev_prefix: 'R' }, { rev_prefix: 'TOOLONG' }],
    ['numbering', { id: 41, doc_type: 'rfi', seq_pad: 4, rev_prefix: 'R' }, { seq_pad: '2.5' }],
    ['maintenance', { id: 41, asset_id: 41, scheduled_date: '2026-12-01', interval_value: 3 }, { interval_value: '1.5' }],
  ])('%s: a value the API refuses is stopped in the form', async (area, row, changes) => {
    expect(await editForm(area, row, changes)).toBeUndefined();
    expect(container.querySelector(`#admin-${Object.keys(changes)[0]}`).getAttribute('aria-invalid')).toBe('true');
  });

  test('replenishment policies are words, and an edit keeps the limits the form does not show', async () => {
    const row = { id: 41, rule_key: 'replenishment_policy:material:9', material_code: 'CEM', material_name_en: 'Cement', rule_value: { mode: 'auto_draft_po', authority_ceiling: 5000, target_max_stock: 80, enabled: false }, is_active: true, updated_at: '2026-12-01' };
    const sent = await editForm('replenishment', row, { mode: 'alert_only' });
    expect(sent).toEqual({ scope: 'material', ref: '9', mode: 'alert_only', authority_ceiling: 5000, target_max_stock: 80, enabled: false });
    const cells = [...container.querySelectorAll('tbody td')].map(cell => cell.textContent);
    expect(cells.slice(0, 4)).toEqual(['admin.options.material: CEM - Cement', 'admin.options.auto_draft_po · admin.replenishment.ceiling · admin.replenishment.maxStock', 'common.no', '01/12/2026']);
  });
});
