import { apiFetch, apiUrl } from '../../services/apiClient';
import React, { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { ErrorState } from '../common/States';
import ReasonDialog from '../common/ReasonDialog';
import RecordSelect from './RecordSelect';
import { projectApi } from './projectApi';
import ConfirmDialog from '../common/ConfirmDialog';
import useReasonPrompt from '../common/useReasonPrompt';
import { formatCurrency, localizedName } from '../../utils/formatters';
import { translateStatus, translateEnum } from '../../i18n/enums';
import { projectCan } from '../../utils/projectActions';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;
const headers = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${localStorage.getItem('token')}`,
});

async function request(path, method = 'GET', payload) {
  const response = await apiFetch(`${API_URL}${path}`, {
    method,
    headers: headers(),
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) throw new Error(body.error_code || 'request_failed');
  return body.data;
}

const contractRoute = (party) => (party === 'client' ? 'GET /commercial/contracts/:projectId' : 'GET /subcontractors/contracts/:projectId');
const EMPTY = { applications: [], certificates: [], budgets: [], forecasts: [], creditNotes: [], batches: [], releases: [], supplierInvoices: [], commitments: [], costCodes: [] };
const numberValue = (value) => value === '' ? null : Number(value);

export default function ProjectFinanceWorkbench({ projectId, invoices = [] }) {
  const { t } = useLocale();
  const can = projectCan(projectId);
  // Each tab needs the grant of the list it shows: budget, forecast and commitment figures are internal cost.
  const tabs = [
    ['applications', 'GET /commercial/payment-applications'], ['versions', 'GET /commercial/project/:projectId/budget-versions'],
    ['creditNotes', 'GET /finance-ledger/credit-notes'], ['batches', 'GET /finance-ledger/credit-notes'], ['retention', 'GET /finance-ledger/credit-notes'],
    ['commitments', 'GET /commercial/project/:projectId/commitments'],
  ].filter(([, route]) => can(route)).map(([key]) => key);
  const [chosenTab, setTab] = useState('');
  const tab = tabs.includes(chosenTab) ? chosenTab : tabs[0];
  const [data, setData] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const { withReason, reasonDialog } = useReasonPrompt();
  // The action waiting for its confirmation: { key, path, reference, label, success } and, when the API takes a reason,
  // the body it goes in.
  const [pending, setPending] = useState(null);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [application, setApplication] = useState({ party_type: 'client', contract_id: '', claimed_work: '', claimed_variations: '', claimed_materials: '' });
  const [budget, setBudget] = useState({ name: '', cost_code_id: '', amount: '' });
  const [forecastName, setForecastName] = useState('');
  const [forecastLines, setForecastLines] = useState([{ cost_code_id: '', forecast_amount: '' }]);
  const [creditNote, setCreditNote] = useState({ party_type: 'client', invoice_id: '', supplier_invoice_id: '', amount: '', reason: '' });
  const [batch, setBatch] = useState({ supplier_invoice_id: '', amount: '', currency: 'EGP', payment_date: '' });
  const [retentionRelease, setRetentionRelease] = useState({ party_type: 'client', amount: '', reference_id: '' });
  const [retentionKey, setRetentionKey] = useState('');
  const [voidReason, setVoidReason] = useState('');
  const [adjustment, setAdjustment] = useState({ commitment_id: '', cancelled_amount: '', reason: '' });

  const load = useCallback(async () => {
    setLoading(true);
    const may = projectCan(projectId);
    const paths = {
      ...(may('GET /commercial/payment-applications') ? {
        applications: `/commercial/payment-applications?project_id=${projectId}`,
        certificates: `/commercial/payment-certificates?project_id=${projectId}` } : {}),
      ...(may('GET /commercial/project/:projectId/budget-versions') ? {
        budgets: `/commercial/project/${projectId}/budget-versions`,
        forecasts: `/commercial/project/${projectId}/forecast-versions` } : {}),
      ...(may('GET /finance-ledger/credit-notes') ? {
        creditNotes: `/finance-ledger/credit-notes?project_id=${projectId}`,
        batches: '/finance-ledger/payment-batches',
        releases: `/finance-ledger/retention/releases?project_id=${projectId}` } : {}),
      ...(may('GET /procurement/invoices') ? { supplierInvoices: `/procurement/invoices?project_id=${projectId}&limit=1000` }
        : may('GET /finance-ledger/supplier-invoice-choices') ? { supplierInvoices: `/finance-ledger/supplier-invoice-choices?project_id=${projectId}&limit=1000` } : {}),
      ...(may('GET /costing/codes') ? { costCodes: '/costing/codes?limit=1000' }
        : may('GET /commercial/cost-code-choices') ? { costCodes: '/commercial/cost-code-choices?limit=1000' } : {}),
      ...(may('GET /commercial/project/:projectId/commitments') ? { commitments: `/commercial/project/${projectId}/commitments` } : {}),
    };
    const results = await Promise.all(Object.entries(paths).map(async ([key, path]) => {
      try { return [key, await request(path), null]; } catch (error) { return [key, [], error.message]; }
    }));
    const next = { ...EMPTY }; const nextErrors = {};
    results.forEach(([key, value, error]) => { next[key] = value || []; if (error) nextErrors[key] = error; });
    setData(next); setErrors(nextErrors); setLoading(false);
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const run = async (key, path, method = 'POST', payload = {}, successKey = 'saved') => {
    setBusy(key); setErrors((old) => ({ ...old, action: '' })); setNotice('');
    try {
      await withReason((extra) => request(path, method, { ...payload, ...extra }));
      setNotice(t(`finance.workbench.${successKey}`));
      await load();
      return true;
    } catch (error) {
      setErrors((old) => ({ ...old, action: t(`errors.${error.message}`, { defaultValue: t('finance.workbench.actionError') }) }));
    } finally { setBusy(''); }
  };

  const ask = (target) => { setErrors((old) => ({ ...old, action: '' })); setPending(target); };
  // A refused action keeps its dialog open, with the typed reason and the refusal.
  const confirmPending = async (reason) => {
    if (await run(pending.key, pending.path, 'POST', pending.body ? pending.body(reason) : {}, pending.success)) setPending(null);
  };

  const createApplication = (event) => {
    event.preventDefault();
    const body = {
      party_type: application.party_type,
      project_id: Number(projectId),
      client_contract_id: application.party_type === 'client' ? Number(application.contract_id) : null,
      sub_contract_id: application.party_type === 'subcontractor' ? Number(application.contract_id) : null,
      claimed_work: Number(application.claimed_work || 0),
      claimed_variations: Number(application.claimed_variations || 0),
      claimed_materials: Number(application.claimed_materials || 0),
    };
    run('application:create', '/commercial/payment-applications', 'POST', body, 'created');
  };

  const createBudget = (event) => {
    event.preventDefault();
    run('budget:create', '/commercial/budget-versions', 'POST', {
      project_id: Number(projectId), name: budget.name,
      lines: [{ cost_code_id: numberValue(budget.cost_code_id), amount: Number(budget.amount) }],
    }, 'created').then((saved) => { if (saved) setBudget({ name: '', cost_code_id: '', amount: '' }); });
  };

  const createForecast = (event) => {
    event.preventDefault();
    run('forecast:create', '/commercial/forecast-versions', 'POST', {
      project_id: Number(projectId), name: forecastName,
      lines: forecastLines.map((line) => ({ cost_code_id: numberValue(line.cost_code_id), forecast_amount: Number(line.forecast_amount) })),
    }, 'created').then((saved) => { if (saved) setForecastName(''); });
  };

  const createCreditNote = (event) => {
    event.preventDefault();
    run('credit:create', '/finance-ledger/credit-notes', 'POST', {
      party_type: creditNote.party_type,
      ...(creditNote.party_type === 'client' ? { invoice_id: Number(creditNote.invoice_id) } : { supplier_invoice_id: Number(creditNote.supplier_invoice_id) }),
      amount: Number(creditNote.amount), reason: creditNote.reason,
    }, 'created');
  };

  const createBatch = (event) => {
    event.preventDefault();
    run('batch:create', '/finance-ledger/payment-batches', 'POST', {
      currency: batch.currency.toUpperCase(), payment_date: batch.payment_date || null,
      items: [{ supplier_invoice_id: Number(batch.supplier_invoice_id), amount: Number(batch.amount), project_id: Number(projectId) }],
    }, 'created');
  };

  const createRetentionRelease = async (event) => {
    event.preventDefault();
    const idempotencyKey = retentionKey || window.crypto.randomUUID();
    setRetentionKey(idempotencyKey); setBusy('retention:create'); setErrors((old) => ({ ...old, action: '' })); setNotice('');
    try {
      await request('/finance-ledger/retention/releases', 'POST', {
        project_id: Number(projectId), party_type: retentionRelease.party_type,
        amount: Number(retentionRelease.amount), idempotency_key: idempotencyKey,
        ...(retentionRelease.reference_id ? { [retentionRelease.party_type === 'client' ? 'invoice_id' : 'payment_certificate_id']: Number(retentionRelease.reference_id) } : {}),
      });
      setRetentionKey(''); setNotice(t('finance.workbench.submitted')); await load();
    } catch (error) {
      setErrors((old) => ({ ...old, action: t(`errors.${error.message}`, { defaultValue: t('finance.workbench.actionError') }) }));
    } finally { setBusy(''); }
  };

  const adjustCommitment = async (event) => {
    event.preventDefault();
    setBusy('commitment:adjust'); setErrors((old) => ({ ...old, action: '' })); setNotice('');
    try {
      await request(`/commercial/commitments/${adjustment.commitment_id}/adjust`, 'POST', {
        cancelled_amount: Number(adjustment.cancelled_amount),
        reason: adjustment.reason,
      });
      setAdjustment({ commitment_id: '', cancelled_amount: '', reason: '' });
      setNotice(t('finance.workbench.saved')); await load();
    } catch (error) {
      setErrors((old) => ({ ...old, action: t(`errors.${error.message}`, { defaultValue: t('finance.workbench.actionError') }) }));
    } finally { setBusy(''); }
  };

  // The documents that hold retention; naming one releases from its contract. Optional when only one contract holds any.
  const retentionHolders = retentionRelease.party_type === 'client'
    ? invoices.filter((row) => Number(row.retention_amount) > 0).map((row) => ({ id: row.id, label: row.invoice_number, amount: row.retention_amount }))
    : data.certificates.filter((row) => row.party_type === 'subcontractor' && Number(row.retention_held) > 0).map((row) => ({ id: row.id, label: row.certificate_number, amount: row.retention_held }));

  // Without the list (no permission, or it did not load) the number can still be typed.
  const costCodeField = (value, onChange) => (data.costCodes.length
    ? <label>{t('finance.workbench.costCode')}<select value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{t('finance.workbench.noCostCode')}</option>
      {data.costCodes.map((code) => <option key={code.id} value={code.id}>{code.code} · {localizedName(code)}</option>)}
    </select></label>
    : <label>{t('finance.workbench.costCodeId')}<input type="number" min="1" value={value} onChange={(event) => onChange(event.target.value)} /></label>);
  const picksInvoice = (can('GET /procurement/invoices') || can('GET /finance-ledger/supplier-invoice-choices')) && !errors.supplierInvoices;
  // Roles that may not read the invoices get a list without amounts.
  const supplierOf = (invoice) => localizedName({ name: invoice.supplier_name, name_en: invoice.supplier_name_en, name_ar: invoice.supplier_name_ar });
  const payableInvoices = data.supplierInvoices.filter((invoice) => invoice.status === 'approved');

  const empty = (key) => (errors[key] ? <ErrorState message={t(`finance.workbench.${key === 'batches' ? 'batchScope' : 'projectDataUnavailable'}`)} onRetry={load} /> : !data[key].length && <p className="empty-state">{t('finance.workbench.empty')}</p>);
  if (loading) return <div className="card" role="status" aria-busy="true" style={{ padding: 32, textAlign: 'center' }}><span className="spinner" /></div>;

  return (
    <section className="finance-workbench" aria-labelledby="finance-workbench-title">
      <h2 id="finance-workbench-title">{t('finance.workbench.title')}</h2>
      <p className="alert alert-warning" role="note">{t('finance.workbench.provisionalNotice')}</p>
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {errors.action && <p className="alert alert-danger" role="alert">{errors.action}</p>}
      <div className="operations-tabs" role="tablist" aria-label={t('finance.workbench.tabsLabel')}>
        {tabs.map((key) => <button key={key} type="button" role="tab" aria-selected={tab === key}
          className={`btn ${tab === key ? 'btn-primary' : ''}`} onClick={() => setTab(key)}>
          {t(`finance.workbench.tabs.${key}`)}
        </button>)}
      </div>

      {tab === 'applications' && <div className="finance-record-grid">
        {can('POST /commercial/payment-applications') && <form className="card form-grid" onSubmit={createApplication}>
          <h3>{t('finance.workbench.newApplication')}</h3>
          <label>{t('finance.workbench.party')}
            <select value={application.party_type} onChange={(event) => setApplication({ ...application, party_type: event.target.value })}>
              <option value="client">{t('finance.workbench.client')}</option><option value="subcontractor">{t('finance.workbench.subcontractor')}</option>
            </select>
          </label>
          {can(contractRoute(application.party_type)) ? <RecordSelect key={application.party_type} id="application-contract" required label={t('finance.workbench.contract')} value={application.contract_id}
            onChange={(value) => setApplication((old) => ({ ...old, contract_id: value }))} labelOf={(row) => [row.contract_number, row.title || localizedName(row, undefined, ['sub_name'])].filter(Boolean).join(' · ')}
            load={async (offset) => projectApi(apiUrl(`${application.party_type === 'client' ? '/commercial' : '/subcontractors'}/contracts/${projectId}?limit=200&offset=${offset}`))} />
            : <label>{t('finance.workbench.contractId')}<input required type="number" min="1" value={application.contract_id} onChange={(event) => setApplication({ ...application, contract_id: event.target.value })} /></label>}
          {['claimed_work', 'claimed_variations', 'claimed_materials'].map((field) => <label key={field}>{t(`finance.workbench.${field}`)}
            <input type="number" min="0" step="0.01" value={application[field]} onChange={(event) => setApplication({ ...application, [field]: event.target.value })} />
          </label>)}
          <button className="btn btn-primary" disabled={busy === 'application:create'}>{t('finance.workbench.create')}</button>
        </form>}
        <div className="table-container"><h3>{t('finance.workbench.applications')}</h3><table className="table"><thead><tr>
          <th>{t('finance.workbench.number')}</th><th>{t('finance.workbench.party')}</th><th>{t('common.status')}</th><th>{t('finance.workbench.claimed')}</th><th>{t('common.actions')}</th>
        </tr></thead><tbody>{data.applications.map((row) => <tr key={row.id}>
          <td>{row.application_number}</td><td>{t(`finance.workbench.${row.party_type}`)}</td><td>{translateStatus(t, row.status)}</td>
          <td>{formatCurrency(Number(row.claimed_work || 0) + Number(row.claimed_variations || 0) + Number(row.claimed_materials || 0))}</td>
          <td>{row.status === 'draft' && can('POST /commercial/payment-applications/:id/submit') && <button className="btn btn-sm" disabled={busy === `application:${row.id}`} onClick={() => run(`application:${row.id}`, `/commercial/payment-applications/${row.id}/submit`, 'POST', {}, 'submitted')}>{t('finance.workbench.submit')}</button>}
            {row.status === 'submitted' && can('POST /commercial/payment-applications/:id/certify') && <button className="btn btn-sm btn-primary" disabled={busy === `application:${row.id}`} onClick={() => run(`application:${row.id}`, `/commercial/payment-applications/${row.id}/certify`, 'POST', { certified_work: Number(row.claimed_work || 0), certified_variations: Number(row.claimed_variations || 0), certified_materials: Number(row.claimed_materials || 0) }, 'certified')}>{t('finance.workbench.certify')}</button>}
            {row.status === 'submitted' && can('POST /commercial/payment-applications/:id/reject') && <button className="btn btn-sm btn-danger" disabled={busy === `application:${row.id}`} onClick={() => ask({ key: `application:${row.id}`, path: `/commercial/payment-applications/${row.id}/reject`, reference: row.application_number, label: 'reject', success: 'rejected', body: (reason) => ({ reason }) })}>{t('finance.workbench.reject')}</button>}
            {['draft', 'submitted'].includes(row.status) && can('POST /commercial/payment-applications/:id/withdraw') && <button className="btn btn-sm" disabled={busy === `application:${row.id}`} onClick={() => ask({ key: `application:${row.id}`, path: `/commercial/payment-applications/${row.id}/withdraw`, reference: row.application_number, label: 'withdraw', success: 'withdrawn' })}>{t('finance.workbench.withdraw')}</button>}</td>
        </tr>)}</tbody></table>{empty('applications')}</div>
        <div className="table-container"><h3>{t('finance.workbench.certificates')}</h3><table className="table"><thead><tr><th>{t('finance.workbench.number')}</th><th>{t('finance.workbench.net')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead><tbody>
          {data.certificates.map((row) => <tr key={row.id}><td>{row.certificate_number}</td><td>{formatCurrency(row.net_certificate || 0)}</td><td>{translateStatus(t, row.status)}</td><td>
            {row.status === 'draft' && can('POST /commercial/payment-certificates/:id/start') && <button className="btn btn-sm" disabled={busy === `certificate:${row.id}`} onClick={() => run(`certificate:${row.id}`, `/commercial/payment-certificates/${row.id}/start`, 'POST', {}, 'started')}>{t('finance.workbench.startWorkflow')}</button>}
            {row.workflow_instance_id && !['certified', 'rejected', 'void'].includes(row.status) && can('POST /commercial/payment-certificates/:id/decide') && <button className="btn btn-sm btn-primary" disabled={busy === `certificate:${row.id}`} onClick={() => run(`certificate:${row.id}`, `/commercial/payment-certificates/${row.id}/decide`, 'POST', { decision: 'approve' }, 'approved')}>{t('finance.workbench.approve')}</button>}
            {row.workflow_instance_id && !['certified', 'rejected', 'void'].includes(row.status) && can('POST /commercial/payment-certificates/:id/decide') && <button className="btn btn-sm btn-danger" disabled={busy === `certificate:${row.id}`} onClick={() => ask({ key: `certificate:${row.id}`, path: `/commercial/payment-certificates/${row.id}/decide`, reference: row.certificate_number, label: 'reject', success: 'rejected', body: (comment) => ({ decision: 'reject', comment }) })}>{t('finance.workbench.reject')}</button>}
          </td></tr>)}
        </tbody></table>{empty('certificates')}</div>
      </div>}

      {tab === 'versions' && <div className="finance-record-grid">
        {can('POST /commercial/budget-versions') && <form className="card form-grid" onSubmit={createBudget}><h3>{t('finance.workbench.newBudget')}</h3>
          <label>{t('common.name')}<input required value={budget.name} onChange={(event) => setBudget({ ...budget, name: event.target.value })} /></label>
          {costCodeField(budget.cost_code_id, (value) => setBudget({ ...budget, cost_code_id: value }))}
          <label>{t('finance.workbench.amount')}<input required type="number" min="0" step="0.01" value={budget.amount} onChange={(event) => setBudget({ ...budget, amount: event.target.value })} /></label>
          <button className="btn btn-primary" disabled={busy === 'budget:create'}>{t('finance.workbench.create')}</button>
        </form>}
        {can('POST /commercial/forecast-versions') && <form className="card form-grid" onSubmit={createForecast}><h3>{t('finance.workbench.newForecast')}</h3>
          <label>{t('common.name')}<input required value={forecastName} onChange={(event) => setForecastName(event.target.value)} /></label>
          {forecastLines.map((line, index) => <div className="finance-forecast-line" key={index}>
            {costCodeField(line.cost_code_id, (value) => setForecastLines((rows) => rows.map((row, i) => i === index ? { ...row, cost_code_id: value } : row)))}
            <label>{t('finance.workbench.estimateToComplete')}<input required type="number" min="0" step="0.01" value={line.forecast_amount} onChange={(event) => setForecastLines((rows) => rows.map((row, i) => i === index ? { ...row, forecast_amount: event.target.value } : row))} /></label>
            {forecastLines.length > 1 && <button type="button" className="btn" onClick={() => setForecastLines((rows) => rows.filter((_, i) => i !== index))}>{t('finance.workbench.removeLine')}</button>}
          </div>)}
          <button type="button" className="btn" onClick={() => setForecastLines((rows) => [...rows, { cost_code_id: '', forecast_amount: '' }])}>{t('finance.workbench.addLine')}</button>
          <button className="btn btn-primary" disabled={busy === 'forecast:create'}>{t('finance.workbench.create')}</button>
        </form>}
        <VersionTable title={t('finance.workbench.budgets')} rows={data.budgets} valueKey="total" t={t} empty={empty('budgets')} actions={(row) => <>
          {row.status === 'draft' && can('POST /commercial/budget-versions/:id/submit') && <button className="btn btn-sm" disabled={busy === `budget:${row.id}`} onClick={() => run(`budget:${row.id}`, `/commercial/budget-versions/${row.id}/submit`, 'POST', {}, 'submitted')}>{t('finance.workbench.submit')}</button>}
          {row.status === 'submitted' && can('POST /commercial/budget-versions/:id/decide') && <>
            <button className="btn btn-sm" disabled={busy === `budget:${row.id}`} onClick={() => run(`budget:${row.id}`, `/commercial/budget-versions/${row.id}/decide`, 'POST', { decision: 'approve' }, 'approved')}>{t('finance.workbench.approve')}</button>
            <button className="btn btn-sm btn-danger" onClick={() => ask({ key: `budget:${row.id}`, path: `/commercial/budget-versions/${row.id}/decide`, reference: `${row.name} · ${row.version_no}`, label: 'reject', success: 'rejected', body: (comment) => ({ decision: 'reject', comment }) })}>{t('finance.workbench.reject')}</button></>}
        </>} />
        {/* A forecast has no submit step: only a draft can be approved. */}
        <VersionTable title={t('finance.workbench.forecasts')} rows={data.forecasts} valueKey="total_forecast" t={t} empty={empty('forecasts')} actions={(row) => (
          row.status === 'draft' && can('POST /commercial/forecast-versions/:id/approve') && <button className="btn btn-sm" disabled={busy === `forecast:${row.id}`} onClick={() => run(`forecast:${row.id}`, `/commercial/forecast-versions/${row.id}/approve`, 'POST', {}, 'approved')}>{t('finance.workbench.approve')}</button>
        )} />
      </div>}

      {tab === 'creditNotes' && <div className="finance-record-grid">
        {can('POST /finance-ledger/credit-notes') && <form className="card form-grid" onSubmit={createCreditNote}><h3>{t('finance.workbench.newCreditNote')}</h3>
          <label>{t('finance.workbench.party')}<select value={creditNote.party_type} onChange={(event) => setCreditNote({ ...creditNote, party_type: event.target.value, invoice_id: '', supplier_invoice_id: '' })}>
            <option value="client">{t('finance.workbench.client')}</option><option value="supplier">{t('finance.workbench.supplier')}</option>
          </select></label>
          <label>{t('finance.workbench.invoice')}<select required value={creditNote.party_type === 'client' ? creditNote.invoice_id : creditNote.supplier_invoice_id}
            onChange={(event) => setCreditNote({ ...creditNote, [creditNote.party_type === 'client' ? 'invoice_id' : 'supplier_invoice_id']: event.target.value })}>
            <option value="">{t('finance.workbench.selectInvoice')}</option>
            {creditNote.party_type === 'client'
              ? invoices.filter((invoice) => !['void', 'cancelled'].includes(invoice.status)).map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.invoice_number} · {formatCurrency(invoice.amount)}</option>)
              : data.supplierInvoices.filter((invoice) => ['approved', 'partially_credited'].includes(invoice.status)).map((invoice) => <option key={invoice.id} value={invoice.id}>{[invoice.invoice_number, supplierOf(invoice), invoice.total_amount != null && formatCurrency(invoice.total_amount)].filter(Boolean).join(' · ')}</option>)}
          </select></label>
          <label>{t('finance.workbench.amount')}<input required type="number" min="0.01" step="0.01" value={creditNote.amount} onChange={(event) => setCreditNote({ ...creditNote, amount: event.target.value })} /></label>
          <label>{t('finance.workbench.reason')}<input required minLength="3" value={creditNote.reason} onChange={(event) => setCreditNote({ ...creditNote, reason: event.target.value })} /></label>
          <button className="btn btn-primary" disabled={busy === 'credit:create'}>{t('finance.workbench.create')}</button>
        </form>}
        <div className="table-container"><h3>{t('finance.workbench.creditNotes')}</h3><table className="table"><thead><tr><th>{t('finance.workbench.number')}</th><th>{t('finance.workbench.amount')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead><tbody>
          {data.creditNotes.map((row) => <tr key={row.id}><td>{row.credit_note_number}</td><td>{formatCurrency(row.amount)}</td><td>{translateStatus(t, row.status)}</td><td>{row.status === 'draft' && can('POST /finance-ledger/credit-notes/:id/issue') && <button className="btn btn-sm btn-primary" disabled={busy === `credit:${row.id}`} onClick={() => run(`credit:${row.id}`, `/finance-ledger/credit-notes/${row.id}/issue`, 'POST', {}, 'issued')}>{t('finance.workbench.issue')}</button>}
            {['draft', 'issued'].includes(row.status) && can('POST /finance-ledger/credit-notes/:id/void') && <button className="btn btn-sm btn-danger" disabled={busy === `credit:${row.id}`} onClick={() => ask({ key: `credit:${row.id}`, path: `/finance-ledger/credit-notes/${row.id}/void`, reference: row.credit_note_number, label: 'voidCreditNote', success: 'creditNoteVoided', body: (reason) => ({ reason }) })}>{t('finance.workbench.voidCreditNote')}</button>}</td></tr>)}
        </tbody></table>{empty('creditNotes')}</div>
      </div>}

      {tab === 'batches' && <div className="finance-record-grid">
        {can('POST /finance-ledger/payment-batches') && <form className="card form-grid" onSubmit={createBatch}><h3>{t('finance.workbench.newBatch')}</h3>
          <p>{t(`finance.workbench.${picksInvoice ? 'batchPickHelp' : 'batchHelp'}`)}</p>
          {picksInvoice ? <label>{t('finance.workbench.supplierInvoice')}<select required value={batch.supplier_invoice_id} onChange={(event) => setBatch({ ...batch, supplier_invoice_id: event.target.value })}>
            <option value="">{t(`finance.workbench.${payableInvoices.length ? 'selectInvoice' : 'noPayableInvoices'}`)}</option>
            {payableInvoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{[invoice.invoice_number, supplierOf(invoice), invoice.total_amount != null && formatCurrency(invoice.total_amount)].filter(Boolean).join(' · ')}</option>)}
          </select></label>
            : <label>{t('finance.workbench.supplierInvoiceId')}<input required type="number" min="1" value={batch.supplier_invoice_id} onChange={(event) => setBatch({ ...batch, supplier_invoice_id: event.target.value })} /></label>}
          <label>{t('finance.workbench.amount')}<input required type="number" min="0.01" step="0.01" value={batch.amount} onChange={(event) => setBatch({ ...batch, amount: event.target.value })} /></label>
          <label>{t('finance.workbench.currency')}<input required maxLength="3" value={batch.currency} onChange={(event) => setBatch({ ...batch, currency: event.target.value })} /></label>
          <label>{t('finance.workbench.paymentDate')}<input type="date" value={batch.payment_date} onChange={(event) => setBatch({ ...batch, payment_date: event.target.value })} /></label>
          <button className="btn btn-primary" disabled={busy === 'batch:create'}>{t('finance.workbench.create')}</button>
        </form>}
        <div className="table-container"><h3>{t('finance.workbench.batches')}</h3><table className="table"><thead><tr><th>{t('finance.workbench.number')}</th><th>{t('finance.workbench.amount')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead><tbody>
          {data.batches.map((row) => <tr key={row.id}><td>{row.batch_number}</td><td>{formatCurrency(row.total ?? null)}</td><td>{translateStatus(t, row.status)}</td><td>
            {row.status === 'draft' && can('POST /finance-ledger/payment-batches/:id/submit') && <button className="btn btn-sm" disabled={busy === `batch:${row.id}`} onClick={() => run(`batch:${row.id}`, `/finance-ledger/payment-batches/${row.id}/submit`, 'POST', {}, 'submitted')}>{t('finance.workbench.submit')}</button>}
            {row.status === 'submitted' && can('POST /finance-ledger/payment-batches/:id/approve') && <button className="btn btn-sm btn-primary" disabled={busy === `batch:${row.id}`} onClick={() => run(`batch:${row.id}`, `/finance-ledger/payment-batches/${row.id}/approve`, 'POST', {}, 'approved')}>{t('finance.workbench.approve')}</button>}
            {row.status === 'approved' && can('POST /finance-ledger/payment-batches/:id/release') && <button className="btn btn-sm btn-primary" disabled={busy === `batch:${row.id}`} onClick={() => run(`batch:${row.id}`, `/finance-ledger/payment-batches/${row.id}/release`, 'POST', {}, 'released')}>{t('finance.workbench.release')}</button>}
            {['draft', 'submitted', 'approved'].includes(row.status) && can('POST /finance-ledger/payment-batches/:id/cancel') && <button className="btn btn-sm btn-danger" disabled={busy === `batch:${row.id}`} onClick={() => ask({ key: `batch:${row.id}`, path: `/finance-ledger/payment-batches/${row.id}/cancel`, reference: row.batch_number, label: 'cancelBatch', success: 'batchCancelled', body: (reason) => ({ reason }) })}>{t('finance.workbench.cancelBatch')}</button>}
          </td></tr>)}
        </tbody></table>{empty('batches')}</div>
      </div>}

      {tab === 'retention' && <div className="finance-record-grid">
        {can('POST /finance-ledger/retention/releases') && <form className="card form-grid" onSubmit={createRetentionRelease}><h3>{t('finance.workbench.newRetentionRelease')}</h3>
          <p>{t('finance.workbench.retentionHelp')}</p>
          <label>{t('finance.workbench.party')}<select value={retentionRelease.party_type} onChange={(event) => setRetentionRelease({ ...retentionRelease, party_type: event.target.value, reference_id: '' })}>
            <option value="client">{t('finance.workbench.client')}</option><option value="subcontractor">{t('finance.workbench.subcontractor')}</option>
          </select></label>
          <label>{t('finance.workbench.retentionReference')}<select value={retentionRelease.reference_id} onChange={(event) => setRetentionRelease({ ...retentionRelease, reference_id: event.target.value })}>
            <option value="">{t('finance.workbench.retentionReferenceOnly')}</option>
            {retentionHolders.map((row) => <option key={row.id} value={row.id}>{row.label} ({formatCurrency(row.amount)})</option>)}
          </select></label>
          <label>{t('finance.workbench.amount')}<input required type="number" min="0.01" step="0.01" value={retentionRelease.amount} onChange={(event) => setRetentionRelease({ ...retentionRelease, amount: event.target.value })} /></label>
          <button className="btn btn-primary" disabled={busy === 'retention:create'}>{t('finance.workbench.submit')}</button>
        </form>}
        <div className="table-container"><h3>{t('finance.workbench.retentionReleases')}</h3>
          {can('POST /finance-ledger/retention/releases/:id/void') && <label>{t('finance.workbench.voidReason')}<input minLength="3" value={voidReason} onChange={(event) => setVoidReason(event.target.value)} /></label>}
          <table className="table"><thead><tr><th>{t('finance.workbench.number')}</th><th>{t('finance.workbench.party')}</th><th>{t('finance.workbench.amount')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr></thead><tbody>
            {data.releases.map((row) => <tr key={row.id}><td>REL-{row.id}</td><td>{t(`finance.workbench.${row.party_type}`)}</td><td>{formatCurrency(row.amount)}</td><td>{row.voided_at ? t('finance.workbench.voided') : row.direction === 'release_requested' ? t('finance.workbench.awaitingApproval') : t('finance.workbench.posted')}</td><td>
              {!row.voided_at && row.direction === 'release_requested' && can('POST /finance-ledger/retention/releases/:id/approve') && <button className="btn btn-sm btn-primary" disabled={busy === `release:${row.id}`} onClick={() => run(`release:${row.id}`, `/finance-ledger/retention/releases/${row.id}/approve`, 'POST', {}, 'released')}>{t('finance.workbench.approve')}</button>}
              {!row.voided_at && can('POST /finance-ledger/retention/releases/:id/void') && <button className="btn btn-sm btn-danger" disabled={voidReason.trim().length < 3} onClick={() => run(`release:${row.id}`, `/finance-ledger/retention/releases/${row.id}/void`, 'POST', { reason: voidReason }, 'voided')}>{t('finance.workbench.void')}</button>}
            </td></tr>)}
          </tbody></table>{empty('releases')}
        </div>
      </div>}

      {tab === 'commitments' && <div className="finance-record-grid">
        {can('POST /commercial/commitments/:id/adjust') && <form className="card form-grid" onSubmit={adjustCommitment}><h3>{t('finance.workbench.adjustCommitment')}</h3>
          <p>{t('finance.workbench.adjustHelp')}</p>
          <label>{t('finance.workbench.commitment')}<select required value={adjustment.commitment_id}
            onChange={(event) => setAdjustment({ ...adjustment, commitment_id: event.target.value })}>
            <option value="">{t('finance.workbench.selectCommitment')}</option>
            {data.commitments.filter((row) => row.status !== 'cancelled').map((row) => (
              <option key={row.id} value={row.id}>{row.commitment_number} · {translateEnum(t, 'entityType', row.source_type)} · {formatCurrency((row.original_amount || 0) - (row.cancelled_amount || 0))}</option>
            ))}
          </select></label>
          <label>{t('finance.workbench.cancelledAmount')}<input required type="number" min="0" step="0.01" value={adjustment.cancelled_amount}
            onChange={(event) => setAdjustment({ ...adjustment, cancelled_amount: event.target.value })} /></label>
          <label>{t('finance.workbench.reason')}<input required minLength="3" value={adjustment.reason}
            onChange={(event) => setAdjustment({ ...adjustment, reason: event.target.value })} /></label>
          <button className="btn btn-primary" disabled={busy === 'commitment:adjust'}>{t('finance.workbench.saveAdjustment')}</button>
        </form>}
        <div className="table-container"><h3>{t('finance.workbench.commitments')}</h3><table className="table"><thead><tr>
          <th>{t('finance.workbench.number')}</th><th>{t('finance.workbench.source')}</th><th>{t('finance.workbench.original')}</th>
          <th>{t('finance.workbench.cancelledAmount')}</th><th>{t('finance.workbench.net')}</th><th>{t('common.status')}</th>
        </tr></thead><tbody>{data.commitments.map((row) => <tr key={row.id}>
          <td>{row.commitment_number}</td><td>{translateEnum(t, 'entityType', row.source_type)}</td>
          <td>{formatCurrency(row.original_amount || 0)}</td><td>{formatCurrency(row.cancelled_amount || 0)}</td>
          <td>{formatCurrency((row.original_amount || 0) - (row.cancelled_amount || 0))}</td><td>{translateStatus(t, row.status)}</td>
        </tr>)}</tbody></table>{empty('commitments')}</div>
      </div>}

      <button className="btn" type="button" onClick={load} disabled={loading}>{t('finance.workbench.refresh')}</button>
      <ReasonDialog open={Boolean(pending?.body)} title={pending ? t(`finance.workbench.${pending.label}`) : ''} message={pending?.reference || ''} confirmLabel={pending ? t(`finance.workbench.${pending.label}`) : ''} reasonRequired
        busy={Boolean(busy)} error={errors.action} onCancel={() => setPending(null)} onConfirm={confirmPending} />
      <ConfirmDialog open={Boolean(pending && !pending.body)} title={pending ? t(`finance.workbench.${pending.label}`) : ''} message={t('finance.workbench.withdrawConfirm', { reference: pending?.reference || '' })}
        confirmLabel={pending ? t(`finance.workbench.${pending.label}`) : ''} destructive onCancel={() => setPending(null)} onConfirm={() => { confirmPending(); setPending(null); }} />
      {reasonDialog}
    </section>
  );
}

function VersionTable({ title, rows, valueKey, t, actions, empty }) {
  return <div className="table-container"><h3>{title}</h3><table className="table"><thead><tr><th>{t('finance.workbench.version')}</th><th>{t('common.status')}</th><th>{t('finance.workbench.amount')}</th><th>{t('common.actions')}</th></tr></thead><tbody>
    {rows.map((row) => <tr key={row.id}><td>{row.name} · {row.version_no}</td><td>{translateStatus(t, row.status)}</td><td>{formatCurrency(row[valueKey] || 0)}</td><td>{actions(row)}</td></tr>)}
  </tbody></table>{empty}</div>;
}
