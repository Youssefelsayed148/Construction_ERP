import React, { useCallback, useEffect, useState } from 'react';
import { Edit } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { mayLoad } from '../../utils/access';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import { BackIcon, EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { getJson, sendJson } from '../mywork/api';
import { itemLabel } from './documents';
import { quantityText } from './ItemPicker';
import useRows from './useRows';

export const WAREHOUSE_TYPES = ['central', 'project', 'site', 'temp', 'holding'];
export const mayDoWarehouse = (user, action, projectId) => mayLoad(user, 'warehouses', action, projectId);
export const typeLabel = (t, row) => (WAREHOUSE_TYPES.includes(row.warehouse_type) ? t(`inventory.warehouses.types.${row.warehouse_type}`) : row.warehouse_type || '');
const projectText = (t, locale, row, projects) => {
  if (row.project_id == null) return t('inventory.warehouses.companyLevel');
  const project = projects.find((item) => Number(item.id) === Number(row.project_id));
  return project ? localizedName(project, locale) : row.project_name || t('inventory.documents.projectNumber', { id: row.project_id });
};

export function WarehouseList({ user, projects, projectId, onProject, onOpen, onEdit }) {
  const { t, locale } = useLocale();
  const W = (key, values) => t(`inventory.warehouses.${key}`, values);
  const { rows, more, loading, error, load } = useRows('/warehouses', { project_id: projectId });
  return (
    <>
      {(projects.length > 0 || projectId) && (
        <div className="stock-filters">
          <label><span className="form-label">{W('project')}</span>
            <select className="form-select" value={projectId} onChange={(event) => onProject(event.target.value)}>
              <option value="">{t('common.all')}</option>
              {projectId && !projects.some((item) => String(item.id) === projectId) && <option value={projectId}>{t('inventory.documents.projectNumber', { id: projectId })}</option>}
              {projects.map((item) => <option key={item.id} value={item.id}>{[item.code, localizedName(item, locale)].filter(Boolean).join(' - ')}</option>)}
            </select>
          </label>
        </div>
      )}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={() => load(rows?.length || 0)} />}
      {loading && !rows && <LoadingState />}
      {rows?.length === 0 && <EmptyState message={W(projectId ? 'noMatch' : mayDoWarehouse(user, 'manage') ? 'emptyCreate' : 'empty')} />}
      {rows?.length > 0 && (
        <div className="table-container">
          <table className="table table-cards" role="table">
            <thead><tr role="row">
              {['name', 'type', 'project', 'capacity', 'actions'].map((key) => <th key={key} role="columnheader">{W(key)}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} role="row" data-item-id={row.id}>
                  <td role="cell" className="cell-title">{localizedName(row, locale)}</td>
                  <td role="cell" data-label={W('type')}>{typeLabel(t, row)}</td>
                  <td role="cell" data-label={W('project')}>{projectText(t, locale, row, projects)}</td>
                  <td role="cell" data-label={W('capacity')}>{row.storage_capacity == null ? '-' : quantityText(row.storage_capacity)}</td>
                  <td role="cell" className="cell-actions">
                    <button type="button" className="btn btn-sm" onClick={() => onOpen(row.id)}>{W('viewStock')}</button>
                    {mayDoWarehouse(user, 'manage', row.project_id ?? null) && (
                      <button type="button" className="btn btn-sm" onClick={() => onEdit(row)}><Edit size={14} aria-hidden="true" /> {t('common.edit')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more && <div className="load-more"><button type="button" className="btn" disabled={loading} onClick={() => load(rows.length)}>{t(loading ? 'common.loading' : 'common.pagination.loadMore')}</button></div>}
    </>
  );
}

// What one warehouse holds, with the level under which the item counts as low stock.
export function WarehouseStock({ id, user, projects, onBack }) {
  const { t, locale } = useLocale();
  const W = (key, values) => t(`inventory.warehouses.${key}`, values);
  const [warehouse, setWarehouse] = useState(null);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [levels, setLevels] = useState({});
  const [saving, setSaving] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try { setWarehouse((await getJson(`/warehouses/${encodeURIComponent(id)}`)).data); } catch (e) { setError(e); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const saveLevel = async (event, row) => {
    event.preventDefault();
    setSaving(row.item_id); setSaveError(null);
    try {
      await sendJson(`/warehouses/${warehouse.id}/stock/${row.item_id}/reorder-level`, 'PUT', { reorder_level: Number(levels[row.item_id]) });
      setWarehouse((current) => ({ ...current, stock: current.stock.map((line) => (line.item_id === row.item_id ? { ...line, reorder_level: levels[row.item_id] } : line)) }));
      setLevels((current) => { const next = { ...current }; delete next[row.item_id]; return next; });
    } catch (e) { setSaveError(e); } finally { setSaving(null); }
  };

  const back = <button type="button" className="btn stock-back" onClick={onBack}><BackIcon size={16} /> {W('back')}</button>;
  if (error) return <>{back}<ErrorState message={errorMessage(error, t)} onRetry={load} /></>;
  if (!warehouse) return <>{back}<LoadingState /></>;
  const mayEdit = mayDoWarehouse(user, 'edit', warehouse.project_id ?? null);
  const numbers = [['physical', 'quantity'], ['reserved', 'reserved_quantity'], ['waiting', 'quarantined_quantity'], ['available', 'available_quantity']];
  return (
    <>
      {back}
      <h2>{localizedName(warehouse, locale)}</h2>
      <p className="stock-hint">{[typeLabel(t, warehouse), projectText(t, locale, warehouse, projects)].filter(Boolean).join(' · ')}</p>
      {saveError && <div className="alert alert-danger" role="alert">{errorMessage(saveError, t)}</div>}
      {warehouse.stock.length === 0 ? <EmptyState message={t('inventory.documents.noStock')} /> : (
        <div className="table-container">
          <table className="table table-cards" role="table">
            <thead><tr role="row">
              <th role="columnheader">{t('inventory.documents.item')}</th>
              {numbers.map(([key]) => <th key={key} role="columnheader">{W(key)}</th>)}
              <th role="columnheader">{W('reorderLevel')}</th>
            </tr></thead>
            <tbody>
              {warehouse.stock.map((row) => {
                const label = itemLabel({ ...row, code: row.item_code }, locale);
                const typed = levels[row.item_id];
                return (
                  <tr key={row.item_id} role="row" data-item-id={row.item_id}>
                    <td role="cell" className="cell-title"><bdi>{label}</bdi>{row.unit ? ` (${row.unit})` : ''}</td>
                    {numbers.map(([key, field]) => <td key={key} role="cell" data-label={W(key)}>{quantityText(row[field])}</td>)}
                    <td role="cell" data-label={W('reorderLevel')}>
                      {mayEdit ? (
                        <form className="stock-level" onSubmit={(event) => saveLevel(event, row)}>
                          <input className="form-input" type="number" inputMode="decimal" min="0" step="any" required aria-label={W('reorderLevelOf', { item: label })}
                            value={typed ?? Number(row.reorder_level || 0)} onChange={(event) => { const { value } = event.target; setLevels((current) => ({ ...current, [row.item_id]: value })); }} />
                          {typed !== undefined && <button type="submit" className="btn btn-sm" disabled={saving === row.item_id}>{t('common.save')}</button>}
                        </form>
                      ) : quantityText(row.reorder_level || 0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
