import React, { useMemo, useState } from 'react';
import FormActions from '../../components/common/FormActions';
import FormField from '../../components/common/FormField';
import { EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { apiBody, apiUrl } from '../../services/apiClient';
import { errorMessage } from '../../utils/errorMessage';
import { PROFILE_WRITERS, mayAct, useSideList } from './shared';
import '../../styles/stock.css';

const NAME = { maxLength: 255, pattern: '.*\\S.*', required: true };
const FIELDS = [
  ['legal_name_en', 'nameEn', { ...NAME, dir: 'ltr' }], ['legal_name_ar', 'nameAr', { ...NAME, dir: 'rtl', lang: 'ar' }],
  ['cr_no', 'crNo', { maxLength: 100, dir: 'ltr' }], ['tax_id', 'taxId', { maxLength: 100, dir: 'ltr' }],
  ['phone', 'phone', { maxLength: 50, dir: 'ltr', type: 'tel' }], ['email', 'email', { maxLength: 255, dir: 'ltr', type: 'email' }],
  ['address_en', 'addressEn', { as: 'textarea', rows: 3, dir: 'ltr' }], ['address_ar', 'addressAr', { as: 'textarea', rows: 3, dir: 'rtl', lang: 'ar' }],
  ['currency', 'currency', { maxLength: 3, pattern: '[A-Z]{3}', required: true, dir: 'ltr' }],
];

export default function CompanyProfile({ user }) {
  const { t } = useLocale();
  const P = (key) => t(`admin.company.profile.${key}`);
  const mayEdit = mayAct(user, 'organizations', 'create', PROFILE_WRITERS);
  const { rows, error, loading, reload } = useSideList('/organizations/company');
  const [notice, setNotice] = useState('');
  const company = rows[0];

  if (error) return <ErrorState message={errorMessage(error, t)} onRetry={reload} />;
  if (loading && !company) return <LoadingState />;
  return (
    <div className="stock-page">
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {!company && <EmptyState message={P('empty')} />}
      {mayEdit ? <ProfileForm key={company?.updated_at || 'new'} company={company} onChange={() => setNotice('')} onSaved={() => { setNotice(P('saved')); reload(); }} /> : company && (
        <dl className="card stock-facts">
          {FIELDS.map(([name, label, { dir }]) => <div key={name}><dt>{P(label)}</dt><dd dir={dir} style={{ textAlign: 'start' }}>{company[name] || '—'}</dd></div>)}
        </dl>
      )}
    </div>
  );
}

function ProfileForm({ company, onChange, onSaved }) {
  const { t } = useLocale();
  const P = (key) => t(`admin.company.profile.${key}`);
  const initialValues = useMemo(() => Object.fromEntries(FIELDS.map(([name]) => [name, company?.[name] ?? (name === 'currency' ? 'EGP' : '')])), [company]);
  const form = useManagedForm({ initialValues, onSubmit: async (values) => {
    const body = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim()]));
    await apiBody(apiUrl('/organizations/company'), { method: 'POST', body: JSON.stringify(body) });
    onSaved();
  } });
  const change = (name) => (event) => { onChange(); form.change(name, name === 'currency' ? event.target.value.toUpperCase() : event.target.value); };

  return (
    <form className="card stock-form" onSubmit={form.submit}>
      <div className="stock-fields">
        {FIELDS.map(([name, label, props]) => <FormField key={name} id={`company-${name}`} label={P(label)} {...props} hint={name === 'currency' ? P('currencyHint') : undefined}
          value={form.values[name]} disabled={form.saving} onChange={change(name)} />)}
      </div>
      <FormActions saving={form.saving} error={form.submitError} />
    </form>
  );
}
