import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import FormActions from '../../components/common/FormActions';
import FormField from '../../components/common/FormField';
import { EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { translateStatus } from '../../i18n/enums';
import { apiBody, apiUrl } from '../../services/apiClient';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import { LookupField } from '../admin/AdminFields';
import { DEPARTMENT_WRITERS, mayAct, useSideList } from './shared';
import '../../styles/stock.css';

const NEW = {};

export default function Departments({ user }) {
  const { t, locale } = useLocale();
  const D = (key) => t(`admin.company.departments.${key}`);
  const mayCreate = mayAct(user, 'organizations', 'create', DEPARTMENT_WRITERS);
  const mayEdit = mayAct(user, 'organizations', 'edit', DEPARTMENT_WRITERS);
  const { rows, error, loading, reload } = useSideList('/organizations/departments?limit=1000');
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState('');
  const edit = (row) => { setNotice(''); setEditing(row); };

  return (
    <div className="stock-page">
      {mayCreate && !editing && <div className="stock-actions"><button type="button" className="btn btn-primary" onClick={() => edit(NEW)}><Plus size={16} aria-hidden="true" /> {D('add')}</button></div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {editing && <DepartmentForm key={editing.id || 'new'} department={editing} departments={rows} user={user} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setNotice(D('saved')); reload(); }} />}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={reload} />}
      {loading && !rows.length ? <LoadingState /> : !rows.length ? !error && <EmptyState message={D('empty')} /> : (
        <div className="table-container"><table className="table">
          <thead><tr><th>{D('code')}</th><th>{t('common.name')}</th><th>{D('parent')}</th><th>{D('head')}</th><th>{t('common.status')}</th>{mayEdit && <th>{t('common.actions')}</th>}</tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.id}>
              <td><bdi>{row.code}</bdi></td>
              <td>{localizedName(row, locale)}</td>
              <td>{localizedName(row, locale, 'parent_name') || '—'}</td>
              <td>{row.head_user_name || '—'}</td>
              <td><span className={`badge ${row.is_active ? 'badge-success' : 'badge-info'}`}>{translateStatus(t, row.is_active ? 'active' : 'inactive')}</span></td>
              {mayEdit && <td><button type="button" className="btn" onClick={() => edit(row)}>{t('common.edit')}</button></td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

function DepartmentForm({ department, departments, user, onSaved, onCancel }) {
  const { t, locale } = useLocale();
  const D = (key) => t(`admin.company.departments.${key}`);
  const isNew = !department.id;
  const [initialValues] = useState(() => ({
    code: department.code || '', name_en: department.name_en || '', name_ar: department.name_ar || '',
    parent_department_id: department.parent_department_id ?? '', head_user_id: department.head_user_id ?? '', is_active: department.is_active !== false,
  }));
  const form = useManagedForm({ initialValues, onSubmit: async ({ code, is_active: active, ...values }) => {
    const body = { name_en: values.name_en.trim(), name_ar: values.name_ar.trim(), parent_department_id: Number(values.parent_department_id) || null, head_user_id: Number(values.head_user_id) || null };
    if (isNew) await apiBody(apiUrl('/organizations/departments'), { method: 'POST', body: JSON.stringify({ code: code.trim(), ...body }) });
    else await apiBody(apiUrl(`/organizations/departments/${department.id}`), { method: 'PUT', body: JSON.stringify({ ...body, is_active: active }) });
    onSaved();
  } });
  const { values, saving } = form;
  const bind = (name) => ({ id: `department-${name}`, value: values[name], disabled: saving, onChange: (event) => form.change(name, event.target.value) });
  const parents = departments.filter((row) => row.id !== department.id && (row.is_active || row.id === department.parent_department_id));

  return (
    <form className="card stock-form" onSubmit={form.submit}>
      <h2>{D(isNew ? 'add' : 'edit')}</h2>
      <div className="stock-fields">
        <FormField {...bind('code')} label={D('code')} dir="ltr" maxLength={50} pattern=".*\S.*" required disabled={saving || !isNew} />
        <FormField {...bind('parent_department_id')} as="select" label={D('parent')}>
          <>
            <option value="">{D('none')}</option>
            {parents.map((row) => <option key={row.id} value={row.id}>{localizedName(row, locale)}</option>)}
          </>
        </FormField>
        <FormField {...bind('name_en')} label={D('nameEn')} dir="ltr" maxLength={255} pattern=".*\S.*" required />
        <FormField {...bind('name_ar')} label={D('nameAr')} dir="rtl" lang="ar" maxLength={255} pattern=".*\S.*" required />
        <LookupField id="department-head" source="user" user={user} label={D('head')} value={values.head_user_id} current={department.head_user_name} disabled={saving} onChange={(value) => form.change('head_user_id', value)} />
        {!isNew && <label style={{ display: 'flex', alignItems: 'center', gap: '8px', alignSelf: 'center' }}>
          <input type="checkbox" checked={values.is_active} disabled={saving} onChange={(event) => form.change('is_active', event.target.checked)} /> {D('active')}
        </label>}
      </div>
      <FormActions saving={saving} error={form.submitError} onCancel={onCancel} />
    </form>
  );
}
