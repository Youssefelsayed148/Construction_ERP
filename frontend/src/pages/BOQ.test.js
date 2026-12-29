import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import BOQ from './BOQ';
import { signInAs } from '../testUtils/session';

// Closeout: BOQ.js used to swallow loadData/loadMasterItems failures with only
// console.error, leaving the user with no visible feedback. This covers the
// loadMasterItems path (triggered when opening the Add Item dialog): the error
// must become visible, localized through the shared errorMessage helper, and
// the dialog must stay open so the user can retry instead of losing the form.
jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key, locale: 'en' }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('BOQ load-error visibility', () => {
  let container; let root; let previousFetch;

  beforeEach(() => {
    signInAs();
    previousFetch = global.fetch;
    window.localStorage.setItem('token', 'test-token');
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear();
  });

  test('a rejected master-items load surfaces a localized error and keeps the Add Item dialog open', async () => {
    global.fetch = jest.fn(async (url) => {
      const path = String(url).split('/api')[1] || String(url);
      if (path.startsWith('/boq/sections/')) {
        return {
          ok: true, status: 200, headers: new Headers(),
          json: async () => ({ success: true, data: [{ id: 1, name_en: 'Civil', name_ar: 'مدني', parent_id: null, sort_order: 0 }] }),
        };
      }
      if (path.startsWith('/boq/items/')) {
        return { ok: true, status: 200, headers: new Headers(), json: async () => ({ success: true, data: [] }) };
      }
      if (path.startsWith('/items?limit=500')) {
        return { ok: false, status: 500, headers: new Headers(), json: async () => ({ success: false, error: 'Master item catalog failed to load' }) };
      }
      throw new Error(`unexpected fetch ${path}`);
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/projects/9/boq']}>
          <Routes><Route path="/projects/:id/boq" element={<BOQ />} /></Routes>
        </MemoryRouter>
      );
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const addItemButton = [...container.querySelectorAll('button')].find((b) => b.textContent.includes('boq.system.addItem'));
    expect(addItemButton).toBeTruthy();
    await act(async () => { addItemButton.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    // The dialog opened and stayed open despite the master-items fetch failing.
    expect(container.textContent).toContain('boq.system.addNewItem');
    // The failure is visible to the user, not just logged.
    expect(container.textContent).toContain('errors.serverError');
  });
});

describe('BOQ form payloads', () => {
  let container; let root; let previousFetch;
  const section = { id: 1, code: 'SEC-001', name_en: 'Civil', name_ar: 'مدني', parent_id: null, sort_order: 0 };
  const item = { id: 5, section_id: 1, code: 'BOQ-0001', description_en: 'Concrete', description_ar: 'خرسانة', unit: 'm3', quantity: '10.000', unit_rate: '0.00', item_master_id: null, type: 'material' };

  beforeEach(async () => {
    signInAs();
    previousFetch = global.fetch;
    window.localStorage.setItem('token', 'test-token');
    global.fetch = jest.fn(async (url) => ({
      ok: true, status: 200, headers: new Headers(),
      json: async () => ({ success: true, data: String(url).includes('/boq/sections/') ? [section] : String(url).includes('/boq/items/') ? [item] : [] }),
    }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/boq']}><Routes><Route path="/projects/:id/boq" element={<BOQ />} /></Routes></MemoryRouter>); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });

  const click = async (node) => act(async () => { node.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  const button = (text) => [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text));
  const type = async (node, value) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const sent = (method) => JSON.parse(global.fetch.mock.calls.find(([, o]) => o?.method === method)[1].body);

  test('item edit sends neither section_id nor project_id and keeps a zero rate', async () => {
    await click([...container.querySelectorAll('span')].find((n) => n.textContent === 'SEC-001').previousElementSibling);
    const row = [...container.querySelectorAll('tr')].find((tr) => tr.textContent.includes('BOQ-0001'));
    await click(row.querySelector('button'));
    expect(container.querySelector('.modal select').disabled).toBe(true);
    await click(container.querySelector('.modal-footer .btn-primary'));
    expect(sent('PUT')).toEqual({ description_en: 'Concrete', description_ar: 'خرسانة', unit: 'm3', quantity: 10, unit_rate: 0, item_master_id: null, type: 'material' });
  });

  test('new item with blank numbers leaves them to the server default', async () => {
    await click(container.querySelector('.project-page-actions .btn-primary'));
    await type(container.querySelector('.modal select'), '1');
    const inputs = container.querySelectorAll('.modal input');
    await type(inputs[0], 'Steel'); await type(inputs[1], 'حديد');
    await click(container.querySelector('.modal-footer .btn-primary'));
    expect(sent('POST')).toEqual({ project_id: 7, section_id: 1, description_en: 'Steel', description_ar: 'حديد', unit: 'm3', item_master_id: null, type: 'material' });
  });

  test('new section with a blank sort order omits it', async () => {
    await click(container.querySelector('.btn-outline'));
    const inputs = container.querySelectorAll('.modal input');
    await type(inputs[0], 'MEP'); await type(inputs[1], 'كهروميكانيك');
    await click(container.querySelector('.modal-footer .btn-primary'));
    expect(sent('POST')).toEqual({ project_id: 7, name_en: 'MEP', name_ar: 'كهروميكانيك', parent_id: null });
  });
});
