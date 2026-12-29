import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useOutletContext } from 'react-router-dom';
import ProjectShell, { ProjectTabs } from './ProjectShell';

let mockUser = { role: 'owner', policy_permissions: [{ module: '*', action: '*', project_id: null }] };
jest.mock('../../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', t: (key, params) => (params?.group ? `${key}:${params.group}` : key) }),
}));
jest.mock('../../services/api', () => ({ authService: { getCurrentUser: () => mockUser } }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('project tabs (effective permission visibility)', () => {
  let container; let root;
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); mockUser = { role: 'owner', policy_permissions: [{ module: '*', action: '*', project_id: null }] }; });

  const render = (user, path, type = 'residential') => {
    mockUser = user;
    const projectId = Number(path.match(/\/projects\/(\d+)/)?.[1] || 5);
    act(() => root.render(<MemoryRouter key={path} initialEntries={[path]}><ProjectTabs projectId={String(projectId)} projectType={type} /></MemoryRouter>));
    const groups = [...container.querySelectorAll('.project-nav-groups a')].map((a) => [a.textContent, a.getAttribute('href')]);
    const subs = [...container.querySelectorAll('.tab-bar-list a')].map((a) => a.getAttribute('href').replace(`/projects/${projectId}/`, ''));
    return { groups, subs, open: container.querySelector('.tab-bar-list a[aria-current="page"]')?.textContent };
  };
  const owner = { role: 'owner', policy_permissions: [{ module: '*', action: '*', project_id: null }] };

  test('two rows: the groups, then the sections of the open group as links', () => {
    const { groups } = render(owner, '/projects/5');
    expect(groups.map((g) => g[0])).toEqual(['overview', 'plan', 'site', 'quality', 'commercial', 'documents', 'handover'].map((k) => `projects.nav.groups.${k}`));
    expect(groups.map((g) => g[1])).toEqual(['', '/schedule', '/site', '/qhse', '/operations', '/documents', '/handover'].map((path) => `/projects/5${path}`));
    expect(container.querySelector('.tab-bar')).toBeNull();
    const { subs, open } = render(owner, '/projects/5/work-orders');
    expect(subs).toEqual(['site?tab=today', 'site?tab=reports', 'site?tab=instructions', 'site?tab=visits', 'work-orders', 'quantities']);
    expect(open).toBe('projects.nav.tabs.workOrders');
    expect(container.querySelector('.project-nav-group.active').textContent).toBe('projects.nav.groups.site');
    expect(container.querySelector('nav.tab-bar').getAttribute('aria-label')).toBe('projects.nav.aria.tabs:projects.nav.groups.site');
  });

  test('the address decides the open section; a rare one joins the row, the others wait under More', () => {
    expect(render(owner, '/projects/5/qhse').open).toBe('projects.nav.sections.qhse.ncrs');
    const { subs, open } = render(owner, '/projects/5/qhse?tab=capa&item=3');
    expect(open).toBe('projects.nav.sections.qhse.capa');
    expect(subs).toContain('qhse?tab=capa');
    expect(subs).not.toContain('qhse?tab=mockups');
    act(() => container.querySelector('.tab-bar-more button').click());
    const link = container.querySelector('.tab-bar-menu a[href="/projects/5/qhse?tab=mockups"]');
    act(() => link.click());
    expect(container.querySelector('.tab-bar-menu')).toBeNull();
    expect(container.querySelector('.tab-bar-list a[aria-current="page"]').textContent).toBe('projects.nav.sections.qhse.mockups');
  });

  test('a project seat shows only its granted destinations for that project', () => {
    const user = { role: 'site_engineer', policy_permissions: [
      { module: 'projects', action: 'view', project_id: 5 },
      { module: 'locations', action: 'view', project_id: 5 },
      { module: 'qhse', action: 'view', project_id: 5 },
    ] };
    const { groups, subs } = render(user, '/projects/5/locations');
    expect(groups.map((group) => group[1])).toEqual(['/projects/5', '/projects/5/locations', '/projects/5/qhse']);
    expect(subs).toEqual(['locations']);
    expect(render(user, '/projects/6').groups).toEqual([]);
  });

  test('HR and unmapped roles do not get a FULL fallback', () => {
    const hr = { role: 'hr_manager', policy_permissions: [{ module: 'projects', action: 'view', project_id: null }] };
    expect(render(hr, '/projects/5').groups.map((group) => group[1])).toEqual(['/projects/5']);
    expect(render({ role: 'future_role', policy_permissions: [] }, '/projects/5').groups).toEqual([]);
  });

  test('commercial sections need the grant of their module; Units & Sales still follows project type and its own grant', () => {
    const buyer = { policy_permissions: [{ module: 'procurement', action: 'view', project_id: 5 }, { module: 'materials', action: 'view', project_id: 5 }, { module: 'finance', action: 'view', project_id: 9 }] };
    expect(render(buyer, '/projects/5/operations').subs).toEqual(['operations?tab=procurement', 'operations?tab=materials']);
    const all = { policy_permissions: [{ module: '*', action: '*', project_id: 5 }] };
    expect(render(all, '/projects/5/operations', 'infrastructure').subs).not.toContain('units');
    expect(render(all, '/projects/5/operations', 'residential').subs).toContain('units');
  });

  describe('header', () => {
    const open = async (path, answer) => {
      window.fetch = jest.fn(answer);
      await act(async () => root.render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/projects/:id" element={<ProjectShell />}><Route path="*" element={<Page />} /></Route></Routes></MemoryRouter>));
      await act(async () => {});
    };
    const Page = () => {
      const { onProjectLoaded } = useOutletContext();
      return <button onClick={() => onProjectLoaded({ id: 5, name_en: 'Tower B' })}>rename</button>;
    };

    test('names the project on every page and follows an edit made on the page', async () => {
      await open('/projects/5/boq', async () => new Response(JSON.stringify({ success: true, data: { id: 5, code: 'P-005', name_en: 'Tower A', project_type: 'residential' } }), { status: 200 }));
      expect(container.querySelector('h1').textContent).toBe('Tower A');
      expect(container.querySelector('header').textContent).toContain('P-005');
      act(() => [...container.querySelectorAll('button')].find((button) => button.textContent === 'rename').click());
      expect(container.querySelector('h1').textContent).toBe('Tower B');
    });

    test('without a connection it shows the project number and keeps the navigation', async () => {
      await open('/projects/5/site', async () => { throw new TypeError('Failed to fetch'); });
      expect(container.querySelector('h1').textContent).toBe('projects.nav.unnamed');
      expect(container.querySelector('.tab-bar-list a[href="/projects/5/site?tab=reports"]')).not.toBeNull();
    });
  });
});
