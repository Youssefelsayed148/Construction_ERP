import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import MyActions from './MyActions';

jest.mock('../hooks/useLocale', () => ({
  useLocale: () => ({ locale: 'en', setLocale: jest.fn(), t: require('../testUtils/systemText').systemText }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;

const task = (id, extra = {}) => ({ id, title: `Task ${id}`, source_type: 'manual', source_id: null, status: 'open', priority: 'medium', ...extra });
const session = (grants, extra = {}) => ({ id: 1, role: 'custom', policy_modules: [...new Set(grants.map((g) => g.split(':')[0]))],
  policy_permissions: grants.map((g) => ({ module: g.split(':')[0], action: g.split(':')[1], project_id: null })), ...extra });
const ALL = ['actions:view', 'actions:create', 'approvals:view', 'approvals:approve', 'approvals:reject', 'notifications:view', 'notifications:edit'];
const request = { id: 11, module_name: 'expenses', request_type: 'expense', request_id: 4, stage: 'manager_review', status: 'pending', requester_name: 'R', created_at: '2026-01-02T00:00:00Z' };

describe('My Work', () => {
  let container; let root; let address; let api; let calls;
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    calls = [];
    api = { '/actions/my': { buckets: {} }, '/notifications': { data: [], unread: 0 }, '/approvals/pending': { requests: [] }, '/approvals/my-requests': { requests: [] } };
    global.fetch = jest.fn(async (url, options = {}) => {
      const [path] = String(url).replace(/^.*\/api/, '').split('?');
      calls.push([options.method || 'GET', path, options.body ? JSON.parse(options.body) : undefined]);
      const body = options.method && options.method !== 'GET' ? {} : api[path] || {};
      if (body instanceof Error) throw body;
      return { ok: true, json: async () => ({ success: true, ...body }), headers: { get: () => (body.total == null ? null : String(body.total)) } };
    });
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); delete global.fetch; localStorage.clear(); jest.restoreAllMocks(); });

  const Address = () => { const { pathname, search } = useLocation(); address = pathname + search; return null; };
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const open = async (path = '/my-actions', user = session(ALL)) => {
    if (user) localStorage.setItem('user', JSON.stringify(user));
    await act(async () => root.render(<MemoryRouter initialEntries={[path]}><Address /><MyActions /></MemoryRouter>)); await flush();
  };
  const button = (text, scope = container) => [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  const click = async (element) => { await act(async () => element.click()); await flush(); };
  const tabs = () => [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
  const row = (id) => container.querySelector(`[data-item-id="${id}"]`);
  const requested = (path) => calls.some(([, called]) => called === path);

  test('groups tasks by urgency, shows each record once and counts the open ones', async () => {
    const decision = { path: '/approvals/11', kind: 'request' };
    api['/actions/my'] = { buckets: {
      overdue: [task(1, { title: 'Approve BOQ change', source_type: 'boq_change', source_id: 3, priority: 'high', due_date: '2026-02-01T00:00:00Z', project_id: 5 }), task(2, { decision })],
      due_today: [task(1)], awaiting_me: [task(3, { decision }), task(4)], delegated: [task(5)], recently_completed: [task(6, { status: 'completed' })],
    } };
    await open();
    expect([...container.querySelectorAll('.work-group h2')].map((h) => h.textContent)).toEqual(['Overdue2', 'Waiting for me1']);
    expect([...container.querySelectorAll('[data-item-id]')].map((r) => r.dataset.itemId)).toEqual(['1', '2', '4', '5', '6']);
    expect(row(1).textContent).toContain('BOQ change #3');
    expect(row(1).textContent).toContain('High');
    expect(row(1).textContent).toContain('01/02/2026');
    expect(row(1).textContent).toContain('Project #5');
    expect([...container.querySelectorAll('details')].map((d) => d.open)).toEqual([false, false]);
    expect([...row(6).querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Comments']);
    expect(tabs()[0]).toBe('To do3');
  });

  test.each([['respond', true], ['create', true], ['view', false]])('acknowledge and complete with actions:%s: %s', async (action, shown) => {
    api['/actions/my'] = { buckets: { awaiting_me: [task(1, { assigned_user_id: 1 })] } };
    await open('/my-actions', session(['actions:view', `actions:${action}`]));
    expect([Boolean(button('Acknowledge', row(1))), Boolean(button('Complete', row(1)))]).toEqual([shown, shown]);
    if (shown) {
      await click(button('Acknowledge', row(1)));
      expect(calls).toContainEqual(['POST', '/actions/1/acknowledge', {}]);
    }
  });

  const type = async (element, value) => {
    const proto = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
      element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    });
  };
  const submit = async (form) => { await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); await flush(); };

  test('comments open under their task, are read with their author, and a new one is added', async () => {
    api['/actions/my'] = { buckets: { awaiting_me: [task(1, { assigned_user_id: 1 }), task(2)] } };
    api['/actions/1/comments'] = { data: [{ id: 5, author_name: 'Mona', body: 'Count again', created_at: '2026-01-02T00:00:00Z' }] };
    await open();
    expect(requested('/actions/1/comments')).toBe(false);
    await click(button('Comments', row(1)));
    expect(row(1).textContent).toContain('Mona'); expect(row(1).textContent).toContain('Count again');
    await type(row(1).querySelector('textarea'), '  Done  ');
    await submit(row(1).querySelector('form'));
    expect(calls).toContainEqual(['POST', '/actions/1/comments', { body: 'Done' }]);
    expect(row(1).querySelectorAll('.work-comments li')).toHaveLength(2);
    await click(button('Comments', row(2)));
    expect(row(2).textContent).toContain('No comments yet.'); expect(row(1).querySelector('.work-comments')).toBeNull();
  });

  test('without the grant to write, comments are read only', async () => {
    api['/actions/my'] = { buckets: { awaiting_me: [task(1, { assigned_user_id: 1 })] } };
    await open('/my-actions', session(['actions:view', 'actions:respond']));
    await click(button('Comments', row(1)));
    expect(row(1).querySelector('.work-comments')).not.toBeNull();
    expect(row(1).querySelector('textarea')).toBeNull();
    expect(button('Delegate', row(1))).toBeUndefined();
  });

  test('delegates to a person of the project and says so', async () => {
    api['/actions/my'] = { buckets: { awaiting_me: [task(1, { assigned_user_id: 1, project_id: 5 }), task(2, { assigned_user_id: 9, project_id: 5 }),
      task(3, { assigned_user_id: 1, project_id: 5, workflow_step_instance_id: 4 }), task(4, { assigned_role: 'site_engineer', project_id: 5 }), task(5, { assigned_role: 'x', delegated_to_user_id: 1, project_id: 5 })] } };
    api['/work-orders/project/5/assignable-people'] = { data: [{ id: 1, name: 'Me', role: 'project_manager' }, { id: 8, name: 'Omar', role: 'site_engineer' }] };
    await open('/my-actions', session([...ALL, 'work-orders:edit']));
    expect([1, 2, 3, 4, 5].map((id) => Boolean(button('Delegate', row(id))))).toEqual([true, false, false, true, false]);
    await click(button('Delegate', row(1)));
    const dialog = container.querySelector('[role="dialog"]');
    expect([...dialog.querySelectorAll('option')].map((o) => o.value)).toEqual(['', '8']);
    expect(dialog.querySelector('button[type="submit"]').disabled).toBe(true);
    await type(dialog.querySelector('select'), '8'); await type(dialog.querySelector('textarea'), 'please');
    await submit(dialog);
    expect(calls).toContainEqual(['POST', '/actions/1/delegate', { to_user_id: 8, comment: 'please' }]);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('.alert-success').textContent).toBe('Task delegated to Omar.');
  });

  test('who has no work order rights chooses from the team seats that reach the project; without any list there is no button', async () => {
    api['/actions/my'] = { buckets: { awaiting_me: [task(1, { assigned_user_id: 1, project_id: 5 })] } };
    const seat = (user_id, project_id, extra) => ({ id: user_id * 10 + (project_id || 0), user_id, user_name: `P${user_id}`, legacy_role: 'site_engineer', project_id, ...extra });
    api['/organizations/team'] = { data: [seat(8, 5), seat(8, 6), seat(9, null), seat(10, 6), seat(11, 5, { expired: true }), seat(12, 5, { legacy_role: 'client' })] };
    await open('/my-actions', session([...ALL, 'team:view']));
    await click(button('Delegate', row(1)));
    expect([...container.querySelectorAll('[role="dialog"] option')].map((o) => o.value)).toEqual(['', '8', '9']);
    act(() => root.unmount()); root = createRoot(container);
    await open('/my-actions', session(ALL));
    expect(button('Delegate', row(1))).toBeUndefined();
  });

  test('the priority filter narrows the list', async () => {
    api['/actions/my'] = { buckets: { overdue: [task(1, { priority: 'high' })], awaiting_me: [task(2)] } };
    await open();
    const select = container.querySelector('.work-filter select');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'high');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(row(1)).not.toBeNull(); expect(row(2)).toBeNull();
  });

  test('a link opens the record; without one an approval request opens its details and a step its project; foreign links are ignored', async () => {
    api['/actions/my'] = { buckets: { overdue: [
      task(1, { link: '/projects/5/qhse?tab=ncrs&item=9' }), task(2, { link: null, decision: { path: '/approvals/11', kind: 'request' } }),
      task(3, { workflow_step_instance_id: 8, project_id: 7 }), task(4, { link: 'https://elsewhere.example' }), task(5, { link: '//elsewhere.example' }),
    ] } };
    await open('/my-actions', session([...ALL, 'projects:view']));
    const hrefs = (id) => [...row(id).querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs(1)).toEqual(Array(2).fill('/projects/5/qhse?tab=ncrs&item=9'));
    expect(hrefs(2)).toEqual(Array(2).fill('/my-actions?tab=approvals&item=11'));
    expect(hrefs(3)).toEqual(Array(2).fill('/projects/7'));
    expect(hrefs(4)).toEqual([]); expect(hrefs(5)).toEqual([]);
  });

  test('buttons follow the grants', async () => {
    api['/actions/my'] = { buckets: { overdue: [task(1, { assigned_user_id: 1 }), task(2, { decision: { path: '/approvals/11', kind: 'request' } }), task(3, { workflow_step_instance_id: 1, decision: { path: '/procurement/pr/4/decide', kind: 'step' } })] } };
    const names = (id) => [...row(id).querySelectorAll('button')].map((b) => b.textContent);
    await open('/my-actions', session(['actions:view']));
    expect([names(1), names(2), names(3)]).toEqual([['Comments'], ['Comments'], ['Comments']]);
    act(() => root.unmount()); root = createRoot(container);
    await open('/my-actions', session([...ALL, 'procurement:decide_step']));
    expect([names(1), names(2), names(3)]).toEqual([['Comments', 'Acknowledge', 'Complete'], ['Comments', 'Reject', 'Approve', 'Complete'], ['Comments', 'Reject', 'Approve']]);
  });

  test('no work shows the empty message; a failed load shows the localized error with a retry, not "nothing"', async () => {
    await open();
    expect(container.textContent).toContain('Nothing is waiting for you.');
    act(() => root.unmount()); root = createRoot(container);
    api['/actions/my'] = new Error('Database unavailable');
    await open();
    expect(container.textContent).toContain('Cannot reach the server. Check your connection.');
    expect(container.textContent).not.toContain('Database unavailable');
    expect(container.textContent).not.toContain('Nothing is waiting for you.');
    api['/actions/my'] = { buckets: { overdue: [task(1)] } };
    await click(container.querySelector('[role="alert"] button'));
    expect(row(1)).not.toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  test('an approval is decided here: approve sends the decision, reject needs a reason, and it cannot be ticked off', async () => {
    api['/actions/my'] = { buckets: { overdue: [task(9, { workflow_step_instance_id: 3, decision: { path: '/commercial/variations/4/decide', kind: 'step' } })] } };
    await open('/my-actions', null);
    expect(button('Complete')).toBeUndefined();
    await click(button('Approve'));
    await click(button('Reject'));
    const dialog = container.querySelector('[role="dialog"]');
    const posts = () => calls.filter(([method]) => method === 'POST');
    await click(dialog.querySelector('button[type="submit"]'));
    expect(posts()).toHaveLength(1);
    const input = dialog.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(input, 'price too high');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(dialog.querySelector('button[type="submit"]'));
    expect(posts()).toEqual([
      ['POST', '/commercial/variations/4/decide', { decision: 'approve' }],
      ['POST', '/commercial/variations/4/decide', { decision: 'reject', comment: 'price too high' }],
    ]);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  test('tabs and requests follow the grants; approvals alone land on approvals', async () => {
    await open('/my-actions', session(['approvals:view']));
    expect(tabs()).toEqual(['Approvals', 'My Requests']);
    expect(container.querySelector('[role="tab"][aria-selected="true"]').textContent).toBe('Approvals');
    expect(requested('/actions/my')).toBe(false); expect(requested('/notifications')).toBe(false);
    act(() => root.unmount()); root = createRoot(container); calls = [];
    await open('/my-actions?tab=approvals', session(['actions:view', 'notifications:view']));
    expect(tabs()).toEqual(['To do', 'Notifications']);
    expect(calls.some(([, path]) => path.startsWith('/approvals'))).toBe(false);
  });

  test('the audit log is offered under More to the company authorities only', async () => {
    await open('/my-actions', session(ALL, { role: 'coo' }));
    await click(button('common.more'));
    expect(button('Audit Log')).toBeDefined();
    act(() => root.unmount()); root = createRoot(container);
    await open('/my-actions?tab=audit', session(ALL));
    expect(button('common.more')).toBeUndefined();
    expect(requested('/approvals/audit')).toBe(false);
  });

  test('counts wait on the tabs before they are opened', async () => {
    api['/approvals/pending'] = { requests: [request], total: 7 };
    api['/notifications'] = { data: [], unread: 3 };
    await open();
    expect(tabs()).toEqual(['To do', 'Approvals7', 'My Requests', 'Notifications3']);
  });

  test('a linked request opens its window with its decision, and closing it cleans the address', async () => {
    api['/approvals/pending'] = { requests: [request] };
    api['/approvals/11/details'] = { request, source: null, timeline: [] };
    await open('/my-actions?tab=approvals&item=11');
    expect(row(11)).not.toBeNull();
    expect(container.querySelector('.modal-title').textContent).toBe('Expenses — Expense #4');
    expect(container.querySelector('.modal-footer .btn-success')).not.toBeNull();
    await click(container.querySelector('.modal-close'));
    expect(container.querySelector('.modal')).toBeNull();
    expect(address).toBe('/my-actions?tab=approvals');
  });

  test('a linked request that is already decided opens for reading', async () => {
    api['/approvals/12/details'] = { request: { ...request, id: 12, status: 'approved' }, source: null, timeline: [] };
    await open('/my-actions?tab=approvals&item=12');
    expect(container.querySelector('.modal .badge').textContent).toBe('Approved');
    expect(container.querySelector('.modal-footer .btn-success')).toBeNull();
  });

  test('a notification opens its record and is marked read; mark all read clears the count', async () => {
    api['/notifications'] = { unread: 2, data: [
      { id: 1, title: 'NCR raised', link: '/projects/5/qhse?tab=ncrs&item=9', status: 'unread', created_at: '2026-01-02T00:00:00Z' },
      { id: 2, title: 'Second', link: null, status: 'unread', created_at: '2026-01-02T00:00:00Z' },
      { id: 3, title: 'Old', link: null, status: 'read', created_at: '2026-01-01T00:00:00Z' }] };
    await open('/my-actions?tab=notifications');
    expect(container.querySelectorAll('.work-row-unread')).toHaveLength(2);
    await click(row(1).querySelector('a'));
    expect(address).toBe('/projects/5/qhse?tab=ncrs&item=9');
    expect(calls).toContainEqual(['POST', '/notifications/1/read', {}]);
    await click([...container.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === 'Notifications1'));
    expect(container.querySelectorAll('.work-row-unread')).toHaveLength(1);
    await click(button('Mark all read'));
    expect(calls).toContainEqual(['POST', '/notifications/read-all', {}]);
    expect(container.querySelectorAll('.work-row-unread')).toHaveLength(0);
    expect(button('Mark all read')).toBeUndefined();
  });

  test('without the edit grant notifications are read only', async () => {
    api['/notifications'] = { unread: 1, data: [{ id: 1, title: 'A', link: null, status: 'unread', created_at: null }] };
    await open('/my-actions?tab=notifications', session(['actions:view', 'notifications:view']));
    expect(row(1)).not.toBeNull();
    expect(button('Mark read')).toBeUndefined(); expect(button('Mark all read')).toBeUndefined();
  });

  describe('project shortcuts', () => {
    const engineer = session([...ALL, 'projects:view', 'site:view', 'site:create'], { role: 'site_engineer' });
    const projects = [{ id: 5, code: 'P-5', name_en: 'Tower' }, { id: 6, code: 'P-6', name_en: 'Mall' }];
    const shortcut = () => container.querySelector('[data-shortcut="dailyReport"]');

    test('projects are read only when needed, and a single one opens at once', async () => {
      api['/projects'] = { data: [projects[0]] };
      await open('/my-actions', engineer);
      expect(requested('/projects')).toBe(false);
      await click(shortcut());
      expect(address).toBe('/projects/5/site?tab=reports');
    });

    test('several projects open a chooser that puts the last choice first', async () => {
      api['/projects'] = { data: projects };
      await open('/my-actions', engineer);
      await click(shortcut());
      const options = () => [...container.querySelectorAll('.work-chooser li button')];
      expect(options().map((b) => b.querySelector('span').textContent)).toEqual(['Tower', 'Mall']);
      await click(options()[1]);
      expect(address).toBe('/projects/6/site?tab=reports');
      act(() => root.unmount()); root = createRoot(container);
      await open('/my-actions', engineer);
      await click(shortcut());
      expect(options().map((b) => b.querySelector('span').textContent)).toEqual(['Mall', 'Tower']);
      expect(document.activeElement).toBe(options()[0]);
    });

    test('a grant limited to one project offers only that project', async () => {
      api['/projects'] = { data: projects };
      const limited = { ...engineer, policy_permissions: engineer.policy_permissions.map((g) => (g.module === 'site' ? { ...g, project_id: 6 } : g)) };
      await open('/my-actions', limited);
      await click(shortcut());
      expect(address).toBe('/projects/6/site?tab=reports');
    });
  });
});
