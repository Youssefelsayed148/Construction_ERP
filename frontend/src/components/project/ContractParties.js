import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { apiUrl } from '../../services/apiClient';
import { projectCan } from '../../utils/projectActions';
import { errorMessage } from '../../utils/errorMessage';
import { formatNumber, localizedName } from '../../utils/formatters';
import { translateEnum } from '../../i18n/enums';
import FormActions from '../common/FormActions';
import FormField from '../common/FormField';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import { projectApi } from './projectApi';
import useLookups from './useLookups';

const ROLES = ['employer', 'contractor', 'engineer', 'subcontractor', 'guarantor', 'insurer', 'supplier', 'other'];
const nameOf = (row) => localizedName(row, undefined, ['organization_name', 'name']);

export default function ContractParties({ projectId, contract }) {
  const { t } = useLocale();
  const can = projectCan(projectId);
  const mayAdd = can(contract.kind === 'sub' ? 'POST /commercial/subcontracts/:contractId/parties' : 'POST /commercial/contracts/:contractId/parties');
  const mayEdit = can('PUT /commercial/parties/:id');
  const [rows, setRows] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(null); // null, 'new' or the party being edited
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const { data } = await projectApi(apiUrl(contract.kind === 'sub' ? `/commercial/subcontracts/${contract.id}/parties` : `/commercial/contracts/${contract.id}/parties`));
      setRows(data || []);
    } catch (error) { setLoadError(error); }
  }, [contract.id, contract.kind]);
  useEffect(() => { load(); }, [load]);

  const text = (key) => t(`commercial.contracts.parties.${key}`);
  const label = (key) => text(`fields.${key}`);
  const open = (value) => { setNotice(''); setForm(value); };
  return (
    <section aria-labelledby="parties-title" className="card">
      <h3 id="parties-title">{text('title')}</h3>
      {mayAdd && !form && <div className="project-page-actions">
        <button type="button" className="btn btn-primary" onClick={() => open('new')}><Plus size={16} aria-hidden="true" /> {text('add')}</button>
      </div>}
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {form && <PartyForm key={form === 'new' ? 'new' : form.id} projectId={projectId} contract={contract} party={form === 'new' ? null : form} onCancel={() => setForm(null)}
        onSaved={async () => { setNotice(text(form === 'new' ? 'created' : 'updated')); setForm(null); await load(); }} />}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={load} />}
      {!rows && !loadError && <LoadingState />}
      {rows && !rows.length && !loadError && <EmptyState message={text('empty')} />}
      {rows?.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
        <thead><tr role="row">
          {['name', 'role', 'contact', 'share', 'signatory'].map((key) => <th key={key} role="columnheader">{label(key)}</th>)}
          <th role="columnheader">{t('common.actions')}</th>
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} role="row" data-item-id={row.id}>
          <td role="cell" className="cell-title"><bdi>{nameOf(row)}</bdi></td>
          <td role="cell" data-label={label('role')}>{translateEnum(t, 'partyRole', row.party_role)}</td>
          <td role="cell" data-label={label('contact')}>{row.contact_name || row.contact_email ? <><bdi>{row.contact_name}</bdi>{row.contact_email && <div><bdi>{row.contact_email}</bdi></div>}</> : '\u2014'}</td>
          <td role="cell" data-label={label('share')}>{row.share_pct == null ? '\u2014' : `${formatNumber(row.share_pct, { decimals: Number(row.share_pct) % 1 ? 2 : 0 })}%`}</td>
          <td role="cell" data-label={label('signatory')}>{t(`enums.boolean.${row.is_signatory ? 'yes' : 'no'}`)}</td>
          <td role="cell" className="cell-actions"><div className="project-page-actions">
            {mayEdit && <button type="button" className="btn btn-sm" onClick={() => open(row)}><Pencil size={14} aria-hidden="true" /> {t('common.edit')}</button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  );
}

