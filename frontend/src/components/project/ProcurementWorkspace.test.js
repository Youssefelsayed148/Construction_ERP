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

  test('an unmatched invoice is approved only with a written reason, and only approved invoices are offered for payment', async () => {
    const mock = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(async (url, options) => (String(url).includes('/procurement/invoices?project_id=')
      ? { ok: true, json: async () => ({ success: true, data: [
        { id: 7, invoice_number: 'EXC-7', status: 'received', match_status: 'exception', total_amount: 10 },
        { id: 8, invoice_number: 'APP-8', status: 'approved', match_status: 'matched', total_amount: 20 },
      ] }) } : mock(url, options)));
    await act(async () => { root.render(<ProcurementWorkspace projectId="42" />); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const button = (text, scope = container) => [...scope.querySelectorAll('button')].find((b) => b.textContent.includes(text));
    await act(async () => { button('procurement.workspace.sections.invoices').click(); });
    expect([...container.querySelectorAll('#payment-invoice option')].map((o) => o.value)).toEqual(['', '8']);
    await act(async () => { button('procurement.actions.approveInvoiceOverride').click(); });
    const dialog = container.querySelector('[role="dialog"]');
    const approvals = () => global.fetch.mock.calls.filter(([url]) => String(url).includes('/procurement/invoices/7/approve'));
    const confirm = () => act(async () => { dialog.querySelector('button[type="submit"]').click(); });
    await confirm();
    expect(approvals()).toHaveLength(0);
    const input = dialog.querySelector('textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(input, 'balance arrives Sunday');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await confirm();
    expect(JSON.parse(approvals()[0][1].body)).toEqual({ override_reason: 'balance arrives Sunday' });
  });
});
