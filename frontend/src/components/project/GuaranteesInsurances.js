import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, RefreshCw } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import useUrlTab from '../../hooks/useUrlTab';
import { apiUrl } from '../../services/apiClient';
import { projectCan } from '../../utils/projectActions';
import { errorMessage } from '../../utils/errorMessage';
import { formatCurrency, formatDate, formatNumber, localizedName } from '../../utils/formatters';
import { translateEnum, translateStatus } from '../../i18n/enums';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import FormActions from '../common/FormActions';
import FormField from '../common/FormField';
import ReasonDialog from '../common/ReasonDialog';
import { projectApi } from './projectApi';
import useLookups from './useLookups';

const NOTICE_DAYS = 30;

// What differs between the two lists: the names of their columns, their types and how a live record ends.
const KINDS = {
  guarantees: {
    route: '/commercial/guarantees', number: 'guarantee_number', type: 'guarantee_type', enumGroup: 'guaranteeType',
    reference: 'reference', amount: 'amount', starts: 'issued_on', expires: 'expires_on', issuer: 'issuer_organization_id',
    types: ['advance_payment', 'performance', 'retention', 'bid', 'maintenance'],
  },
  insurances: {
    route: '/commercial/insurances', number: 'insurance_number', type: 'insurance_type', enumGroup: 'insuranceType',
    reference: 'policy_number', referenceRequired: true, amount: 'coverage_amount', premium: 'premium_amount',
    starts: 'start_date', expires: 'expiry_date', issuer: 'insurer_organization_id',
    types: ['contractors_all_risk', 'third_party_liability', 'workmen_compensation', 'professional_indemnity', 'plant_equipment', 'other'],
  },
};

const isLive = (row) => row.status === 'active';
// A record stays 'active' in the database after its date; only the date says that it has expired.
const expiryOf = (row) => {
  if (!isLive(row) || row.days_to_expiry == null) return null;
  const days = Number(row.days_to_expiry);
  return days < 0 ? 'expired' : days <= NOTICE_DAYS ? 'soon' : null;
};

function Expiry({ row }) {
  const { t } = useLocale();
  const state = expiryOf(row);
  if (!state) return null;
  const days = Number(row.days_to_expiry);
  const text = state === 'expired' ? t('commercial.guarantees.expired')
    : days === 0 ? t('commercial.guarantees.expiresToday') : t('commercial.guarantees.daysLeft', { days: formatNumber(days) });
  return <> <span className={`badge ${state === 'expired' ? 'badge-danger' : 'badge-warning'}`}>{text}</span></>;
}

export default function GuaranteesInsurances({ projectId }) {
  const { t } = useLocale();
  const [kind, setKind] = useUrlTab(Object.keys(KINDS), 'guarantees', 'section');
  return (
    <section aria-label={t('projects.nav.sections.operations.guarantees')}>
      <div className="operations-tabs" role="tablist" aria-label={t('projects.nav.sections.operations.guarantees')}>
        {Object.keys(KINDS).map((key) => <button key={key} type="button" role="tab" aria-selected={kind === key}
          className={`btn ${kind === key ? 'btn-primary' : ''}`} onClick={() => setKind(key)}>{t(`commercial.guarantees.${key}.title`)}</button>)}
      </div>
      <RecordList key={`${projectId}-${kind}`} projectId={projectId} kind={kind} />
    </section>
  );
}