function PartyForm({ projectId, contract, party, onCancel, onSaved }) {
  const { t } = useLocale();
  // Without the list the party is entered by name. The organization of a saved party is not changed.
  const { lists, failed, load } = useLookups(projectId, party ? {} : { organizations: ['GET /organizations', () => projectApi(apiUrl('/organizations?limit=1000'))] });
  useEffect(() => { load(); }, [load]);
  const { values, errors, submitError, saving, change, submit } = useManagedForm({
    initialValues: {
      organization_id: '', party_role: party?.party_role || '', name_en: party?.name_en || '', name_ar: party?.name_ar || '', contact_name: party?.contact_name || '',
      contact_email: party?.contact_email || '', share_pct: party?.share_pct ?? '', is_signatory: Boolean(party?.is_signatory), notes: party?.notes || '',
    },
    rules: {
      party_role: { required: true }, name_en: { maxLength: 255 }, name_ar: { maxLength: 255 }, contact_name: { maxLength: 255 },
      contact_email: { pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ }, share_pct: { min: 0, max: 100 },
    },
    onSubmit: async (form) => {
      const named = !party?.organization_id && !form.organization_id;
      if (named && !form.name_en.trim() && !form.name_ar.trim()) throw Object.assign(new Error('name'), { translationKey: 'errors.contract_party_name_required' });
      const text = (name) => form[name].trim() || null;
      const body = {
        party_role: form.party_role, contact_name: text('contact_name'), contact_email: text('contact_email'), notes: text('notes'),
        share_pct: form.share_pct === '' ? null : Number(form.share_pct), is_signatory: form.is_signatory,
        ...(named ? { name_en: text('name_en'), name_ar: text('name_ar') } : {}),
        ...(form.organization_id ? { organization_id: Number(form.organization_id) } : {}),
      };
      if (party) await projectApi(apiUrl(`/commercial/parties/${party.id}`), { method: 'PUT', body: JSON.stringify(body) });
      else if (contract.kind === 'sub') await projectApi(apiUrl(`/commercial/subcontracts/${contract.id}/parties`), { method: 'POST', body: JSON.stringify(body) });
      else await projectApi(apiUrl(`/commercial/contracts/${contract.id}/parties`), { method: 'POST', body: JSON.stringify(body) });
      await onSaved();
    },
  });
  const label = (key) => t(`commercial.contracts.parties.fields.${key}`);
  const field = (name, props = {}) => ({ id: `party-${name}`, label: label(name), value: values[name], error: errors[name], onChange: (event) => change(name, event.target.value), ...props });
  return (
    <form onSubmit={submit} noValidate>
      <h4>{party ? `${t('commercial.contracts.parties.edit')} · ${nameOf(party)}` : t('commercial.contracts.parties.add')}</h4>
      {failed && <ErrorState onRetry={load} />}
      <div className="form-grid">
        <FormField as="select" required {...field('party_role', { label: label('role') })}>
          <option value="">{t('common.select')}</option>
          {ROLES.map((role) => <option key={role} value={role}>{translateEnum(t, 'partyRole', role)}</option>)}
        </FormField>
        {lists.organizations && <FormField as="select" {...field('organization_id', { label: label('organization') })}>
          <option value="">{label('notListed')}</option>
          {lists.organizations.map((row) => <option key={row.id} value={row.id}>{localizedName(row)}</option>)}
        </FormField>}
        {!party?.organization_id && !values.organization_id && <>
          <FormField {...field('name_en', { dir: 'ltr' })} />
          <FormField {...field('name_ar', { dir: 'rtl' })} />
        </>}
        <FormField {...field('contact_name')} />
        <FormField {...field('contact_email', { type: 'email', dir: 'ltr' })} />
        <FormField {...field('share_pct', { type: 'number', min: '0', max: '100', step: '0.01' })} />
        <FormField as="textarea" rows={2} {...field('notes', { label: t('common.notes') })} />
        <label><input type="checkbox" checked={values.is_signatory} onChange={(event) => change('is_signatory', event.target.checked)} /> {label('signatory')}</label>
      </div>
      <FormActions saving={saving} error={submitError} onCancel={onCancel} />
    </form>
  );
}
