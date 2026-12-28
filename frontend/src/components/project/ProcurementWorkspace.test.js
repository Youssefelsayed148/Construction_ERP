import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProcurementWorkspace from './ProcurementWorkspace';

const mockShowToast = jest.fn();
const mockTranslate = (key) => key;
jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: mockTranslate }) }));
jest.mock('../common/Toast', () => ({ useToast: () => ({ showToast: mockShowToast }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

describe('ProcurementWorkspace', () => {
  let container; let root; let previousFetch;
  beforeEach(() => {
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url) => {
      let data = [];
      if (String(url).includes('/procurement/project/')) data = {
        purchase_requests: [], rfqs: [], purchase_orders: [], deliveries: [],
        material_inspection_requests: [], goods_receipt_notes: [],
      };
      else if (String(url).includes('/procurement/invoices?project_id=')) data = [
        { id: 1, invoice_number: 'MATCHED-1', status: 'received', match_status: 'matched' },
        { id: 2, invoice_number: 'EXCEPTION-1', status: 'exception', match_status: 'exception' },
      ];
      else if (String(url).includes('/analytics/spend') || String(url).includes('/analytics/vendor-performance')) data = { rows: [], totals: {} };
      return { ok: true, json: async () => ({ success: true, data }) };
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; jest.clearAllMocks(); });

  test('loads stage navigation and renders procurement sections', async () => {
    await act(async () => { root.render(<ProcurementWorkspace projectId="42" />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(container.textContent).toContain('procurement.workspace.title');
    expect(container.textContent).toContain('procurement.workspace.createPr');
    const invoiceTab = [...container.querySelectorAll('button')].find((button) => button.textContent.includes('procurement.workspace.sections.invoices'));
    await act(async () => { invoiceTab.click(); });
    expect(container.textContent).toContain('procurement.workspace.supplierInvoice');
    expect(container.textContent).toContain('procurement.workspace.recordPayment');
    expect(container.textContent).toContain('MATCHED-1');
    expect(container.querySelectorAll('button').length).toBeGreaterThan(0);
    expect([...container.querySelectorAll('.procurement-action-row button')].filter((button) => button.textContent.includes('procurement.actions.approveInvoice'))).toHaveLength(1);
    expect(container.textContent).toContain('EXCEPTION-1');
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/procurement/invoices?project_id=42'))).toBe(true);
  });

  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const openPaymentForm = async () => {
    await act(async () => { root.render(<ProcurementWorkspace projectId="42" />); });
    await flush();
    await act(async () => { [...container.querySelectorAll('button')].find((button) => button.textContent.includes('procurement.workspace.sections.invoices')).click(); });
    return container.querySelector('#payment-amount').closest('form');
  };
  const writes = () => global.fetch.mock.calls.filter(([, request]) => request?.method === 'POST').map(([url]) => String(url).split('/api')[1]);
  const submit = (form) => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

  test('a repeated submit while the payment is pending records it once', async () => {
    const form = await openPaymentForm();
    const load = global.fetch.getMockImplementation();
    let release;
    global.fetch.mockImplementation((url, options) => (options?.method === 'POST'
      ? new Promise((resolve) => { release = () => resolve({ ok: true, json: async () => ({ success: true, data: { id: 8 } }) }); })
      : load(url, options)));
    await act(async () => { submit(form); submit(form); });
    expect(writes()).toEqual(['/payments']);
    await act(async () => { release(); });
    await flush();
    expect(writes()).toEqual(['/payments']);
  });

  test('a failed allocation clears the form and says the payment already exists', async () => {
    const form = await openPaymentForm();
    form.querySelector('#payment-invoice').value = '1';
    const load = global.fetch.getMockImplementation();
    global.fetch.mockImplementation((url, options) => {
      if (options?.method !== 'POST') return load(url, options);
      const failed = String(url).includes('/allocate');
      return Promise.resolve({ ok: !failed, status: failed ? 400 : 201, json: async () => (failed ? { success: false, error_code: 'amount_exceeds_limit' } : { success: true, data: { id: 8 } }) });
    });
    form.querySelector('#payment-amount').value = '10';
    await act(async () => { submit(form); });
    await flush();
    expect(container.textContent).toContain('procurement.messages.paymentNotAllocated');
    expect(container.querySelector('#payment-amount').value).toBe('');
  });
});

