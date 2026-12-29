// Every section of the project pages: a load that fails is said and tried again, never shown as an empty list, and the
// buttons follow the grants of the role.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { signInAs } from '../testUtils/session';
import { hasProjectPermission, openSection, pageSections } from '../utils/projectNav';
import BOQ from './BOQ';
import Handover from './Handover';
import HSE from './HSE';
import ProjectDetail from './ProjectDetail';
import ProjectDocuments from './ProjectDocuments';
import QHSE from './QHSE';
import Reports from './Reports';
import Schedule from './Schedule';
import SiteManagement from './SiteManagement';
import UnitsSales from './UnitsSales';
import WorkOrders from './WorkOrders';

jest.mock('../hooks/useLocale', () => {
  const mockLocale = { locale: 'en', t: (key) => key }; // one object: a new t on every render would load for ever
  return { useLocale: () => mockLocale };
});
jest.mock('../services/siteReportQueue', () => ({
  currentQueueOwnerId: () => null, isRetryableSyncError: () => false, notifySiteReportQueueChanged: () => {},
  siteReportQueueStore: { list: async () => [] }, syncQueuedSiteReports: async () => ({ synced: 0 }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

const PAGES = { boq: BOQ, handover: Handover, hse: HSE, qhse: QHSE, documents: ProjectDocuments, reports: Reports, schedule: Schedule, site: SiteManagement, units: UnitsSales, 'work-orders': WorkOrders };
// [page, section, the words of the button that adds a record, its grant]
const SECTIONS = [
  ['boq', '', 'boq.system.addItem', 'boq:create'],
  ['units', '', 'projects.system.addBuilding', 'sales:create'],
  ['work-orders', '', 'workorders.system.newWorkOrder', 'work-orders:create'],
  ['schedule', 'activities', 'schedule.system.newActivity', 'schedule:create'],
  ['schedule', 'links', 'schedule.links.add', 'schedule:create'],
  ['schedule', 'wbs', 'schedule.wbs.add', 'projects:create'],
  ['schedule', 'calendars', 'schedule.calendars.add', 'schedule:create'],
  ['schedule', 'views', null],
  ['schedule', 'baselines', 'schedule.system.capture', 'schedule:create'],
  ['site', 'reports', 'site.system.fileTodaySReport', 'site:create'],
  ['site', 'instructions', 'site.system.issueInstruction', 'site:create'],
  ['site', 'visits', 'site.system.logVisit', 'site:create'],
  ['qhse', 'ncrs', 'qhse.system.raiseNcr', 'qhse:create'],
  ['qhse', 'tests', 'qhse.system.logTest', 'qhse:create'],
  ['qhse', 'wirs', 'qhse.system.newWir', 'qhse:create'],
  ['qhse', 'itp', 'qhse.system.newItp', 'qhse:create'],
  ['qhse', 'punch', 'qhse.system.newPunchItem', 'qhse:create'],
  ['qhse', 'inspections', 'qhse.system.newInspection', 'qhse:create'],
  ['qhse', 'capa', 'qhse.system.newAction', 'qhse:create'],
  ['qhse', 'certificates', 'qhse.certificates.create', 'qhse:create'],
  ['qhse', 'mockups', 'qhse.system.proposeMockUp', 'qhse:create'],
  ['qhse', 'calibration', 'qhse.system.recordCalibration', 'qhse:create'],
  ['hse', 'permits', 'hse.system.newPermit', 'hse:create'],
  ['hse', 'incidents', 'hse.system.reportIncident', 'hse:create'],
  ['hse', 'nearmisses', 'hse.system.reportNearMiss', 'hse:create'],
  ['hse', 'dashboard', null],
  ['hse', 'jsa', 'hse.system.new', 'hse:create'],
  ['hse', 'registers', 'hse.system.add', 'hse:create'],
  ['documents', 'library', 'documentControl.system.uploadDocument', 'docs:create'],
  ['documents', 'rfis', 'documentControl.system.raiseRfi', 'docs:create'],
  ['documents', 'submittals', 'documentControl.system.newSubmittal', 'docs:create'],
  ['documents', 'register', 'documentControl.system.registerDocument', 'docs:create'],
  ['documents', 'transmittals', 'documentControl.transmittalForm.new', 'docs:create'],
  ['documents', 'correspondence', 'documentControl.system.newCorrespondence', 'docs:create'],
  ['handover', 'lifecycle', 'handover.system.startHandoverProcess', 'handover:create'],
  ['handover', 'package', null],
  ['handover', 'assets', 'handover.system.newAsset', 'handover:create'],
  ['handover', 'warranties', 'handover.newWarranty', 'handover:create'],
  ['handover', 'claims', 'handover.system.newClaim', 'handover:create'],
  ['reports', '', 'reports.system.saveView', 'reports:create'],
];
const objectPaths = /\/(dashboard|kpis|cpm|summary|catalog|process\/7|package\/7|project-report\/7)(\?|$)/;
const emptyAnswer = (url) => {
  const data = !objectPaths.test(url) ? (/\/reports\/data\//.test(url) ? { rows: [], columns: [] } : [])
    : /kpis/.test(url) ? { project: {} } : /package/.test(url) ? { items: [] } : /process/.test(url) ? { process: null, readiness: { percent: 0 } } : {};
  return { ok: true, status: 200, json: async () => ({ success: true, data }) };
};

let container; let root; let previousFetch;
beforeEach(() => {
  previousFetch = global.fetch;
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); jest.restoreAllMocks(); });

const flush = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const open = async (page, section) => {
  const Page = PAGES[page];
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[`/projects/7/${page}${section ? `?tab=${section}` : ''}`]}><Routes>
      <Route path={`/projects/:id/${page}`} element={<Page />} />
      <Route path="*" element={null} />
    </Routes></MemoryRouter>);
  });
  await flush();
};
const buttons = () => [...container.querySelectorAll('button')].map((button) => button.textContent.trim());

