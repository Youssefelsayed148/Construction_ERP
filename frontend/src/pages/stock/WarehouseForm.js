import React, { useMemo, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { sendJson } from '../mywork/api';
import { WAREHOUSE_TYPES, mayDoWarehouse } from './WarehouseList';

const COMPANY = 'company';
const valuesOf = (row) => ({
  name_en: row?.name_en || row?.name || '', name_ar: row?.name_ar || '', warehouse_type: row?.warehouse_type || 'project',
  project_id: !row ? '' : row.project_id == null ? COMPANY : String(row.project_id), storage_capacity: row?.storage_capacity == null ? '' : String(Number(row.storage_capacity)),
});

export default function WarehouseForm({ warehouse = null, user, projects, projectsError, onSaved, onCancel, onDirty }) {
  const { t, locale } = useLocale();
  const W = (key, values) => t(`inventory.warehouses.${key}`, values);
  const action = warehouse ? 'edit' : 'create';
  const [saved] = useState(() => valuesOf(warehouse));
  const [values, setValues] = useState(saved);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const touched = JSON.stringify(values) !== JSON.stringify(saved);
  const change = (key) => (event) => { const { value } = event.target; onDirty(true); setValues((current) => ({ ...current, [key]: value })); };

  // Only where the server lets this user write: a grant limited to projects does not reach a company warehouse.
  const allowed = useMemo(() => projects.filter((item) => mayDoWarehouse(user, action, item.id)), [projects, user, action]);
  const known = [COMPANY, '', ...allowed.map((item) => String(item.id))].includes(values.project_id);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    const body = {
      name: values.name_en.trim(), name_en: values.name_en.trim(), name_ar: values.name_ar.trim() || null, warehouse_type: values.warehouse_type,
      storage_capacity: values.storage_capacity === '' ? null : Number(values.storage_capacity),
      // Sent only when it changes: moving a warehouse to another project is checked separately.
      ...(!warehouse || values.project_id !== saved.project_id ? { project_id: values.project_id === COMPANY ? null : Number(values.project_id) } : {}),
    };
    try {
      const { data } = warehouse ? await sendJson(`/warehouses/${warehouse.id}`, 'PUT', body) : await sendJson('/warehouses', 'POST', body);
      onDirty(false);
      onSaved(data);
    } catch (e) { setError(e); setBusy(false); }
  };

  return (
    <form className="card stock-form" onSubmit={submit}>
      <h2>{warehouse ? W('editTitle', { name: localizedName(warehouse, locale) }) : W('add')}</h2>
      {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
      <div className="stock-fields">
        <label><span className="form-label">{W('nameEn')} *</span>
          <input className="form-input" dir="ltr" required pattern=".*\S.*" maxLength={255} value={values.name_en} disabled={busy} onChange={change('name_en')} />
        </label>
        <label><span className="form-label">{W('nameAr')}</span>
          <input className="form-input" dir="rtl" lang="ar" maxLength={255} value={values.name_ar} disabled={busy} onChange={change('name_ar')} />
        </label>
        <label><span className="form-label">{W('type')} *</span>
          <select className="form-select" value={values.warehouse_type} disabled={busy} onChange={change('warehouse_type')}>
            {WAREHOUSE_TYPES.map((type) => <option key={type} value={type}>{W(`types.${type}`)}</option>)}
          </select>
        </label>
        <label><span className="form-label">{W('project')} *</span>
          <select className="form-select" required value={values.project_id} disabled={busy} onChange={change('project_id')}>
            <option value="">{t('common.select')}</option>
            {(mayDoWarehouse(user, action, null) || values.project_id === COMPANY) && <option value={COMPANY}>{W('companyLevel')}</option>}
            {!known && <option value={values.project_id}>{warehouse?.project_name || t('inventory.documents.projectNumber', { id: values.project_id })}</option>}
            {allowed.map((item) => <option key={item.id} value={item.id}>{[item.code, localizedName(item, locale)].filter(Boolean).join(' - ')}</option>)}
          </select>
          {projectsError && <small className="form-error" role="alert">{errorMessage(projectsError, t)}</small>}
        </label>
        <label><span className="form-label">{W('capacity')}</span>
          <input className="form-input" type="number" inputMode="decimal" min="0" step="any" value={values.storage_capacity} disabled={busy} onChange={change('storage_capacity')} />
          <small>{W('capacityHint')}</small>
        </label>
      </div>
      <div className="stock-actions">
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>{t(busy ? 'common.loading' : 'common.save')}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => (touched ? setAsking(true) : onCancel())}>{t('common.cancel')}</button>
      </div>
      <ConfirmDialog open={asking} message={t('common.dialogs.unsavedChanges')} confirmLabel={t('inventory.documents.leave')} destructive onConfirm={onCancel} onCancel={() => setAsking(false)} />
    </form>
  );
}
