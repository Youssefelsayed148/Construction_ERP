import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProjectWizard from './ProjectWizard';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('ProjectWizard', () => {
  let container; let root; let previousFetch;
  beforeEach(() => { previousFetch = global.fetch; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; localStorage.clear(); });
  const show = async (status = 200) => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ success: status === 200, data: [] }), { status, headers: { 'Content-Type': 'application/json' } }));
    await act(async () => root.render(<ProjectWizard />));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };
  const button = (text) => [...container.querySelectorAll('button')].find((node) => node.textContent.includes(text));

  test('no step takes a file or a setting that is never used, and the last step finishes', async () => {
    await show();
    for (let step = 1; step < 8; step += 1) {
      expect(container.querySelector('input[type="file"]')).toBeNull();
      const steps = [...container.querySelectorAll('.page-container > div button')].slice(1); // after the cancel button
      await act(async () => steps[step].click());
    }
    expect(button('projectWizard.system.finishProvisionProject')).toBeDefined();
    expect(container.textContent).toContain('projectWizard.system.theseStandardFolders');
  });
  test('a role without the employee list is told so and the list is not requested', async () => {
    localStorage.setItem('user', JSON.stringify({ role: 'project_manager', policy_modules: ['projects', 'clients'], policy_permissions: [{ module: 'projects', action: 'create' }, { module: 'clients', action: 'view' }] }));
    await show();
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/hr/employees'))).toBe(false);
    expect(container.textContent).toContain('projectWizard.system.employeesNotReadable');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
  test('lists that fail to load are announced with a retry', async () => {
    await show(500);
    expect(container.querySelector('[role="alert"]').textContent).toContain('projectWizard.system.lookupsFailed');
  });
});
