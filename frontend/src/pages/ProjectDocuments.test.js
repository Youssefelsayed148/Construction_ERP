import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProjectDocuments from './ProjectDocuments';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: require('../testUtils/systemText').systemText }) }));
jest.mock('./DocControlExtended', () => ({ RegisterTab: () => null, TransmittalsTab: () => null, CorrespondenceTab: () => null, DocSearchTab: () => null }));
jest.mock('../components/DocumentUpload', () => function MockDocumentUpload({ onUploaded }) {
  return <button type="button" data-testid="mock-upload" onClick={() => onUploaded({ file_url: '/uploads/register.pdf', file_type: 'pdf', file_size_bytes: 12 })}>Mock uploaded file</button>;
});
jest.mock('../components/ProtectedMedia', () => ({ openProtectedFile: jest.fn() }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('ProjectDocuments RFI impacts', () => {
  let container; let root; let previousFetch;
  beforeEach(() => {
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url, options = {}) => {
      if (options.method === 'POST') return { ok: true, json: async () => ({ success: true, data: { id: 41 } }) };
      if (String(url).includes('/docs/rfis')) return { ok: true, json: async () => ({ success: true, data: [{
        id: 40, rfi_number: 'RFI-040', subject: 'Beam penetration', question: 'Confirm sleeve position.', status: 'open',
        project_location_name: 'East tower', work_package_code: 'WP-23', cost_impact: '1400.50', schedule_impact_days: 3,
      }] }) };
      if (String(url).includes('/locations/project/')) return { ok: true, json: async () => ({ success: true, data: [{ id: 17, code: 'LOC-17', name_en: 'East tower' }] }) };
      if (String(url).includes('/work-packages')) return { ok: true, json: async () => ({ success: true, data: [{ id: 23, code: 'WP-23', name: 'Concrete frame' }] }) };
      return { ok: true, json: async () => ({ success: true, data: [] }) };
    });
    window.localStorage.setItem('token', 'test-token');
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });

  const fill = async (selector, value) => act(async () => {
    const node = container.querySelector(selector);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set;
    setter.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });

  test('raises an RFI with selected project references and nullable cost/schedule impacts', async () => {
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/documents']}><Routes><Route path="/projects/:id/documents" element={<ProjectDocuments />} /></Routes></MemoryRouter>); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const rfisTab = [...container.querySelectorAll('button')].find((button) => button.textContent.includes('RFIs'));
    await act(async () => { rfisTab.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain('documentControl.rfiImpacts.location: East tower');
    expect(container.textContent).toContain('documentControl.rfiImpacts.workPackage: WP-23');
    expect(container.textContent).toContain('documentControl.rfiImpacts.cost: 1400.50');
    expect(container.textContent).toContain('documentControl.rfiImpacts.schedule: 3');

    const raise = [...container.querySelectorAll('button')].find((button) => button.textContent.includes('Raise RFI'));
    await act(async () => { raise.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await fill('.modal input', 'Beam penetration coordination');
    await fill('.modal textarea', 'Confirm sleeve position.');
    const selects = container.querySelectorAll('.modal select');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(selects[0]), 'value').set;
      set.call(selects[1], '17'); selects[1].dispatchEvent(new Event('change', { bubbles: true }));
      set.call(selects[2], '23'); selects[2].dispatchEvent(new Event('change', { bubbles: true }));
    });
    const numbers = container.querySelectorAll('.modal input[type="number"]');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(numbers[0]), 'value').set;
      set.call(numbers[0], '1400.50'); numbers[0].dispatchEvent(new Event('input', { bubbles: true }));
      set.call(numbers[1], '3'); numbers[1].dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...container.querySelectorAll('.modal-footer button')].find((button) => button.textContent.includes('common.save'));
    await act(async () => { save.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const [, options] = global.fetch.mock.calls.find(([, request]) => request.method === 'POST' && String(request.body).includes('Beam penetration coordination'));
    expect(JSON.parse(options.body)).toMatchObject({
      project_id: 7, project_location_id: 17, work_package_id: 23,
      cost_impact: 1400.5, schedule_impact_days: 3,
    });
  });

  test('uploads a document with issue date, controlled-register fields and explicit visibility', async () => {
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/documents']}><Routes><Route path="/projects/:id/documents" element={<ProjectDocuments />} /></Routes></MemoryRouter>); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const upload = [...container.querySelectorAll('button')].find((button) => button.textContent.includes('Upload Document'));
    await act(async () => { upload.click(); });
    await fill('.modal input', 'Issued structural drawing');
    await act(async () => { container.querySelector('[data-testid="mock-upload"]').click(); });
    const selects = container.querySelectorAll('.modal select');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(selects[2]), 'value').set;
      set.call(selects[2], 'drawing'); selects[2].dispatchEvent(new Event('change', { bubbles: true }));
      set.call(selects[4], 'public'); selects[4].dispatchEvent(new Event('change', { bubbles: true }));
      set.call(selects[5], 'consultant'); selects[5].dispatchEvent(new Event('change', { bubbles: true }));
    });
    const dates = container.querySelectorAll('.modal input[type="date"]');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(dates[0]), 'value').set;
      set.call(dates[0], '2026-10-12'); dates[0].dispatchEvent(new Event('input', { bubbles: true }));
      set.call(dates[1], '2026-11-12'); dates[1].dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...container.querySelectorAll('.modal-footer button')].find((button) => button.textContent.includes('common.save'));
    await act(async () => { save.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const [, options] = global.fetch.mock.calls.find(([url, request]) => request.method === 'POST' && String(url).endsWith('/docs/documents'));
    expect(JSON.parse(options.body)).toMatchObject({
      project_id: 7, title: 'Issued structural drawing', doc_type: 'drawing', issue_date: '2026-10-12',
      review_due_date: '2026-11-12', confidentiality: 'public', portal_visibility: 'consultant',
    });
  });

  const openTab = async (label, rows) => {
    const base = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options = {}) => (!options.method && rows[String(url).split('?')[0]]
      ? { ok: true, json: async () => ({ success: true, data: rows[String(url).split('?')[0]] }) } : base(url, options)));
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/documents']}><Routes><Route path="/projects/:id/documents" element={<ProjectDocuments />} /></Routes></MemoryRouter>); });
    await act(async () => { [...container.querySelectorAll('button')].find((button) => button.textContent.includes(label)).click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };
  const click = async (selector, text) => act(async () => { [...container.querySelectorAll(selector)].find((button) => button.textContent.includes(text)).click(); });
  const posts = () => global.fetch.mock.calls.filter(([, request]) => request.method === 'POST').map(([url, request]) => [url, request.body ? JSON.parse(request.body) : undefined]);

  test('answers an RFI through the staged response register and reloads the list', async () => {
    await openTab('RFIs', { '/api/docs/rfis': [{ id: 40, rfi_number: 'RFI-040', subject: 'Beam', status: 'discipline_review', revision: 2 }] });
    await click('tbody button', 'Answer');
    await fill('.modal textarea', 'Use sleeve type B. ');
    const listed = global.fetch.mock.calls.filter(([url]) => String(url).includes('/docs/rfis?')).length;
    await click('.modal-footer button', 'common.save');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(posts()).toEqual([['/api/consultant/rfis/40/response', { stage: 'official_response', body: 'Use sleeve type B.', revision: 2 }]]);
    expect(global.fetch.mock.calls.filter(([url]) => String(url).includes('/docs/rfis?')).length).toBe(listed + 1);
  });

  test('closes an acknowledged RFI through the register and an answered one through document control', async () => {
    await openTab('RFIs', { '/api/docs/rfis': [
      { id: 40, rfi_number: 'RFI-040', subject: 'A', status: 'acknowledged' },
      { id: 41, rfi_number: 'RFI-041', subject: 'B', status: 'answered' },
    ] });
    for (const index of [0, 1]) {
      await act(async () => { [...container.querySelectorAll('tbody button')].filter((button) => button.textContent.includes('Close'))[index].click(); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    }
    expect(posts().map(([url]) => url)).toEqual(['/api/consultant/rfis/40/close', '/api/docs/rfis/41/close']);
  });

  test('issues a final submittal response with a response code', async () => {
    await openTab('Submittals', { '/api/docs/submittals': [{ id: 51, submittal_number: 'SUB-051', title: 'Tiles', status: 'reviewer', revision_number: 1 }] });
    await click('tbody button', 'Review');
    await click('.modal-footer button', 'common.save');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(posts()).toEqual([['/api/consultant/submittals/51/response', { stage: 'response', comments: '', revision: 1, response_code: 'A' }]]);
  });

  test('creates a submittal with exactly the fields the route accepts', async () => {
    await openTab('Submittals', { '/api/docs/submittals': [] });
    await click('button', 'New Submittal');
    await fill('.modal input', 'Tile sample');
    await click('.modal-footer button', 'common.save');
    expect(posts()).toEqual([['/api/docs/submittals', { title: 'Tile sample', submittal_type: 'material', submitted_to: '', project_id: 7 }]]);
  });
});