function RecordList({ projectId, kind }) {
  const { t } = useLocale();
  const spec = KINDS[kind];
  const can = projectCan(projectId);
  const mayCreate = can(kind === 'guarantees' ? 'POST /commercial/guarantees' : 'POST /commercial/insurances');
  const mayEdit = can(kind === 'guarantees' ? 'PUT /commercial/guarantees/:id' : 'PUT /commercial/insurances/:id');
  const mayClose = can('POST /commercial/guarantees/:id/close');
  const mayCancel = can('POST /commercial/insurances/:id/cancel');
  const [rows, setRows] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(null); // null, 'new' or the record being edited
  const [ending, setEnding] = useState(null); // { row, action }
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const { data } = await projectApi(apiUrl(`${spec.route}?project_id=${projectId}`));
      // The API sorts by expiry date; the records that still matter come before the closed ones.
      setRows([...(data || [])].sort((a, b) => Number(isLive(b)) - Number(isLive(a))));
    } catch (error) { setLoadError(error); }
  }, [projectId, spec]);
  useEffect(() => { load(); }, [load]);

  const saved = async (key) => { setForm(null); setNotice(t(`commercial.guarantees.${key}`)); await load(); };
  const openForm = (value) => { setNotice(''); setForm(value); };
  const ask = (row, action) => { setNotice(''); setActionError(null); setEnding({ row, action }); };

  const end = async (reason) => {
    setBusy(true); setActionError(null);
    try {
      if (kind === 'guarantees') {
        await projectApi(apiUrl(`/commercial/guarantees/${ending.row.id}/close`), { method: 'POST', body: JSON.stringify({ status: ending.action, reason }) });
      } else {
        await projectApi(apiUrl(`/commercial/insurances/${ending.row.id}/cancel`), { method: 'POST', body: JSON.stringify({ reason }) });
      }
      setEnding(null);
      await saved('closed');
    } catch (error) { setActionError(error); } finally { setBusy(false); }
  };

  const count = (state) => (rows || []).filter((row) => expiryOf(row) === state).length;
  const actions = (row) => isLive(row) && <>
    {mayEdit && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => openForm(row)}><Pencil size={14} aria-hidden="true" /> {t('common.edit')}</button>}
    {kind === 'guarantees' && mayClose && <>
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => ask(row, 'released')}>{t('commercial.guarantees.actions.released')}</button>
      <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => ask(row, 'called')}>{t('commercial.guarantees.actions.called')}</button>
    </>}
    {kind === 'insurances' && mayCancel && <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => ask(row, 'cancelled')}>{t('commercial.guarantees.actions.cancelled')}</button>}
  </>;

  return (
    <>
      <div className="project-page-actions">
        <button type="button" className="btn" onClick={load}><RefreshCw size={16} aria-hidden="true" /> {t('projects.operations.refresh')}</button>
        {mayCreate && <button type="button" className="btn btn-primary" onClick={() => openForm('new')}><Plus size={16} aria-hidden="true" /> {t(`commercial.guarantees.${kind}.add`)}</button>}
      </div>
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {count('expired') > 0 && <p className="alert alert-danger" role="note">{t('commercial.guarantees.expiredCount', { total: formatNumber(count('expired')) })}</p>}
      {count('soon') > 0 && <p className="alert alert-warning" role="note">{t('commercial.guarantees.soonCount', { total: formatNumber(count('soon')) })}</p>}
      {form && <RecordForm key={form === 'new' ? 'new' : form.id} projectId={projectId} kind={kind} record={form === 'new' ? null : form}
        onCancel={() => setForm(null)} onSaved={() => saved(form === 'new' ? 'created' : 'updated')} />}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={load} />}
      {!rows && !loadError && <LoadingState />}
      {rows && !rows.length && !loadError && <EmptyState message={t(`commercial.guarantees.${kind}.empty`)} />}
      {rows?.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
        <thead role="rowgroup"><tr role="row">
          {['number', 'type', `${kind}.reference`, `${kind}.amount`, 'expires', 'status'].map((key) => <th key={key} role="columnheader">{t(`commercial.guarantees.fields.${key}`)}</th>)}
          <th role="columnheader">{t('common.actions')}</th>
        </tr></thead>
        <tbody role="rowgroup">{rows.map((row) => <tr key={row.id} role="row" data-item-id={row.id}>
          <td role="cell" className="cell-title"><bdi>{row[spec.number]}</bdi></td>
          <td role="cell" data-label={t('commercial.guarantees.fields.type')}>{translateEnum(t, spec.enumGroup, row[spec.type])}</td>
          <td role="cell" data-label={t(`commercial.guarantees.fields.${kind}.reference`)}><bdi>{row[spec.reference] || '\u2014'}</bdi></td>
          <td role="cell" data-label={t(`commercial.guarantees.fields.${kind}.amount`)}>{formatCurrency(row[spec.amount], row.currency || 'EGP')}</td>
          <td role="cell" data-label={t('commercial.guarantees.fields.expires')}>{formatDate(row[spec.expires])}<Expiry row={row} /></td>
          <td role="cell" data-label={t('commercial.guarantees.fields.status')}>{translateStatus(t, row.status)}{row.release_reason && <small> · <bdi>{row.release_reason}</bdi></small>}</td>
          <td role="cell" className="cell-actions"><div className="project-page-actions">{actions(row)}</div></td>
        </tr>)}</tbody>
      </table></div>}
      <ReasonDialog open={Boolean(ending)} reasonRequired busy={busy} error={errorMessage(actionError, t)} destructive={ending?.action !== 'released'}
        title={ending ? t(`commercial.guarantees.confirm.${ending.action}`) : ''} message={ending?.row[spec.number]}
        confirmLabel={ending ? t(`commercial.guarantees.actions.${ending.action}`) : ''} onConfirm={end} onCancel={() => setEnding(null)} />
    </>
  );
}

