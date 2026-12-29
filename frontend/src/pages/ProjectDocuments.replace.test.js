import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProjectDocuments from './ProjectDocuments';
import { signInAs } from '../testUtils/session';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key.replace('documentControl.system.', '') }) }));
jest.mock('./DocControlExtended', () => ({ RegisterTab: () => null, TransmittalsTab: () => null, CorrespondenceTab: () => null, DocSearchTab: () => null }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('sending a document for approval and replacing it', () => {
  let container; let root; let previousFetch; let refuse;
  const doc = (id, title, status, extra) => ({ id, title, document_type: 'drawing', status, version: 1, file_url: `/uploads/${id}.pdf`, ...extra });
  const documents = [doc(1, 'Draft', 'draft'), doc(2, 'Sent', 'submitted'), doc(3, 'Approved', 'approved'), doc(4, 'Approved too', 'approved'),
    doc(5, 'Old', 'approved', { doc_status: 'superseded', superseded_by_title: 'Approved' }), doc(6, 'Archived', 'archived')];
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const open = async (role) => {
    signInAs(role);
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/documents']}><Routes><Route path="/projects/:id/documents" element={<ProjectDocuments />} /></Routes></MemoryRouter>); });
    await flush();
  };
  const titles = (id) => [...container.querySelectorAll(`[data-item-id="${id}"] button`)].map((node) => node.title).filter((title) => ['submitForReview', 'approve', 'replace'].includes(title));
  const press = async (id, title) => { await act(async () => { container.querySelector(`[data-item-id="${id}"] [title="${title}"]`).click(); }); await flush(); };
  const posts = () => global.fetch.mock.calls.filter(([, options]) => options?.method === 'POST').map(([url, options]) => [String(url).split('/api')[1], options.body && JSON.parse(options.body)]);
  beforeEach(() => {
    refuse = null;
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url, options) => (refuse && options?.method === 'POST'
      ? new Response(JSON.stringify({ error_code: refuse }), { status: 409 })
      : new Response(JSON.stringify({ success: true, data: String(url).includes('/docs/documents') ? documents : [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });

  test('each document offers only the steps its state and the role allow', async () => {
    await open('project_manager');
    expect([1, 2, 3, 5, 6].map(titles)).toEqual([['submitForReview', 'approve', 'replace'], ['approve', 'replace'], ['replace'], [], []]);
    expect(container.querySelector('[data-item-id="5"]').textContent).toContain('replacedBy');
    await press(1, 'submitForReview');
    expect(posts()).toEqual([['/docs/documents/1/submit', undefined]]);
    expect(container.querySelector('[role="status"]').textContent).toBe('submitted');
  });

  test('a role that only approves is not offered to send or replace', async () => {
    await open('coo');
    expect([1, 2, 3].map(titles)).toEqual([['approve'], ['approve'], []]);
  });

  test('the new document is chosen from a list; an approved one only from approved ones', async () => {
    await open('document_controller');
    await press(3, 'replace');
    const choices = () => [...container.querySelectorAll('#document-replacement option')].map((node) => node.value);
    expect(choices()).toEqual(['', '4']);
    const select = container.querySelector('#document-replacement');
    await act(async () => { select.value = '4'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    refuse = 'document_superseded';
    const confirm = async () => { await act(async () => { container.querySelector('[role="dialog"] [type="submit"]').click(); }); await flush(); };
    await confirm();
    expect(container.querySelector('[role="dialog"] [role="alert"]').textContent).toBe('errors.document_superseded');
    refuse = null;
    await confirm();
    expect(posts()[1]).toEqual(['/docs/documents/3/supersede', { replacement_document_id: 4 }]);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await press(1, 'replace');
    expect(choices()).toEqual(['', '2', '3', '4']);
  });
});
