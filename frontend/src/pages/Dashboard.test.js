import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Dashboard, { RoleDashboardSection } from './Dashboard';
import { translate as mockTranslate } from '../i18n/translate';
import mockEn from '../locales/en/dashboard.json';
import mockAr from '../locales/ar/dashboard.json';
import mockEnEnums from '../locales/en/enums.json';
import mockArEnums from '../locales/ar/enums.json';
import { formatNumber } from '../utils/formatters';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'ar', dir: 'rtl',
  t: (key, params) => mockTranslate({ en: { dashboard: mockEn, enums: mockEnEnums }, ar: { dashboard: mockAr, enums: mockArEnums } }, 'ar', key, params),
}) }));
jest.mock('react-router-dom', () => ({ Link: ({ to, children }) => <a href={to}>{children}</a> }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('role dashboard system language', () => {
  let container; let root;
  beforeEach(() => { document.documentElement.lang = 'ar'; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); document.documentElement.lang = 'en'; });
  test('CEO widgets show Arabic titles, fields and role, with isolated negative values', () => {
    const widgets = [
      { key: 'portfolio', title: 'Portfolio', data: { projects: 2, active: 1, avg_completion: 50 } },
      { key: 'procurement_exposure', title: 'Procurement exposure', data: { issued_pos: 2, open_commitment: -1250 } },
      { key: 'quality_safety_risks', title: 'Quality & safety risks', data: { open_ncrs: 1, open_punch: 2, open_incidents: 3 } },
      { key: 'financial_position', title: 'Financial position', data: { invoiced: 100, collected: 150, outstanding: -50 } },
    ];
    act(() => root.render(<RoleDashboardSection dash={{ role: 'owner_ceo', widgets }} />));
    expect(container.textContent).not.toMatch(/[A-Za-z_]|⟦/);
    expect(container.textContent).toContain('المالك');
    expect(container.textContent).toContain(mockAr.widgets.financial_position.title);
    expect([...container.querySelectorAll('bdi')].some(node => node.textContent === formatNumber(-50, { locale: 'ar' }))).toBe(true);
    expect(container.querySelector('[dir="rtl"]')).not.toBeNull();
  });
  test('unknown widget keeps its backend English fallback; stored notes are untouched', () => {
    act(() => root.render(<RoleDashboardSection dash={{ role: 'owner_ceo', widgets: [{ key: 'future_widget', title: 'Future fallback', data: {} }], sticky_notes: [{ id: 1, text: 'Owner entered English note', scope: 'personal' }] }} />));
    expect(container.textContent).toContain('Future fallback');
    expect(container.textContent).toContain('Owner entered English note');
    expect(container.textContent).not.toContain('personal');
  });
  test('project-manager source and nested quantity fields stay Arabic', () => {
    act(() => root.render(<RoleDashboardSection dash={{ role: 'project_manager', widgets: [{ key: 'progress', title: 'Progress', data: { avg_percent: 25, source: 'quantities', pending: { measurements: 2, quantity: -12 } } }] }} />));
    expect(container.textContent).not.toMatch(/[A-Za-z_]|⟦|\[object/);
    expect(container.textContent).toContain(mockAr.widgets.fields.measurements);
  });
});

describe('dashboard that could not be loaded completely', () => {
  let container; let root; let previousFetch;
  beforeEach(() => { previousFetch = global.fetch; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; });
  const show = async (overviewStatus) => {
    global.fetch = jest.fn(async (url) => new Response(JSON.stringify({ success: !String(url).endsWith('/overview'), data: {} }), { status: String(url).endsWith('/overview') ? overviewStatus : 200, headers: { 'Content-Type': 'application/json' } }));
    await act(async () => root.render(<Dashboard />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };
  test('a server failure is announced with a retry instead of passing as zeros', async () => {
    await show(500);
    const alert = container.querySelector('[role="alert"]');
    expect(alert.textContent).toContain(mockAr.partlyFailed);
    const before = global.fetch.mock.calls.length;
    await act(async () => { alert.querySelector('button').click(); });
    expect(global.fetch.mock.calls.length).toBeGreaterThan(before);
  });
  test('the projects at risk are named, not only counted', async () => {
    global.fetch = jest.fn(async (url) => new Response(JSON.stringify({ success: true, data: String(url).endsWith('/overview')
      ? { health: { projects_at_risk: 1 }, projects_at_risk: [{ id: 5, code: 'P-5', name_ar: 'برج', completion_percentage: 20, expected_completion: '2026-12-30' }] } : {} }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await act(async () => root.render(<Dashboard />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[aria-labelledby="projects-at-risk"] a').getAttribute('href')).toBe('/projects/5');
    expect(container.querySelector('[aria-labelledby="projects-at-risk"]').textContent).toContain('P-5 - برج');
  });
  test('the missing site report alert opens the daily reports, not the day summary', async () => {
    global.fetch = jest.fn(async (url) => new Response(JSON.stringify({ success: true, data: String(url).includes('alerts')
      ? { stale_site_reports: [{ id: 5, name: 'Tower' }] } : {} }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await act(async () => root.render(<Dashboard />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('a[href^="/projects/5/site"]').getAttribute('href')).toBe('/projects/5/site?tab=reports');
  });
  test('a section the role may not see is not an error', async () => {
    await show(403);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
