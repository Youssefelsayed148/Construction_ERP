import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProjectContracts from './ProjectContracts';
import { signInAs } from '../../testUtils/session';

jest.mock('../../hooks/useLocale', () => ({ useLocale: () => ({ locale: 'en', t: (key) => key }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;

const certificate = (id, status) => ({ id, certificate_number: `PC-${id}`, period_from: '2026-10-01', period_to: '2026-10-31', work_value: '1000.00', retention_deduction: '50.00', previous_paid: '0.00', penalties: '0', materials_deducted: '0', net_payable: '950.00', status });

describe('contracts of a project', () => {
  let container; let root; let previousFetch; let answers; let refuse;
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const show = async () => { await act(async () => { root.render(<ProjectContracts projectId="7" />); }); await flush(); };
  const button = (text, scope = container) => [...scope.querySelectorAll('button')].find((node) => node.textContent.includes(text));
  const click = async (node) => { await act(async () => { node.click(); }); await flush(); };
  const type = (selector, value) => act(async () => {
    const node = container.querySelector(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const openSubcontract = async () => { await show(); await click(button('commercial.contracts.open SC-8')); };
  const writes = () => global.fetch.mock.calls.filter(([, options]) => options?.method && options.method !== 'GET')
    .map(([url, options]) => [options.method, String(url).split('/api')[1], JSON.parse(options.body)]);
  beforeEach(() => {
    signInAs('commercial_manager');
    refuse = null;
    answers = {
      '/commercial/contracts/7': { data: [{ id: 5, contract_number: 'CC-5', title: 'Main', original_value: 900, status: 'active' }] },
      '/subcontractors/contracts/7': { data: [{ id: 8, contract_number: 'SC-8', sub_name_en: 'Blocks Co', contract_value: 5000, retention_percent: '5.00', status: 'active' }] },
      '/subcontractors/certificates/8': { data: [certificate(3, 'draft'), certificate(2, 'certified'), certificate(1, 'paid')], paid_to_date: '950.00' },
      '/commercial/subcontracts/8/parties': { data: [{ id: 4, party_role: 'guarantor', name_en: 'Surety', share_pct: '40.00', is_signatory: true }] },
      '/commercial/contracts/5/parties': { data: [] },
      '/organizations': { data: [{ id: 6, name_en: 'Bank' }] },
    };
    previousFetch = global.fetch;
    global.fetch = jest.fn(async (url, options) => {
      const path = String(url).split('/api')[1].split('?')[0];
      if (refuse && options?.method) return new Response(JSON.stringify({ success: false, error_code: refuse }), { status: 409 });
      return new Response(JSON.stringify({ success: true, ...(options?.method ? { data: {} } : answers[path] || { data: [] }) }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); global.fetch = previousFetch; window.localStorage.clear(); });

  test('lists both kinds; a client contract has parties but no subcontractor payments', async () => {
    await show();
    expect([...container.querySelectorAll('tbody tr')].map((row) => row.querySelector('td').textContent)).toEqual(['CC-5', 'SC-8']);
    await click(button('commercial.contracts.open CC-5'));
    expect(container.textContent).toContain('commercial.contracts.parties.empty');
    expect(container.textContent).not.toContain('commercial.contracts.certificates.title');
    await click(button('commercial.contracts.back'));
    expect(container.textContent).toContain('SC-8');
  });

  test('proposes retention from the contract and what was already paid, and refuses a wrong period or net', async () => {
    await openSubcontract();
    await click(button('certificates.add'));
    expect(container.querySelector('#certificate-previous_paid').value).toBe('950');
    await type('#certificate-period_from', '2026-11-01'); await type('#certificate-period_to', '2026-10-01');
    await type('#certificate-work_value', '3000');
    expect(container.querySelector('#certificate-retention_deduction').value).toBe('150.00');
    const save = () => click(container.querySelector('form [type="submit"]'));
    await save();
    expect(container.textContent).toContain('errors.sub_certificate_period_invalid');
    await type('#certificate-period_to', '2026-11-30');
    await type('#certificate-previous_paid', '100'); await save();
    expect(container.querySelector('#certificate-previous_paid-error')).not.toBeNull();
    await type('#certificate-previous_paid', '950'); await type('#certificate-penalties', '1900'); await save();
    expect(container.textContent).toContain('errors.certificate_net_non_positive');
    expect(writes()).toEqual([]);
    // A typed retention stays when the work value changes.
    await type('#certificate-penalties', ''); await type('#certificate-retention_deduction', '10'); await type('#certificate-work_value', '4000');
    await save();
    expect(writes()).toEqual([['POST', '/subcontractors/certificates', { sub_contract_id: 8, period_from: '2026-11-01', period_to: '2026-11-30', work_value: 4000, retention_deduction: 10, previous_paid: 950, penalties: 0, materials_deducted: 0, notes: '' }]]);
  });

  test('offers one step per certificate, asks first, and shows a refusal', async () => {
    await openSubcontract();
    const row = (id) => container.querySelector(`[data-item-id="${id}"]`);
    expect(row(1).querySelector('button')).toBeNull();
    expect(button('actions.certified', row(3))).toBeTruthy();
    await click(button('actions.paid', row(2)));
    expect(writes()).toEqual([]);
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog.textContent).toContain('PC-2');
    refuse = 'sub_certificate_previous_paid_too_low';
    await click(button('actions.paid', dialog));
    expect(writes()).toEqual([['PUT', '/subcontractors/certificates/2', { status: 'paid' }]]);
    expect(container.querySelector('[role="alert"]').textContent).toBe('errors.sub_certificate_previous_paid_too_low');
  });

  test('cancels an unpaid certificate with a reason', async () => {
    await openSubcontract();
    const row = (id) => container.querySelector(`[data-item-id="${id}"]`);
    expect([1, 2, 3].map((id) => Boolean(button('actions.cancel', row(id))))).toEqual([false, true, true]);
    await click(button('actions.cancel', row(2)));
    const dialog = container.querySelector('[role="dialog"]');
    await click(button('actions.cancel', dialog));
    expect(writes()).toEqual([]);
    await type('[role="dialog"] textarea', 'wrong amount');
    await click(button('actions.cancel', dialog));
    expect(writes()).toEqual([['PUT', '/subcontractors/certificates/2/cancel', { reason: 'wrong amount' }]]);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  test('adds a party by organization or by name, and edits one', async () => {
    signInAs('owner_ceo');
    await openSubcontract();
    await click(button('parties.add'));
    await type('#party-party_role', 'insurer');
    await click(container.querySelector('form [type="submit"]'));
    expect(container.textContent).toContain('errors.contract_party_name_required');
    await type('#party-organization_id', '6');
    expect(container.querySelector('#party-name_en')).toBeNull();
    await click(container.querySelector('form [type="submit"]'));
    expect(writes()[0]).toEqual(['POST', '/commercial/subcontracts/8/parties', { party_role: 'insurer', contact_name: null, contact_email: null, notes: null, share_pct: null, is_signatory: false, organization_id: 6 }]);
    await click(button('common.edit'));
    await type('#party-share_pct', '55');
    await click(container.querySelector('form [type="submit"]'));
    expect(writes()[1]).toEqual(['PUT', '/commercial/parties/4', { party_role: 'guarantor', contact_name: null, contact_email: null, notes: null, share_pct: 55, is_signatory: true, name_en: 'Surety', name_ar: null }]);
  });

  test('finance pays but does nothing else, and a failed load can be tried again', async () => {
    signInAs('finance_manager');
    await openSubcontract();
    for (const text of ['certificates.add', 'actions.certified', 'actions.cancel', 'parties.add', 'common.edit']) expect([text, button(text)]).toEqual([text, undefined]);
    expect(container.textContent).toContain('PC-3');
    expect(button('actions.paid')).toBeTruthy();
    global.fetch.mockImplementationOnce(async () => new Response('{}', { status: 500 }));
    await click(button('commercial.contracts.back'));
    await click(button('projects.operations.refresh'));
    expect(button('common.states.retry')).toBeTruthy();
    await click(button('common.states.retry'));
    expect(button('common.states.retry')).toBeUndefined();
  });
});