describe.each(SECTIONS)('%s %s', (page, section, add, grant) => {
  test('a failed load is announced, hides the empty text and loads again on request', async () => {
    signInAs();
    let broken = true;
    global.fetch = jest.fn(async (url) => (broken ? { ok: false, status: 500, json: async () => ({ error: 'raw database detail' }) } : emptyAnswer(String(url))));
    await open(page, section);
    const retry = () => [...container.querySelectorAll('[role="alert"] button')];
    expect(retry().length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain('raw database detail');
    expect(container.textContent).not.toMatch(/\.(system\.)?(no[A-Z]|theHandoverPackageIsEmpty|theControlledRegisterIsEmpty)/);
    broken = false;
    for (let i = 0; i < 4 && retry().length; i += 1) {
      const [first] = retry();
      await act(async () => { first.click(); });
      await flush();
    }
    expect(retry()).toHaveLength(0);
  });

  if (!add) return;
  test.each(['owner', 'owner_ceo', 'coo', 'finance_manager', 'projects_director', 'site_manager', 'hse_manager', 'document_controller'])('%s sees the add button only with its grant', async (role) => {
    const user = signInAs(role);
    if (section && openSection(pageSections(user, '7', page), section) !== section) return;
    global.fetch = jest.fn(async (url) => emptyAnswer(String(url)));
    await open(page, section);
    expect(buttons().includes(add)).toBe(hasProjectPermission(user, ...grant.split(':'), 7));
  });
});

describe('site photos', () => {
  const workspace = { activities: { count: 0, items: [] }, manpower: { present: 0 }, equipment: { count: 0 }, deliveries: { grns: 0 }, executed_quantities: { approved_measurements: 0 },
    inspections: { items: [] }, safety: { incidents: 0 }, instructions: { open: 0 }, photos: { count: 0 }, material_readiness: { ready: 0, requirements: 0 } };
  const answer = async (url) => (/\/workspace/.test(url) ? { ok: true, json: async () => ({ success: true, data: workspace }) } : emptyAnswer(String(url)));

  test.each([['site_manager', true], ['construction_manager', true], ['owner_ceo', false], ['finance_manager', false]])('%s: photo upload shown %s', async (role, may) => {
    signInAs(role);
    global.fetch = jest.fn(answer);
    await open('site', 'today');
    expect(container.textContent).toContain('site.workspace.sections.photos');
    expect(buttons().includes('site.system.quickPhoto')).toBe(may);
  });

  test('a daily report offers photos only with the upload grant', async () => {
    global.fetch = jest.fn(answer);
    for (const without of [[], ['documents:create']]) {
      signInAs('site_manager', { without });
      await open('site', 'reports');
      await act(async () => { [...container.querySelectorAll('button')].find((button) => button.textContent.includes('fileTodaySReport')).click(); });
      await flush();
      expect(Boolean(container.querySelector('#site-report-photos'))).toBe(without.length === 0);
      act(() => root.unmount()); root = createRoot(container);
    }
  });
});

describe('project settings', () => {
  const PROJECT = { id: 7, code: 'P7', name: 'برج', name_en: 'Tower', client_id: 3, client_name: 'عميل', client_name_en: 'Client', project_manager_id: 9, project_manager_name: 'Former Manager', status: 'active', project_type: 'residential', address: 'Gate 2', city: 'Giza' };
  const mount = async (project) => {
    global.fetch = jest.fn(async (url, options = {}) => {
      const path = String(url);
      if (options.method === 'PUT') return { ok: true, json: async () => ({ success: true }) };
      if (/assignable-people/.test(path)) return { ok: true, json: async () => ({ success: true, data: [{ id: 4, name: 'منى', name_en: 'Mona', designation: 'Project manager' }] }) };
      if (/\/projects\/7$/.test(path)) return { ok: true, json: async () => ({ success: true, data: { ...project, phases: [], team: [], milestones: [] } }) };
      return emptyAnswer(path);
    });
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7']}><Routes><Route path="/projects/:id" element={<ProjectDetail />} /></Routes></MemoryRouter>); });
    await flush();
    await act(async () => { [...container.querySelectorAll('button')].find((button) => button.textContent.includes('projects.system.editProject') || button.textContent.trim() === 'common.edit' || /edit/i.test(button.textContent)).click(); });
    await flush();
  };

  test('managers come by name and job title, and the current manager stays selected when no longer offered', async () => {
    signInAs('projects_director');
    await mount(PROJECT);
    const urls = global.fetch.mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes('/projects/assignable-people?is_manager=true'))).toBe(true);
    expect(urls.some((url) => url.includes('/hr/employees'))).toBe(false);
    const select = [...container.querySelectorAll('select')].find((node) => [...node.options].some((option) => option.textContent.includes('Mona')));
    expect([...select.options].map((option) => option.textContent)).toContain('Mona — Project manager');
    expect(select.selectedOptions[0].textContent).toBe('Former Manager');
  });

  test('money the API left out is neither shown nor sent', async () => {
    signInAs('projects_director');
    await mount(PROJECT);
    await act(async () => { container.querySelector('.modal-footer .btn-primary').click(); });
    const [, options] = global.fetch.mock.calls.find(([, request]) => request?.method === 'PUT');
    const body = JSON.parse(options.body);
    expect(body).not.toHaveProperty('contract_value');
    expect(body).not.toHaveProperty('budget');
  });
});