function RecordForm({ projectId, kind, record, onCancel, onSaved }) {
  const { t } = useLocale();
  const spec = KINDS[kind];
  const { lists, failed, load } = useLookups(projectId, {
    contracts: ['GET /commercial/contracts/:projectId', () => projectApi(apiUrl(`/commercial/contracts/${projectId}?limit=500`))],
    subcontracts: ['GET /subcontractors/contracts/:projectId', () => projectApi(apiUrl(`/subcontractors/contracts/${projectId}?limit=500`))],
    organizations: ['GET /organizations', () => projectApi(apiUrl('/organizations?limit=1000'))],
  });
  useEffect(() => { load(); }, [load]);
  const [dateError, setDateError] = useState('');

  const { values, errors, submitError, saving, change, submit } = useManagedForm({
    initialValues: {
      type: spec.types[0], contract: '', reference: record?.[spec.reference] || '', amount: record?.[spec.amount] ?? '',
      premium: (spec.premium && record?.[spec.premium]) ?? '', currency: record?.currency || 'EGP',
      starts: record?.[spec.starts] || '', expires: record?.[spec.expires] || '', issuer: record?.[spec.issuer] ?? '', notes: record?.notes || '',
    },
    rules: {
      reference: { required: Boolean(spec.referenceRequired), maxLength: 255 }, amount: { required: true, min: 0.01 }, premium: { min: 0 },
      currency: { required: true, pattern: /^[A-Za-z]{3}$/ }, expires: { required: true },
    },
    onSubmit: async (form) => {
      setDateError('');
      if (form.starts && form.starts.slice(0, 10) > form.expires.slice(0, 10)) { setDateError(t('commercial.guarantees.datesInverted')); return; }
      const [contractKind, contractId] = form.contract.split(':');
      const body = {
        [spec.reference]: form.reference.trim() || null, [spec.amount]: Number(form.amount), currency: form.currency.trim().toUpperCase(),
        [spec.starts]: form.starts ? form.starts.slice(0, 10) : null, [spec.expires]: form.expires.slice(0, 10), notes: form.notes.trim() || null,
        ...(spec.premium ? { [spec.premium]: form.premium === '' ? null : Number(form.premium) } : {}),
        // Without the list the field is not shown, so a stored issuer is left as it is.
        ...(lists.organizations ? { [spec.issuer]: form.issuer ? Number(form.issuer) : null } : {}),
        ...(record ? {} : { project_id: Number(projectId), [spec.type]: form.type, ...(contractId ? { [`${contractKind}_contract_id`]: Number(contractId) } : {}) }),
      };
      await projectApi(apiUrl(`${spec.route}${record ? `/${record.id}` : ''}`), { method: record ? 'PUT' : 'POST', body: JSON.stringify(body) });
      await onSaved();
    },
  });

  const field = (name, props = {}) => ({
    id: `${kind}-${name}`, value: values[name], error: errors[name], onChange: (event) => change(name, event.target.value), ...props,
  });
  const label = (name) => t(`commercial.guarantees.fields.${name}`);
  const contracts = [
    ...(lists.contracts || []).map((row) => ({ value: `client:${row.id}`, text: [row.contract_number, row.title].filter(Boolean).join(' · ') })),
    ...(lists.subcontracts || []).map((row) => ({ value: `sub:${row.id}`, text: [row.contract_number, localizedName(row, undefined, 'sub_name')].filter(Boolean).join(' · ') })),
  ];

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h3>{record ? `${t('common.edit')} · ${record[spec.number]}` : t(`commercial.guarantees.${kind}.add`)}</h3>
      {failed && <ErrorState onRetry={load} />}
      <div className="form-grid">
        {!record && <FormField as="select" label={label('type')} required {...field('type')}>
          {spec.types.map((type) => <option key={type} value={type}>{translateEnum(t, spec.enumGroup, type)}</option>)}
        </FormField>}
        {!record && (lists.contracts || lists.subcontracts) && <FormField as="select" label={label('contract')} {...field('contract')}>
          <option value="">{t('commercial.guarantees.wholeProject')}</option>
          {contracts.map((item) => <option key={item.value} value={item.value}>{item.text}</option>)}
        </FormField>}
        <FormField label={label(`${kind}.reference`)} required={Boolean(spec.referenceRequired)} maxLength={255} {...field('reference')} />
        <FormField type="number" min="0.01" step="0.01" label={label(`${kind}.amount`)} required {...field('amount')} />
        {spec.premium && <FormField type="number" min="0" step="0.01" label={label('premium')} {...field('premium')} />}
        <FormField label={t('common.currency')} required maxLength={3} {...field('currency')} />
        <FormField type="date" label={label(`${kind}.starts`)} {...field('starts')} />
        <FormField type="date" label={label('expires')} required {...field('expires')} />
        {lists.organizations && <FormField as="select" label={label(`${kind}.issuer`)} {...field('issuer')}>
          <option value="">{'\u2014'}</option>
          {lists.organizations.map((row) => <option key={row.id} value={row.id}>{localizedName(row)}</option>)}
        </FormField>}
        <FormField as="textarea" rows={2} label={t('common.notes')} {...field('notes')} />
      </div>
      {dateError && <div className="alert alert-danger" role="alert">{dateError}</div>}
      <FormActions saving={saving} error={submitError} onCancel={onCancel} />
    </form>
  );
}
