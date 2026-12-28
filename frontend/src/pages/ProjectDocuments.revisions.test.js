import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ProjectDocuments from './ProjectDocuments';
import { openProtectedFile } from '../components/ProtectedMedia';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key, params) => (params ? `${key}:${params.version}` : key) }) }));
jest.mock('./DocControlExtended', () => ({ RegisterTab: () => null, TransmittalsTab: () => null, CorrespondenceTab: () => null, DocSearchTab: () => null }));
jest.mock('../components/ProtectedMedia', () => ({ openProtectedFile: jest.fn() }));
global.IS_REACT_ACT_ENVIRONMENT = true;

test('the title opens the approved file and the pending revision is opened explicitly', async () => {
  openProtectedFile.mockResolvedValue();
  const previousFetch = global.fetch;
  const documents = [
    { id: 1, title: 'Revised plan', document_type: 'drawing', status: 'draft', version: 2, file_url: '/uploads/v1.pdf', approved_version_no: 1, pending_version_no: 2, pending_file_url: '/uploads/v2.pdf' },
    { id: 2, title: 'Single plan', document_type: 'drawing', status: 'approved', version: 1, file_url: '/uploads/only.pdf', approved_version_no: null, pending_version_no: null, pending_file_url: null },
  ];
  global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => ({ success: true, data: String(url).includes('/docs/documents') ? documents : [] }) }));
  const container = document.createElement('div'); document.body.appendChild(container); const root = createRoot(container);
  await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/documents']}><Routes><Route path="/projects/:id/documents" element={<ProjectDocuments />} /></Routes></MemoryRouter>); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

  const [revised, single] = [...container.querySelectorAll('tbody tr')];
  await act(async () => { revised.querySelector('a').click(); });
  expect(openProtectedFile).toHaveBeenLastCalledWith('/uploads/v1.pdf');
  expect(revised.textContent).toContain('approvedRevisionInForce:1');
  await act(async () => { [...revised.querySelectorAll('button')].find((b) => b.textContent.includes('openPendingRevision:2')).click(); });
  expect(openProtectedFile).toHaveBeenLastCalledWith('/uploads/v2.pdf');
  expect(single.textContent).not.toContain('openPendingRevision');
  expect(single.querySelector('[title="documentControl.system.approve"]')).toBeNull();

  act(() => root.unmount()); container.remove(); global.fetch = previousFetch;
});
