import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { apiUrl } from '../../services/apiClient';
import { projectCan } from '../../utils/projectActions';
import { errorMessage } from '../../utils/errorMessage';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { translateStatus } from '../../i18n/enums';
import ConfirmDialog from '../common/ConfirmDialog';
import FormActions from '../common/FormActions';
import FormField from '../common/FormField';
import ReasonDialog from '../common/ReasonDialog';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import { projectApi } from './projectApi';

const NEXT = { draft: 'certified', certified: 'paid' };
const GRANT = { certified: 'PUT /subcontractors/certificates/:id', paid: 'PUT /subcontractors/certificates/:id status=paid' };
const refuse = (code) => { throw Object.assign(new Error(code), { translationKey: `errors.${code}` }); };
const cents = (value) => Math.round(Number(value || 0) * 100);

export default function SubcontractCertificates({ projectId, contract }) {
  const { t } = useLocale();
  const can = projectCan(projectId);
  const [list, setList] = useState(null); // { rows, paid }
  const [loadError, setLoadError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [cancelError, setCancelError] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const body = await projectApi(apiUrl(`/subcontractors/certificates/${contract.id}?limit=500`));
      setList({ rows: body.data || [], paid: body.paid_to_date });
    } catch (error) { setLoadError(error); }
  }, [contract.id]);
  useEffect(() => { load(); }, [load]);

  const move = async () => {
    const { row, status } = pending;
    setPending(null); setBusy(true); setActionError(null); setNotice('');
    try {
      await projectApi(apiUrl(`/subcontractors/certificates/${row.id}`), { method: 'PUT', body: JSON.stringify({ status }) });
      setNotice(t(`commercial.contracts.certificates.${status}`));
    } catch (error) { setActionError(error); }
    await load();
    setBusy(false);
  };

  const cancel = async (reason) => {
    setBusy(true); setActionError(null); setNotice(''); setCancelError('');
    try {
      await projectApi(apiUrl(`/subcontractors/certificates/${cancelling.id}/cancel`), { method: 'PUT', body: JSON.stringify({ reason }) });
      setCancelling(null); setNotice(t('commercial.contracts.certificates.cancelled'));
      await load();
    } catch (error) { setCancelError(errorMessage(error, t)); }
    setBusy(false);
  };

  const text = (key, params) => t(`commercial.contracts.certificates.${key}`, params);
  const label = (key) => text(`fields.${key}`);
  const deductions = (row) => (cents(row.retention_deduction) + cents(row.penalties) + cents(row.materials_deducted)) / 100;
  return (
    <section aria-labelledby="certificates-title" className="card" style={{ marginBlockEnd: 16 }}>
      <h3 id="certificates-title">{text('title')}</h3>
      <p>{text('help')} {text('otherRoute')}</p>
      {can('POST /subcontractors/certificates') && !adding && <div className="project-page-actions">
        <button type="button" className="btn btn-primary" disabled={!list || busy} onClick={() => { setNotice(''); setAdding(true); }}><Plus size={16} aria-hidden="true" /> {text('add')}</button>
      </div>}
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {actionError && <p className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</p>}
      {adding && <CertificateForm contract={contract} paid={list.paid} onCancel={() => setAdding(false)}
        onSaved={async () => { setAdding(false); setNotice(text('created')); await load(); }} />}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={load} />}
      {!list && !loadError && <LoadingState />}
      {list && !list.rows.length && !loadError && <EmptyState message={text('empty')} />}
      {list?.rows.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
        <thead><tr role="row">
          {['number', 'period', 'work_value', 'deductions', 'previous_paid', 'net', 'status'].map((key) => <th key={key} role="columnheader">{label(key)}</th>)}
          <th role="columnheader">{t('common.actions')}</th>
        </tr></thead>
        <tbody>{list.rows.map((row) => {
          const status = NEXT[row.status];
          return <tr key={row.id} role="row" data-item-id={row.id}>
            <td role="cell" className="cell-title"><bdi>{row.certificate_number}</bdi></td>
            <td role="cell" data-label={label('period')}>{formatDate(row.period_from)} – {formatDate(row.period_to)}</td>
            <td role="cell" data-label={label('work_value')}>{formatCurrency(row.work_value)}</td>
            <td role="cell" data-label={label('deductions')}>{formatCurrency(deductions(row))}</td>
            <td role="cell" data-label={label('previous_paid')}>{formatCurrency(row.previous_paid)}</td>
            <td role="cell" data-label={label('net')}><strong>{formatCurrency(row.net_payable)}</strong></td>
            <td role="cell" data-label={label('status')}>{translateStatus(t, row.status)}{row.certifier_name && <small><br />{label('certifiedBy')}: <bdi>{row.certifier_name}</bdi></small>}{row.cancel_reason && <small><br />{text('cancelReason', { reason: row.cancel_reason })}</small>}</td>
            <td role="cell" className="cell-actions"><div className="project-page-actions">
              {status && can(GRANT[status]) && <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => setPending({ row, status })}>{text(`actions.${status}`)}</button>}
              {status && can('PUT /subcontractors/certificates/:id/cancel') && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => { setCancelError(''); setCancelling(row); }}>{text('actions.cancel')}</button>}
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>}
      <ConfirmDialog open={Boolean(pending)} title={pending ? text(`confirm.${pending.status}`) : ''} confirmLabel={pending ? text(`actions.${pending.status}`) : ''}
        message={pending && <><bdi>{pending.row.certificate_number}</bdi> · {formatCurrency(pending.row.net_payable)}</>} onConfirm={move} onCancel={() => setPending(null)} />
      <ReasonDialog open={Boolean(cancelling)} title={cancelling ? text('confirm.cancel', { number: cancelling.certificate_number }) : ''} message={text('cancelMessage')} confirmLabel={text('actions.cancel')} cancelLabel={t('common.close')}
        reasonRequired busy={busy} error={cancelError} onConfirm={cancel} onCancel={() => setCancelling(null)} />
    </section>
  );
}

