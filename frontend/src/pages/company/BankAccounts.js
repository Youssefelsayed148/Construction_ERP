import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import FormActions from '../../components/common/FormActions';
import FormField from '../../components/common/FormField';
import { EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { apiBody, apiUrl } from '../../services/apiClient';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import { mayLoad } from '../../utils/access';
import { BANK_WRITERS, mayAct, useSideList } from './shared';
import '../../styles/stock.css';

const NEW = {};
// The API already shortens the numbers for readers; those who may read them in full choose to see one.
const masked = (value) => (value ? `•••• ${value.length > 4 ? value.slice(-4) : ''}`.trim() : '—');
const withCode = (row, locale) => [row.code, localizedName(row, locale)].filter(Boolean).join(' - ');

export default function BankAccounts({ user }) {
  const { t, locale } = useLocale();
  const B = (key, values) => t(`admin.company.banks.${key}`, values);
  const mayEdit = mayAct(user, 'organizations', 'manage_bank_accounts', BANK_WRITERS);
  const mayReveal = mayAct(user, 'organizations', 'view_full_bank_accounts', [...BANK_WRITERS, 'accountant_ap']);
  const [shown, setShown] = useState(null);
  const number = (row, value) => (mayReveal && shown === row.id ? value || '—' : masked(value));
  const readsOrganizations = mayLoad(user, 'organizations');
  const [organization, setOrganization] = useState('');
  const { rows: directory, error: organizationsError, reload: reloadOrganizations } = useSideList('/organizations?limit=1000', readsOrganizations);
  const { rows: all, error, loading, reload } = useSideList('/organizations/bank-accounts?limit=1000');
  const [editing, setEditing] = useState(null);
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');
  // Who reads only the accounts filters by the organizations named in them.
  const organizations = readsOrganizations ? directory
    : [...new Map(all.map((row) => [row.organization_id, { id: row.organization_id, name_en: row.organization_name_en, name_ar: row.organization_name_ar }])).values()];
  const rows = organization ? all.filter((row) => String(row.organization_id) === organization) : all;
  const nameOf = (row) => localizedName(row, locale, 'organization_name');
  const open = (row) => { setNotice(''); setActionError(null); setEditing(row); };

  const makePrimary = async () => {
    const row = asking;
    setAsking(null); setBusy(true); setNotice(''); setActionError(null);
    try {
      await apiBody(apiUrl(`/organizations/bank-accounts/${row.id}/make-primary`), { method: 'POST', body: JSON.stringify({ organization_id: row.organization_id }) });
      setNotice(B('primarySaved')); reload();
    } catch (failure) { setActionError(failure); }
    finally { setBusy(false); }
  };

  return (
    <div className="stock-page">
      <div className="stock-filters">
        <label><span className="form-label">{B('organization')}</span>
          <select className="form-select" value={organization} onChange={(event) => setOrganization(event.target.value)}>
            <option value="">{B('allOrganizations')}</option>
            {organizations.map((row) => <option key={row.id} value={row.id}>{withCode(row, locale)}</option>)}
          </select>
        </label>
        {mayEdit && !editing && <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-end', marginInlineStart: 'auto' }} onClick={() => open(NEW)}><Plus size={16} aria-hidden="true" /> {B('add')}</button>}
      </div>
      <p className="stock-hint">{B(mayReveal ? 'maskedUntil' : 'masked')}</p>
      {organizationsError && <ErrorState message={errorMessage(organizationsError, t)} onRetry={reloadOrganizations} />}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {editing && <BankAccountForm key={editing.id || 'new'} account={editing} organization={organization} organizations={organizations} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setNotice(B('saved')); reload(); }} />}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={reload} />}
      {loading && !all.length ? <LoadingState /> : !rows.length ? !error && <EmptyState message={B('empty')} /> : (
        <div className="table-container"><table className="table">
          <thead><tr><th>{B('organization')}</th><th>{B('bank')}</th><th>{B('iban')}</th><th>{B('accountNo')}</th><th>{B('currency')}</th>{mayReveal && <th>{t('common.actions')}</th>}</tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id}>
              <td>{nameOf(row)}</td>
              <td>{row.bank_name}{row.is_primary && <span className="badge badge-success" style={{ marginInlineStart: '8px' }}>{B('primary')}</span>}</td>
              <td><bdi dir="ltr">{number(row, row.iban)}</bdi></td>
              <td><bdi dir="ltr">{number(row, row.account_no)}</bdi></td>
              <td>{row.currency}</td>
              {mayReveal && <td><div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                <button type="button" className="btn" aria-pressed={shown === row.id} onClick={() => setShown(shown === row.id ? null : row.id)}>{B(shown === row.id ? 'hideNumber' : 'showNumber')}</button>
                {mayEdit && <button type="button" className="btn" disabled={busy} onClick={() => open(row)}>{t('common.edit')}</button>}
                {mayEdit && !row.is_primary && <button type="button" className="btn" disabled={busy} onClick={() => setAsking(row)}>{B('makePrimary')}</button>}
              </div></td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <ConfirmDialog open={Boolean(asking)} message={asking && B('confirmPrimary', { bank: asking.bank_name, organization: nameOf(asking) })} confirmLabel={B('makePrimary')} onConfirm={makePrimary} onCancel={() => setAsking(null)} />
    </div>
  );
}

function BankAccountForm({ account, organization, organizations, onSaved, onCancel }) {
  const { t, locale } = useLocale();
  const B = (key) => t(`admin.company.banks.${key}`);
  const isNew = !account.id;
  const [initialValues] = useState(() => ({
    organization_id: account.organization_id ?? organization, bank_name: account.bank_name || '', iban: account.iban || '', account_no: account.account_no || '', currency: account.currency || 'EGP', is_primary: false,
  }));
  const [missing, setMissing] = useState(false);
  const form = useManagedForm({ initialValues, onSubmit: async (values) => {
    const body = { bank_name: values.bank_name.trim(), iban: values.iban.replace(/\s/g, '').toUpperCase(), account_no: values.account_no.trim(), currency: values.currency };
    if (isNew) await apiBody(apiUrl('/organizations/bank-accounts'), { method: 'POST', body: JSON.stringify({ ...body, organization_id: Number(values.organization_id), is_primary: values.is_primary }) });
    else await apiBody(apiUrl(`/organizations/bank-accounts/${account.id}`), { method: 'PUT', body: JSON.stringify(body) });
    onSaved();
  } });
  const { values, saving } = form;
  const bind = (name) => ({ id: `bank-${name}`, value: values[name], disabled: saving, onChange: (event) => { setMissing(false); form.change(name, event.target.value); } });
  const submit = (event) => {
    event.preventDefault();
    if (!values.iban.trim() && !values.account_no.trim()) setMissing(true); else form.submit(event);
  };
  const offered = organizations.filter((row) => row.status !== 'inactive' || row.id === account.organization_id);

  return (
    <form className="card stock-form" onSubmit={submit} autoComplete="off">
      <h2>{B(isNew ? 'add' : 'edit')}</h2>
      <div className="stock-fields">
        <FormField {...bind('organization_id')} as="select" label={B('organization')} required disabled={saving || !isNew} hint={isNew ? B('organizationHint') : undefined}>
          <>
            <option value="">{t('common.select')}</option>
            {offered.map((row) => <option key={row.id} value={row.id}>{withCode(row, locale)}</option>)}
          </>
        </FormField>
        <FormField {...bind('bank_name')} label={B('bank')} maxLength={255} pattern=".*\S.*" required />
        <FormField {...bind('iban')} label={B('iban')} dir="ltr" maxLength={60} hint={B('numberHint')} error={missing ? <>{B('numberMissing')}</> : undefined} />
        <FormField {...bind('account_no')} label={B('accountNo')} dir="ltr" maxLength={60} />
        <FormField {...bind('currency')} label={B('currency')} dir="ltr" maxLength={3} pattern="[A-Z]{3}" hint={t('admin.company.profile.currencyHint')} required onChange={(event) => form.change('currency', event.target.value.toUpperCase())} />
        {isNew && <label style={{ display: 'flex', alignItems: 'center', gap: '8px', alignSelf: 'center' }}>
          <input type="checkbox" checked={values.is_primary} disabled={saving} onChange={(event) => form.change('is_primary', event.target.checked)} /> {B('primary')}
        </label>}
      </div>
      <FormActions saving={saving} error={form.submitError} onCancel={onCancel} />
    </form>
  );
}
