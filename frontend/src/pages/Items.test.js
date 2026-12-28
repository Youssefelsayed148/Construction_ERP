import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import Items from './Items';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key, locale: 'en' }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('Items list', () => {
  let container; let root;
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const signIn = (actions) => localStorage.setItem('user', JSON.stringify({ role: 'storekeeper', policy_modules: ['items'],
    policy_permissions: actions.map((action) => ({ module: 'items', action })) }));
  const render = async () => { await act(async () => root.render(<MemoryRouter><Items /></MemoryRouter>)); await flush(); };
  const actions = () => [...container.querySelectorAll('.cell-actions button')].map((button) => button.getAttribute('aria-label'));

  beforeEach(() => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, headers: new Headers(),
      json: async () => ({ success: true, data: [{ id: 4, code: 'CEM-1', name_en: 'Cement', category: 'raw_material', unit: 'bag', is_active: true }] }) }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); delete global.fetch; localStorage.clear(); });

  test('a view-only storekeeper opens an item without being offered changes', async () => {
    signIn(['view']); await render();
    expect(container.querySelector('.page-header .btn')).toBeNull();
    expect(actions()).toEqual(['common.view']);
    await act(async () => container.querySelector('.cell-actions button').click()); await flush();
    expect(container.querySelector('.modal fieldset').disabled).toBe(true);
    expect(container.querySelector('.modal-footer .btn-primary')).toBeNull();
  });

  test('with the grants every change is offered; rows carry their id and column names', async () => {
    signIn(['view', 'create', 'edit', 'delete']); await render();
    expect(container.querySelector('.page-header .btn')).not.toBeNull();
    expect(actions()).toEqual(['common.edit', 'common.delete']);
    const row = container.querySelector('tr[data-item-id="4"]');
    expect(row.querySelector('.cell-title').textContent).toBe('Cement');
    expect([...row.querySelectorAll('[data-label]')].map((cell) => cell.dataset.label)).toEqual(['common.code', 'common.category', 'common.unit', 'common.status']);
  });

  test('whoever may open the stock documents finds them from here', async () => {
    signIn(['view']); await render();
    expect(container.querySelector('a[href="/inventory/documents"]')).toBeNull();
    act(() => root.unmount()); root = createRoot(container);
    localStorage.setItem('user', JSON.stringify({ role: 'storekeeper', policy_modules: ['items', 'inventory'],
      policy_permissions: [{ module: 'items', action: 'view' }, { module: 'inventory', action: 'view' }, { module: 'inventory', action: 'create' }] }));
    await render();
    expect(container.querySelector('a[href="/inventory/documents"]')).not.toBeNull();
  });

  test('Save submits the form, so the browser checks its required fields', async () => {
    signIn(['view', 'create']); await render();
    await act(async () => container.querySelector('.page-header button').click()); await flush();
    const save = container.querySelector('.modal-footer .btn-primary');
    expect(save.type).toBe('submit');
    expect(save.form).toBe(container.querySelector('.modal form'));
    expect(container.querySelector('#item-name-en').required).toBe(true);
  });
});
