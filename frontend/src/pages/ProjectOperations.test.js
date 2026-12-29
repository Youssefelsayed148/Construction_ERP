import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProjectOperations from './ProjectOperations';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({
  t: (key) => key,
}) }));
jest.mock('../components/project/ProcurementWorkspace', () => () => <div>procurement workspace</div>);
jest.mock('../components/project/ProjectFinanceWorkbench', () => () => <div>finance workbench</div>);
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('project operations localization', () => {
  let container; let root; let previousFetch;
  beforeEach(() => {
    previousFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ data: [] }) }));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; document.documentElement.lang = 'en'; });

  const renderPage = async (tab = 'materials') => {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={[`/projects/17/operations?tab=${tab}`]}><Routes>
        <Route path="/projects/:id/operations" element={<ProjectOperations />} />
      </Routes></MemoryRouter>);
    });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };

  test('renders translated project operations labels and materials fields', async () => {
    global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => ({ data: String(url).includes('/materials/requirements') ? [{
      id: 1, material_code: 'C35', material_name_en: 'Concrete', gross_requirement: 100, already_consumed: 20, source_activity_date: '2027-02-20', required_date: '2027-02-10',
    }] : String(url).includes('/warehouses') ? [{ id: 2, name_en: 'Main warehouse', name_ar: 'المخزن الرئيسي', project_name_en: 'Tower', project_name_ar: 'البرج' }] : [] }) }));
    await renderPage();

    expect(container.textContent).toContain('projects.operations.fields.material');
    expect(container.textContent).toContain('projects.operations.fields.needDate');
    expect(container.textContent).toContain('Concrete');
    expect([...container.querySelectorAll('tbody tr td')].map((cell) => cell.textContent)).toEqual(expect.arrayContaining(['100', '20']));
    // the need date is the activity start less the supplier lead time
    expect(container.querySelector('tbody tr td:last-child').textContent).toContain('10');
    expect(container.querySelector('tbody tr td:last-child').textContent).not.toContain('20/');
    const previousLang = document.documentElement.lang;
    document.documentElement.lang = 'ar';
    act(() => root.unmount()); root = createRoot(container);
    await renderPage('inventory');
    expect(container.textContent).toContain('المخزن الرئيسي');
    expect(container.textContent).toContain('البرج');
    document.documentElement.lang = previousLang;
  });

  test('loads only the sections the role may open, and a section it may not open falls back', async () => {
    window.localStorage.setItem('user', JSON.stringify({ role: 'planning_engineer', policy_modules: ['materials', 'procurement'],
      policy_permissions: [{ module: 'materials', action: 'view', project_id: 17 }, { module: 'procurement', action: 'view', project_id: null }, { module: 'finance', action: 'view', project_id: 99 }] }));
    try {
      await renderPage('finance');
      expect(container.textContent).toContain('procurement workspace');
      expect(global.fetch.mock.calls.map(([url]) => String(url)).filter((url) => /finance|warehouses|invoices|commercial/.test(url))).toEqual([]);
    } finally { window.localStorage.clear(); }
  });

  test('who works on claims without the finance section finds the finance records under budget and forecast', async () => {
    const open = async (grants) => {
      window.localStorage.setItem('user', JSON.stringify({ role: 'x', policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: null })) }));
      act(() => root.unmount()); root = createRoot(container);
      await renderPage('commercial');
    };
    try {
      await open([['procurement', 'view'], ['commercial', 'view']]);
      expect(container.textContent).toContain('finance workbench');
      await open([['procurement', 'view'], ['commercial', 'view'], ['finance', 'view']]);
      expect(container.textContent).not.toContain('finance workbench');
    } finally { window.localStorage.clear(); }
  });

  test('shows a localized load error without exposing raw server text', async () => {
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes('/materials/requirements')) throw new Error('raw database detail');
      return { ok: true, json: async () => ({ data: [] }) };
    });
    await renderPage();

    expect(container.textContent).toContain('projects.operations.loadError');
    expect(container.textContent).not.toContain('raw database detail');
    expect(container.querySelector('[role="alert"] button')).toBeTruthy();
  });
});
