import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Items from './Items';
import Assets from './Assets';
import AgentActivity from './AgentActivity';
import ProjectDetail from './ProjectDetail';
import QHSE from './QHSE';
import Clients from './Clients';
import { signInAs } from '../testUtils/session';

// Create/edit bodies must match the route schemas, which refuse empty strings and nulls for unset fields.
jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key, locale: 'en' }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('form payloads', () => {
  let container; let root; let previousFetch; let rows;
  beforeEach(() => {
    signInAs();
    previousFetch = global.fetch; rows = {};
    window.localStorage.setItem('token', 'test-token');
    global.fetch = jest.fn(async (url) => ({
      ok: true, status: 200, headers: new Headers(),
      json: async () => ({ success: true, data: rows[String(url).split('/api')[1].split('?')[0]] || [] }),
    }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });

  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const render = async (page, path = '/') => { await act(async () => { root.render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>); }); await flush(); };
  const click = async (node) => { await act(async () => { node.click(); }); await flush(); };
  const type = async (node, value) => act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const posted = () => JSON.parse(global.fetch.mock.calls.find(([, o]) => o?.method === 'POST')[1].body);
  const save = () => click(container.querySelector('.modal-footer .btn-primary'));

  test('a new item without a sub-category omits it', async () => {
    await render(<Items />);
    await click(container.querySelector('button.btn-primary'));
    const inputs = [...container.querySelectorAll('.modal input.form-input:not([disabled])')];
    await type(inputs[0], 'Sand'); await type(inputs[1], 'رمل');
    await save();
    expect(posted()).toEqual({ category: 'raw_material', unit: 'piece', name_en: 'Sand', name_ar: 'رمل', description: '', is_active: true });
  });

  test('a new asset with blank amounts and purchase date sends none of them', async () => {
    await render(<Assets />);
    await click(container.querySelector('button.btn-primary'));
    const inputs = [...container.querySelectorAll('.modal input.form-input:not([disabled])')];
    await type(inputs[0], 'Crane'); await type(inputs[1], 'رافعة');
    await save();
    const body = posted();
    expect(body).not.toHaveProperty('purchase_cost');
    expect(body).not.toHaveProperty('hourly_rate');
    expect(body).not.toHaveProperty('daily_rate');
    expect(body).toMatchObject({ name_en: 'Crane', purchase_date: null, current_project_id: null });
  });

  test('an agent decision without a comment sends an empty string', async () => {
    rows['/agent/requests'] = [{ id: 3, tool: 'x', requesting_user_id: 2, required_approver_role: 'owner' }];
    await render(<AgentActivity />);
    await click([...container.querySelectorAll('button')].find((button) => button.textContent.includes('agents.system.reject')));
    expect(posted()).toEqual({ decision: 'reject', comment: '' });
  });

  test('nobody is offered a decision on their own agent request', async () => {
    rows['/agent/requests'] = [{ id: 3, tool: 'x', requesting_user_id: 1, required_approver_role: 'owner' }];
    await render(<AgentActivity />);
    expect(container.querySelector('[data-item-id="3"]')).not.toBeNull();
    expect([...container.querySelectorAll('button')].some((button) => button.textContent.includes('agents.system.reject'))).toBe(false);
  });

  test('editing a project without dates sends them as null', async () => {
    rows['/projects/7'] = { id: 7, name_en: 'Tower', name_ar: 'برج', status: 'planning', project_type: 'residential', phases: [], team: [], milestones: [] };
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7']}><Routes><Route path="/projects/:id" element={<ProjectDetail />} /></Routes></MemoryRouter>); });
    await flush();
    await click([...container.querySelectorAll('button')].find((button) => button.textContent.includes('projects.system.edit')));
    await save();
    const body = JSON.parse(global.fetch.mock.calls.find(([, o]) => o?.method === 'PUT')[1].body);
    expect(body).toMatchObject({ start_date: null, expected_completion: null, client_id: null, project_manager_id: null });
  });

  test('a quality test with a cleared date omits the date', async () => {
    await render(<QHSE />, '/?tab=tests');
    await click([...container.querySelectorAll('button')].find((button) => button.textContent.includes('qhse.system.logTest')));
    await type(container.querySelector('.modal input.form-input'), 'Slump');
    await type(container.querySelector('.modal input[type="date"]'), '');
    await save();
    expect(posted()).not.toHaveProperty('test_date');
    expect(posted()).toMatchObject({ test_type: 'Slump', result: 'pending' });
  });

  test('a client with a cleared credit limit sends zero', async () => {
    await render(<Clients />);
    await click(container.querySelector('button.btn-primary'));
    await type(container.querySelector('.modal input[type="number"]'), '');
    const form = container.querySelector('.modal form');
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await flush();
    expect(posted().credit_limit).toBe(0);
  });
});
