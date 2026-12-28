import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProjectFinanceWorkbench from './ProjectFinanceWorkbench';
import { signInAs } from '../../testUtils/session';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ t: (key) => key, locale: 'en' }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

// The commitment routes answer 403 without see_internal_cost and the adjust
// write needs commercial approve; these fixture grants mirror the policy.
const COMMERCIAL_USER = { id: 5, name: 'Demo Commercial', role: 'commercial_manager',
  policy_permissions: [
    { module: '*', action: 'see_internal_cost' },
    { module: 'commercial', action: 'approve' },
  ] };

describe('ProjectFinanceWorkbench', () => {
  let container; let root; let previousFetch;
  beforeEach(() => {
    signInAs();
    previousFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ success: true, data: [] }) }));
    window.localStorage.setItem('token', 'test-token');
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); jest.clearAllMocks(); });

  test('loads project finance lists and provides the five requested record surfaces', async () => {
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain('finance.workbench.title');
    expect(container.textContent).toContain('finance.workbench.applications');
    for (const path of ['/payment-applications?project_id=42', '/payment-certificates?project_id=42', '/budget-versions', '/forecast-versions', '/credit-notes?project_id=42', '/payment-batches', '/retention/releases?project_id=42', '/procurement/invoices?project_id=42']) {
      expect(global.fetch.mock.calls.some(([url]) => String(url).includes(path))).toBe(true);
    }
    const versionsTab = [...container.querySelectorAll('[role="tab"]')].find((button) => button.textContent.includes('finance.workbench.tabs.versions'));
    await act(async () => { versionsTab.click(); });
    expect(container.textContent).toContain('finance.workbench.newBudget');
    expect(container.textContent).toContain('finance.workbench.newForecast');
    const releaseTab = [...container.querySelectorAll('[role="tab"]')].find((button) => button.textContent.includes('finance.workbench.tabs.retention'));
    await act(async () => { releaseTab.click(); });
    expect(container.textContent).toContain('finance.workbench.newRetentionRelease');
  });

  test('builds one estimate-to-complete forecast version with multiple cost-code lines', async () => {
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const versionsTab = [...container.querySelectorAll('[role="tab"]')].find((button) => button.textContent.includes('finance.workbench.tabs.versions'));
    await act(async () => { versionsTab.click(); });
    const forecastForm = [...container.querySelectorAll('form')].find((form) => form.textContent.includes('finance.workbench.newForecast'));
    const addLine = [...forecastForm.querySelectorAll('button')].find((button) => button.textContent.includes('finance.workbench.addLine'));
    await act(async () => { addLine.click(); });
    const inputs = forecastForm.querySelectorAll('input');
    const setValue = (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    await act(async () => {
      setValue(inputs[0], 'October ETC'); setValue(inputs[1], '11'); setValue(inputs[2], '125.50');
      setValue(inputs[3], '12'); setValue(inputs[4], '250.25');
      forecastForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const createCall = global.fetch.mock.calls.find(([url, options]) => String(url).includes('/forecast-versions') && options.method === 'POST');
    expect(JSON.parse(createCall[1].body)).toMatchObject({
      project_id: 42, name: 'October ETC',
      lines: [
        { cost_code_id: 11, forecast_amount: 125.5 },
        { cost_code_id: 12, forecast_amount: 250.25 },
      ],
    });
  });

  test('requests a retention release against a named certificate and lets an approver approve it', async () => {
    signInAs('finance_manager');
    global.fetch = jest.fn(async (url, options = {}) => {
      const rows = String(url).includes('/retention/releases?') && (options.method || 'GET') === 'GET'
        ? [{ id: 9, party_type: 'client', amount: 10, direction: 'release_requested' }, { id: 8, party_type: 'client', amount: 5, direction: 'released' }] : [];
      return { ok: true, json: async () => ({ success: true, data: rows }) };
    });
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[{ id: 3, invoice_number: 'INV-3', retention_amount: '10.00' }, { id: 4, invoice_number: 'INV-4', retention_amount: '0' }]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await act(async () => { [...container.querySelectorAll('[role="tab"]')].find((b) => b.textContent.includes('tabs.retention')).click(); });
    const form = [...container.querySelectorAll('form')].find((f) => f.textContent.includes('finance.workbench.newRetentionRelease'));
    expect(form.textContent).toContain('INV-3');
    expect(form.textContent).not.toContain('INV-4');
    const set = (element, proto, value) => {
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(element, value);
      element.dispatchEvent(new Event(proto === window.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    };
    Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: () => '7d2f9c0e-6a43-4a0f-9b63-0d2b7a1c5e11' } });
    await act(async () => { set(form.querySelectorAll('select')[1], window.HTMLSelectElement, '3'); });
    await act(async () => { set(form.querySelector('input'), window.HTMLInputElement, '10'); });
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await new Promise((resolve) => setTimeout(resolve, 0)); });
    const created = global.fetch.mock.calls.find(([url, options]) => String(url).endsWith('/retention/releases') && options.method === 'POST');
    expect(JSON.parse(created[1].body)).toMatchObject({ project_id: 42, party_type: 'client', amount: 10, invoice_id: 3 });
    const approve = [...container.querySelectorAll('button')].filter((b) => b.textContent === 'finance.workbench.approve');
    expect(approve).toHaveLength(1); // only the request awaiting approval
    await act(async () => { approve[0].click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(global.fetch.mock.calls.some(([url, options]) => String(url).endsWith('/retention/releases/9/approve') && options.method === 'POST')).toBe(true);
  });

  test('shows the commitments tab, contract table and adjust form for see_internal_cost + approve roles', async () => {
    window.localStorage.setItem('user', JSON.stringify(COMMERCIAL_USER));
    global.fetch = jest.fn(async (url, options = {}) => {
      const path = String(url);
      if (path.includes('/commercial/project/42/commitments') && (!options.method || options.method === 'GET')) {
        return { ok: true, json: async () => ({ success: true, data: [
          { id: 2, commitment_number: 'CM-00002', source_type: 'sub_contract', original_amount: 900, cancelled_amount: 100, status: 'active' },
          { id: 1, commitment_number: 'CM-00001', source_type: 'purchase_order', original_amount: 800, cancelled_amount: 0, status: 'cancelled' },
        ] }) };
      }
      return { ok: true, json: async () => ({ success: true, data: [] }) };
    });
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/commercial/project/42/commitments'))).toBe(true);
    const commitmentsTab = [...container.querySelectorAll('[role="tab"]')].find((button) => button.textContent.includes('finance.workbench.tabs.commitments'));
    expect(commitmentsTab).toBeTruthy();
    await act(async () => { commitmentsTab.click(); });
    expect(container.textContent).toContain('finance.workbench.commitments');
    expect(container.textContent).toContain('CM-00002');
    expect(container.textContent).toContain('finance.workbench.adjustCommitment');
    const options = [...container.querySelectorAll('option')];
    // The cancelled row is not selectable for adjustment.
    expect(options.some((o) => o.textContent.includes('CM-00002'))).toBe(true);
    expect(options.some((o) => o.textContent.includes('CM-00001'))).toBe(false);
  });

  test('hides the commitments tab for roles without the see_internal_cost grant', async () => {
    window.localStorage.removeItem('user');
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ success: true, data: [] }) }));
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect([...container.querySelectorAll('[role="tab"]')].some((button) => button.textContent.includes('finance.workbench.tabs.commitments'))).toBe(false);
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/commitments'))).toBe(false);
  });

  test('submits a commitment adjustment to the adjust endpoint', async () => {
    window.localStorage.setItem('user', JSON.stringify(COMMERCIAL_USER));
    global.fetch = jest.fn(async (url, options = {}) => {
      const path = String(url);
      if (path.includes('/commercial/project/42/commitments') && (!options.method || options.method === 'GET')) {
        return { ok: true, json: async () => ({ success: true, data: [
          { id: 2, commitment_number: 'CM-00002', source_type: 'sub_contract', original_amount: 900, cancelled_amount: 100, status: 'active' },
        ] }) };
      }
      return { ok: true, json: async () => ({ success: true, data: [] }) };
    });
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const commitmentsTab = [...container.querySelectorAll('[role="tab"]')].find((button) => button.textContent.includes('finance.workbench.tabs.commitments'));
    await act(async () => { commitmentsTab.click(); });
    const form = [...container.querySelectorAll('form')].find((f) => f.textContent.includes('finance.workbench.adjustCommitment'));
    const change = (element, value) => {
      const proto = element && element.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
      const setter = element ? Object.getOwnPropertyDescriptor(proto, 'value').set : null;
      if (!element || !setter) throw new Error(`no value setter for ${element ? element.tagName : String(element)}`);
      setter.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const select = form.querySelector('select');
    const inputs = [...form.querySelectorAll('input')];
    await act(async () => {
      change(select, '2');
      change(inputs[0], '150.50');
      change(inputs[1], 'Scope reduction requested by the owner');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const adjustCall = global.fetch.mock.calls.find(([url, options]) => String(url).includes('/commitments/2/adjust') && options.method === 'POST');
    expect(adjustCall).toBeTruthy();
    expect(JSON.parse(adjustCall[1].body)).toEqual({ cancelled_amount: 150.5, reason: 'Scope reduction requested by the owner' });
  });

  test('a forecast is approved from draft only; a submitted one offers no button', async () => {
    global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => ({ success: true, data: String(url).includes('/forecast-versions')
      ? [{ id: 1, version_number: 1, name: 'Draft one', status: 'draft' }, { id: 2, version_number: 2, name: 'Sent one', status: 'submitted' }] : [] }) }));
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await act(async () => { [...container.querySelectorAll('[role="tab"]')].find((b) => b.textContent.includes('tabs.versions')).click(); });
    const rows = [...container.querySelectorAll('tbody tr')];
    expect(rows.find((row) => row.textContent.includes('Draft one')).querySelectorAll('button')).toHaveLength(1);
    expect(rows.find((row) => row.textContent.includes('Sent one')).querySelectorAll('button')).toHaveLength(0);
  });

  test('a list that does not load says so and loads again on request', async () => {
    let broken = true;
    global.fetch = jest.fn(async (url) => (broken && String(url).includes('/payment-applications')
      ? { ok: false, status: 500, json: async () => ({ error: 'raw database detail' }) } : { ok: true, json: async () => ({ success: true, data: [] }) }));
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    expect(container.textContent).not.toContain('raw database detail');
    broken = false;
    await act(async () => { container.querySelector('[role="alert"] button').click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  test('a create button stays disabled while its request is running', async () => {
    await act(async () => { root.render(<ProjectFinanceWorkbench projectId="42" invoices={[]} />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const tab = [...container.querySelectorAll('[role="tab"]')].find((button) => button.textContent.includes('finance.workbench.tabs.batches'));
    await act(async () => { tab.click(); });
    global.fetch.mockImplementation(() => new Promise(() => {}));
    const form = [...container.querySelectorAll('form')].find((node) => node.textContent.includes('finance.workbench.newBatch'));
    await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect([...form.querySelectorAll('button')].find((button) => button.textContent.includes('finance.workbench.create')).disabled).toBe(true);
  });
});
