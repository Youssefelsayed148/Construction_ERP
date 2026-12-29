import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../../i18n/LocaleContext';
import { ProjectAccessCard, UserAccessDialog } from './ProjectAccess';

jest.mock('../../services/apiClient', () => ({ ...jest.requireActual('../../services/apiClient'), apiFetch: jest.fn() }));
const { apiFetch } = require('../../services/apiClient');

const grants = (list, project_id = null) => list.map((g) => { const [module, action] = g.split(':'); return { module, action, project_id }; });
const coo = { id: 1, role: 'coo', policy_modules: ['team', 'projects', 'organizations'], policy_permissions: grants(['team:view', 'team:create', 'team:delete', 'projects:view', 'organizations:view', 'organizations:edit']) };
const pm = { id: 2, role: 'project_manager', policy_modules: ['team'], policy_permissions: grants(['team:view', 'team:create', 'team:delete'], 5) };
const people = [
  { id: 10, name: 'Mona', role: 'site_engineer', all_projects: true, organizations: [] },
  { id: 11, name: 'Client Co user', role: 'client_executive', all_projects: false, organizations: [] },
];
const seats = [{ id: 7, user_id: 2, user_name: 'Me', role_key: 'project_manager', legacy_role: 'project_manager', project_id: 5, project_name: 'P5' },
  { id: 8, user_id: 12, user_name: 'Ali', role_key: 'site_engineer', legacy_role: 'site_engineer', project_id: 5, project_name: 'P5' }];

global.IS_REACT_ACT_ENVIRONMENT = true;
let container; let root;
const flush = () => act(async () => { for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 5)); });
const render = async (node) => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  await act(async () => root.render(<MemoryRouter><LocaleProvider initialLocale="en">{node}</LocaleProvider></MemoryRouter>));
  await flush();
};
const button = (text) => [...container.querySelectorAll('button')].filter((b) => b.textContent.trim() === text);
const choose = async (id, value) => {
  const input = container.querySelector(`#${id}`);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush();
};
const posted = () => JSON.parse(apiFetch.mock.calls.find(([, o]) => o?.method === 'POST')[1].body);

beforeEach(() => {
  localStorage.setItem('locale', 'en');
  apiFetch.mockReset().mockImplementation(async (url, options) => {
    const path = String(url);
    const data = options?.method ? {} : path.includes('candidates') ? people : path.includes('/organizations?') ? [{ id: 3, name_en: 'Acme', org_type: 'client', status: 'active' }, { id: 4, name_en: 'Steel', org_type: 'supplier' }] : path.includes('/organizations/team') ? seats : [{ id: 5, code: 'P5', name_en: 'P5' }];
    const body = { success: true, data };
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) };
  });
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

test('a project manager gives access on the project but cannot remove themself or limit anyone', async () => {
  await render(<ProjectAccessCard projectId={5} user={pm} />);
  expect(button('Remove access')).toHaveLength(1);
  await act(async () => button('Give access')[0].click());
  await flush();
  await choose('access-user', '10');
  expect(container.querySelector('#access-role').value).toBe('site_engineer');
  expect([...container.querySelector('#access-role').options].map((o) => o.value)).not.toContain('owner_ceo');
  expect(container.querySelector('.access-check')).toBeNull();
  await act(async () => container.querySelector('button[type=submit]').click());
  await flush();
  expect(posted()).toEqual({ project_id: 5, user_id: 10, role_key: 'site_engineer', organization_id: null, expires_at: null });
});

test('the COO limits someone who sees every project', async () => {
  await render(<ProjectAccessCard projectId={5} user={coo} />);
  await act(async () => button('Give access')[0].click());
  await flush();
  await choose('access-user', '10');
  await act(async () => container.querySelector('button[type=submit]').click());
  await flush();
  expect(posted().limit_to_projects).toBe(true);
});

test('a portal person needs an organization of their own kind', async () => {
  await render(<ProjectAccessCard projectId={5} user={coo} />);
  await act(async () => button('Give access')[0].click());
  await flush();
  await choose('access-user', '11');
  expect([...container.querySelector('#access-organization').options].map((o) => o.textContent)).toEqual(expect.arrayContaining(['Acme']));
  expect(container.querySelector('#access-organization').textContent).not.toContain('Steel');
  expect(container.querySelector('button[type=submit]').disabled).toBe(true);
  await choose('access-organization', '3');
  await act(async () => container.querySelector('button[type=submit]').click());
  await flush();
  expect(posted()).toMatchObject({ user_id: 11, organization_id: 3, role_key: 'client_executive' });
});

test('without team:view the card is absent; the user dialog lists projects', async () => {
  await render(<ProjectAccessCard projectId={6} user={pm} />);
  expect(container.textContent).toBe('');
  act(() => root.unmount()); container.remove();
  await render(<UserAccessDialog user={coo} person={{ id: 12, name: 'Ali', role: 'site_engineer' }} onClose={() => {}} />);
  expect(container.textContent).toContain('P5');
  expect(button('Give all projects')).toHaveLength(1);
});
