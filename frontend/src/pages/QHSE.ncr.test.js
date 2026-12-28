import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import QHSE from './QHSE';
import { signInAs } from '../testUtils/session';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('NCR closure rules on the quality screen', () => {
  let container; let root; let previousFetch; let decisions; let refuse;
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const button = (text) => [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  beforeEach(async () => {
    signInAs();
    decisions = [];
    refuse = (body) => (body.override_reason ? null : json(400, { success: false, error: 'server English', error_code: 'override_reason_required' }));
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url, options = {}) => {
      if (String(url).endsWith('/ncrs/5/status')) {
        const body = JSON.parse(options.body); decisions.push(body);
        return refuse(body) || json(200, { success: true, data: { id: 5, status: 'closed' } });
      }
      return json(200, { success: true, data: String(url).includes('/qhse/ncrs') ? [{ id: 5, ncr_number: 'NCR-1', description: 'Low cover', severity: 'minor', status: 'resolved' }] : [] });
    });
    jest.spyOn(window, 'alert').mockImplementation(() => {});
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/qhse?tab=ncrs']}><Routes><Route path="/projects/:id/qhse" element={<QHSE />} /></Routes></MemoryRouter>); });
    await flush();
    await flush();
  });
  afterEach(() => { window.localStorage.clear(); act(() => root.unmount()); container.remove(); global.fetch = previousFetch; jest.restoreAllMocks(); });

  test('an override asks for a reason and closes the NCR with it', async () => {
    await act(async () => { button('Close').click(); });
    await flush();
    const field = container.querySelector('#text-entry-dialog-value');
    expect(field).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(field, 'Sole inspector on site');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { button('common.save').click(); });
    await flush();
    expect(decisions).toEqual([{ status: 'closed' }, { status: 'closed', override_reason: 'Sole inspector on site' }]);
    expect(container.querySelector('#text-entry-dialog-value')).toBeNull();
  });
});
