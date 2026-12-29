import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { WOCompletionsTab } from './WorkOrders';
import DocumentUpload from '../components/DocumentUpload';

const mockT = (key) => key;
jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: mockT }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

let container; let root;
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
afterEach(() => { act(() => root.unmount()); container.remove(); delete global.fetch; localStorage.clear(); });
const button = (text, scope = document) => [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const reply = (status, body) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body });

test('own work: a top role is asked for the reason and the decision is sent again with it; others only see the note', async () => {
  localStorage.setItem('user', JSON.stringify({ id: 1, role: 'owner', policy_modules: ['*'], policy_permissions: [{ module: '*', action: '*', project_id: null }] }));
  const puts = [];
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'PUT') {
      const body = JSON.parse(options.body); puts.push([url, body]);
      return body.comment ? reply(200, { success: true, data: {} }) : reply(409, { success: false, error: 'x', error_code: 'approval_override_reason_required' });
    }
    return reply(200, { success: true, data: String(url).includes('/completions') ? [
      { id: 5, status: 'pending_verification', quantity_completed: 3, boq_item_code: 'B-1', boq_item_description_en: 'Slab', recorded_by_me: true, can_decide: true },
      { id: 6, status: 'pending_verification', quantity_completed: 4, recorded_by_me: true, can_decide: false },
    ] : [] });
  });
  await act(async () => root.render(<WOCompletionsTab wo={{ id: 7 }} projectId="3" locale="en" t={mockT} loadWorkOrders={() => {}} />));
  expect(container.querySelector('tbody').textContent).toContain('B-1 - Slab');
  const rows = container.querySelectorAll('tbody tr');
  expect(rows[1].textContent).toContain('workorders.system.recordedByYou');
  expect(button('workorders.system.verify', rows[1])).toBeUndefined();
  await act(async () => button('workorders.system.verify', rows[0]).click());
  const dialog = document.querySelector('[role="dialog"], [role="alertdialog"]');
  await act(async () => button('workorders.system.verify', dialog).click());
  await act(async () => {});
  const reason = document.querySelector('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(reason, 'only person on site');
    reason.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => [...reason.closest('[role="dialog"], [role="alertdialog"], .modal').querySelectorAll('button')].at(-1).click());
  await act(async () => {});
  expect(puts).toEqual([
    ['/api/work-orders/7/completions/5/verify', { status: 'verified' }],
    ['/api/work-orders/7/completions/5/verify', { status: 'verified', comment: 'only person on site' }],
  ]);
});

test('the visible text of the file picker belongs to its input', () => {
  act(() => root.render(<DocumentUpload label="Site photos" onUploaded={() => {}} />));
  expect(container.querySelector('input[type="file"]').labels[0].textContent).toBe('Site photos');
});
