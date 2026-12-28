import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import MyActions from './MyActions';

jest.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: require('../testUtils/systemText').systemText }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

const ok = (body) => ({ ok: true, json: async () => body });
const responseData = { buckets: { overdue: [
  { id: 1, title: 'Approve BOQ change', source_type: 'boq_change', source_id: 3, status: 'open',
    priority: 'high', due_date: '2026-02-01T00:00:00Z', assigned_user_id: 1, acknowledged_at: null },
] } };

describe('MyActions screen', () => {
  let container; let root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete global.fetch;
    jest.restoreAllMocks();
  });

  const render = () => act(() => root.render(<MyActions />));
  const flush = () => act(async () => {});

  const mockByEndpoint = (actionsBody, notifications = { success: true, data: [] }) => {
    global.fetch = jest.fn((url) => {
      if (url.includes('/actions/my')) return Promise.resolve(ok(actionsBody));
      return Promise.resolve(ok(notifications));
    });
  };

  test('renders the action row in its bucket tab with counts and due date', async () => {
    mockByEndpoint({ success: true, ...responseData });
    render(); await flush();
    expect(container.textContent).toContain('Overdue (1)');
    const rows = container.querySelectorAll('tbody tr');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Approve BOQ change');
    expect(rows[0].textContent).toContain('BOQ change #3');
    expect(rows[0].textContent).toContain('High');
  });

  test('opens the first tab that has work, so a waiting approval is not behind an empty one', async () => {
    mockByEndpoint({ success: true, buckets: { overdue: [], awaiting_me: [{ id: 5, title: 'Manager Review — Payroll #1', source_type: 'workflow_step', entity_type: 'payroll', source_id: 1, priority: 'medium', status: 'open' }] } });
    render(); await flush();
    expect(container.querySelector('tbody').textContent).toContain('Manager Review — Payroll #1');
    expect(container.textContent).toContain('Payroll #1');
  });

  test('an empty bucket shows the empty message and an empty notification inbox', async () => {
    mockByEndpoint({ success: true, buckets: {} });
    render(); await flush();
    expect(container.textContent).toContain('Nothing here.');
    expect(container.textContent).toContain('No notifications.');
    expect(container.querySelectorAll('tbody tr').length).toBe(0);
  });

  test('a failed load shows the localized error and the empty bucket view', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Database unavailable'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    render(); await flush();
    // C2 contract: the caught request error renders through its localized
    // errors.networkError message, never the raw thrown string.
    expect(container.textContent).toContain('Cannot reach the server. Check your connection.');
    expect(container.textContent).not.toContain('Database unavailable');
    expect(container.textContent).toContain('Nothing here.'); // error state, not a crash
    expect(container.querySelector('tbody')).not.toBe(null);
  });

  test('an approval is decided here: approve sends the decision, reject needs a reason, and it cannot be ticked off', async () => {
    const calls = [];
    global.fetch = jest.fn(async (url, options) => {
      if (options?.method === 'POST') { calls.push([String(url), JSON.parse(options.body)]); return ok({ success: true, data: {} }); }
      return ok(String(url).includes('/actions/my') ? { success: true, buckets: { overdue: [{ id: 9, title: 'Estimate', source_type: 'workflow_step', source_id: 4,
        status: 'open', priority: 'medium', assigned_role: 'quantity_surveyor', workflow_step_instance_id: 3, decision: { path: '/commercial/variations/4/decide', kind: 'step' } }] } } : { success: true, data: [] });
    });
    render(); await flush();
    const button = (text, scope = container) => [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
    expect(button('Complete')).toBeUndefined();
    await act(async () => { button('Approve').click(); });
    await flush();
    await act(async () => { button('Reject').click(); });
    const dialog = container.querySelector('[role="dialog"]');
    await act(async () => { dialog.querySelector('button[type="submit"]').click(); });
    expect(calls).toHaveLength(1);
    const input = dialog.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(input, 'price too high');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { dialog.querySelector('button[type="submit"]').click(); });
    await flush();
    expect(calls).toEqual([
      ['/api/commercial/variations/4/decide', { decision: 'approve' }],
      ['/api/commercial/variations/4/decide', { decision: 'reject', comment: 'price too high' }],
    ]);
  });
});
