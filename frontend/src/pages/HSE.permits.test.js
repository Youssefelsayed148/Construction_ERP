import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import HSE from './HSE';
import { signInAs } from '../testUtils/session';
import { notifyError } from '../components/common/Toast';
jest.mock('../components/common/Toast', () => ({ ...jest.requireActual('../components/common/Toast'), notifyError: jest.fn() }));

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('permit approval rules on the HSE screen', () => {
  let container; let root; let previousFetch; let decisions; let refuse;
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const button = (text) => [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text));
  beforeEach(async () => {
    signInAs();
    decisions = [];
    refuse = (body) => (body.comment ? null : json(400, { success: false, error: 'server English', error_code: 'override_reason_required' }));
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url, options = {}) => {
      if (String(url).endsWith('/permits/5/decision')) {
        const body = JSON.parse(options.body); decisions.push(body);
        return refuse(body) || json(200, { success: true, data: { id: 5, status: 'approved' } });
      }
      return json(200, { success: true, data: [{ id: 5, permit_number: 'HW-1', permit_type: 'hot_work', title: 'Welding', status: 'pending_approval' }] });
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => { root.render(<MemoryRouter initialEntries={['/projects/7/hse?tab=permits']}><Routes><Route path="/projects/:id/hse" element={<HSE />} /></Routes></MemoryRouter>); });
    await flush();
  });
  afterEach(() => { window.localStorage.clear(); act(() => root.unmount()); container.remove(); global.fetch = previousFetch; jest.restoreAllMocks(); });

  test('an override asks for a reason and resends the decision with it', async () => {
    await act(async () => { button('hse.system.approve').click(); });
    await flush();
    const field = container.querySelector('#text-entry-dialog-value');
    expect(field).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(field, 'HSE manager on leave');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { button('common.save').click(); });
    await flush();
    expect(decisions).toEqual([{ decision: 'approve' }, { decision: 'approve', comment: 'HSE manager on leave' }]);
    expect(container.querySelector('#text-entry-dialog-value')).toBeNull();
  });

  test('a refusal is shown localized, not as the server English text', async () => {
    refuse = () => json(403, { success: false, error: 'server English', error_code: 'permit_self_approval' });
    await act(async () => { button('hse.system.approve').click(); });
    await flush();
    expect(notifyError).toHaveBeenCalledWith('errors.permit_self_approval');
  });
});