function CertificateForm({ contract, paid, onCancel, onSaved }) {
  const { t } = useLocale();
  const percent = Number(contract.retention_percent || 0);
  const [ownRetention, setOwnRetention] = useState(false);
  const { values, errors, submitError, saving, change, submit } = useManagedForm({
    initialValues: { period_from: '', period_to: '', work_value: '', retention_deduction: '', previous_paid: String(Number(paid || 0)), penalties: '', materials_deducted: '', notes: '' },
    rules: {
      period_from: { required: true }, period_to: { required: true }, work_value: { required: true, min: 0.01 }, retention_deduction: { min: 0 },
      previous_paid: { required: true, min: Number(paid || 0) }, penalties: { min: 0 }, materials_deducted: { min: 0 },
    },
    onSubmit: async (form) => {
      if (form.period_to < form.period_from) refuse('sub_certificate_period_invalid');
      if (net <= 0) refuse('certificate_net_non_positive');
      const amounts = Object.fromEntries(['work_value', 'retention_deduction', 'previous_paid', 'penalties', 'materials_deducted'].map((key) => [key, Number(form[key] || 0)]));
      await projectApi(apiUrl('/subcontractors/certificates'), { method: 'POST', body: JSON.stringify({
        sub_contract_id: contract.id, period_from: form.period_from, period_to: form.period_to, ...amounts, notes: form.notes.trim(),
      }) });
      await onSaved();
    },
  });
  const net = (cents(values.work_value) - cents(values.retention_deduction) - cents(values.previous_paid) - cents(values.penalties) - cents(values.materials_deducted)) / 100;
  const text = (key, params) => t(`commercial.contracts.certificates.${key}`, params);
  const set = (name, value) => {
    change(name, value);
    if (name === 'retention_deduction') setOwnRetention(true);
    // The contract's percentage is proposed until someone types another amount.
    if (name === 'work_value' && !ownRetention) change('retention_deduction', value === '' ? '' : (Math.round(Number(value) * percent) / 100).toFixed(2));
  };
  const field = (name, props = {}) => ({ id: `certificate-${name}`, label: text(`fields.${name}`), value: values[name], error: errors[name], onChange: (event) => set(name, event.target.value), ...props });
  const amount = (name, props) => field(name, { type: 'number', min: '0', step: '0.01', ...props });
  return (
    <form onSubmit={submit} noValidate>
      <div className="form-grid">
        <FormField required {...field('period_from', { type: 'date' })} />
        <FormField required {...field('period_to', { type: 'date' })} />
        <FormField required {...amount('work_value')} />
        <FormField {...amount('retention_deduction', { hint: text('retentionHint', { percent }) })} />
        <FormField required {...amount('previous_paid', { hint: text('previousHint', { amount: formatCurrency(paid) }) })} />
        <FormField {...amount('penalties')} />
        <FormField {...amount('materials_deducted')} />
        <FormField as="textarea" rows={2} {...field('notes', { label: t('common.notes') })} />
      </div>
      <p aria-live="polite">{text('fields.net')}: <strong>{formatCurrency(net)}</strong></p>
      <FormActions saving={saving} error={submitError} onCancel={onCancel} />
    </form>
  );
}
