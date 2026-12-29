import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import FormField from '../../components/common/FormField';
import LoadMore from '../../components/common/LoadMore';
import { useLocale } from '../../hooks/useLocale';
import { translateEnum } from '../../i18n/enums';
import { mayLoad } from '../../utils/access';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import { getJson } from '../mywork/api';
import ItemPicker from '../stock/ItemPicker';
import { itemLabel } from '../stock/documents';
import '../../styles/stock.css';

const PAGE = 200;
const withCode = (code, name) => [code, name].filter(Boolean).join(' - ');

// Records a form refers to, chosen by name instead of by number. `module` is the grant the list itself needs; `project`
// marks the lists that belong to one project.
export const LOOKUPS = {
  project: { path: () => '/projects', module: 'projects', label: (row, locale) => withCode(row.code, localizedName(row, locale)) },
  user: { path: () => '/users', module: 'users', label: (row, locale, t) => withCode(row.name || row.email, translateEnum(t, 'role', row.role)), keep: (row) => row.is_active !== false },
  client: { path: () => '/clients', module: 'clients', label: (row, locale) => withCode(row.code, localizedName(row, locale)) },
  subcontractor: { path: () => '/subcontractors', module: 'subcontractors', label: (row, locale) => withCode(row.code, localizedName(row, locale)), keep: (row) => row.is_active !== false },
  asset: { path: () => '/assets', module: 'assets', label: (row, locale) => withCode(row.code, localizedName(row, locale)) },
  costCode: { path: () => '/costing/codes', module: 'costing', label: (row, locale) => withCode(row.code, localizedName(row, locale)) },
  boqItem: { path: (projectId) => `/boq/items/${projectId}`, module: 'boq', project: true, label: (row, locale) => withCode(row.code, localizedName(row, locale, 'description')) },
  subcontract: { path: (projectId) => `/subcontractors/contracts/${projectId}`, module: 'subcontractors', project: true, label: (row) => withCode(row.contract_number, row.sub_name) },
};

const dataOf = (body) => body.data;

function useRows(path, read = dataOf) {
  const [state, setState] = useState({ rows: null, total: null, error: null, loading: false });
  const request = useRef(0);
  const load = useCallback(async (offset = 0) => {
    request.current += 1;
    const current = request.current;
    if (!path) { setState({ rows: null, total: null, error: null, loading: false }); return; }
    setState((previous) => ({ ...previous, rows: offset ? previous.rows : null, error: null, loading: true }));
    try {
      const body = await getJson(`${path}?limit=${PAGE}&offset=${offset}`);
      if (current !== request.current) return;
      setState((previous) => {
        const rows = [...(offset ? previous.rows : []), ...(read(body) || [])];
        return { rows, total: body.totalCount ?? null, error: null, loading: false };
      });
    } catch (error) {
      if (current === request.current) setState((previous) => ({ ...previous, error, loading: false }));
    }
  }, [path, read]);
  useEffect(() => { load(); return () => { request.current += 1; }; }, [load]);
  return { ...state, load };
}

export function LookupField({ source, projectId, user, value, onChange, disabled, current, ...field }) {
  const { t, locale } = useLocale();
  const lookup = LOOKUPS[source];
  const readable = mayLoad(user, lookup.module);
  const ready = readable && (!lookup.project || projectId);
  const { rows, total, error, loading, load } = useRows(ready ? lookup.path(projectId) : null);
  // Without the list the number can still be typed; the API checks it.
  if (!readable) return <FormField {...field} type="number" min="1" value={value} disabled={disabled} hint={t('admin.lookup.noAccess')} onChange={(event) => onChange(event.target.value)} />;
  const kept = (rows || []).filter((row) => !lookup.keep || lookup.keep(row) || String(row.id) === String(value));
  const listed = kept.some((row) => String(row.id) === String(value));
  const hint = !ready ? t('admin.lookup.projectFirst') : loading && !rows ? t('common.loading') : rows && !kept.length ? t('admin.lookup.empty') : undefined;
  return (
    <div>
      <FormField {...field} as="select" value={value ?? ''} disabled={disabled || !ready} hint={hint} onChange={(event) => onChange(event.target.value)}>
        <>
          <option key="empty" value="">{t('common.select')}</option>
          {value && !listed && <option key="current" value={value}>{current || `#${value}`}</option>}
          {kept.map((row) => <option key={row.id} value={row.id}>{lookup.label(row, locale, t)}</option>)}
        </>
      </FormField>
      {error && <p className="form-error" role="status">{errorMessage(error, t)} <button type="button" className="btn btn-sm" onClick={() => load(rows?.length || 0)}>{t('common.states.retry')}</button></p>}
      {!disabled && <LoadMore loadedCount={rows?.length || 0} totalCount={total} loading={loading} onLoadMore={() => load(rows.length)} t={t} />}
    </div>
  );
}

const CHECKLISTS = {
  // The API's own description names the events it offers; a stored event that is not among them stays listed.
  events: { path: '/v1/openapi.json', read: (body) => body['x-webhook-events'], option: (event) => ({ value: event, label: event }), extra: (t) => [{ value: '*', label: t('admin.lookup.allEvents') }] },
  project_ids: { path: '/projects', module: 'projects', option: (row, locale) => ({ value: row.id, label: LOOKUPS.project.label(row, locale) }) },
};

export function ChecklistField({ id, label, required, source, user, value, onChange, error, hint }) {
  const { t, locale } = useLocale();
  const list = CHECKLISTS[source];
  const { rows, total, error: loadError, loading, load } = useRows(!list.module || mayLoad(user, list.module) ? list.path : null, list.read);
  const chosen = Array.isArray(value) ? value : [];
  const options = [...(list.extra?.(t) || []), ...(rows || []).map((row) => list.option(row, locale))];
  const unlisted = chosen.filter((item) => !options.some((option) => option.value === item)).map((item) => ({ value: item, label: typeof item === 'number' ? `#${item}` : item }));
  return (
    <fieldset id={id} className="form-group admin-checklist" aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="form-label">{label}{required ? ' *' : ''}</legend>
      {hint && <p className="form-hint">{hint}</p>}
      <div className="admin-checklist-options">
        {[...unlisted, ...options].map((option) => (
          <label key={option.value}>
            <input type="checkbox" checked={chosen.includes(option.value)} onChange={(event) => onChange(event.target.checked ? [...chosen, option.value] : chosen.filter((item) => item !== option.value))} />
            <bdi>{option.label}</bdi>
          </label>
        ))}
      </div>
      {loading && !rows && <p className="form-hint">{t('common.loading')}</p>}
      {loadError && <p className="form-error" role="status">{errorMessage(loadError, t)} <button type="button" className="btn btn-sm" onClick={() => load(rows?.length || 0)}>{t('common.states.retry')}</button></p>}
      <LoadMore loadedCount={rows?.length || 0} totalCount={total} loading={loading} onLoadMore={() => load(rows.length)} t={t} />
      {error && <div className="form-error" id={`${id}-error`} role="alert">{t(`common.validation.${error}`, { defaultValue: t('common.validation.invalid') })}</div>}
    </fieldset>
  );
}

function ItemChoice({ id, label, item, disabled, onChange }) {
  const { t, locale } = useLocale();
  return (
    <div className="stock-item">
      {item ? <>
        <span className="form-label">{label} *</span>
        <div className="stock-chosen"><bdi>{itemLabel(item, locale)}</bdi>{!disabled && <button type="button" className="btn" onClick={() => onChange(null)}>{t('inventory.documents.changeItem')}</button>}</div>
      </> : <>
        <label className="form-label" htmlFor={id}>{label} *</label>
        <ItemPicker id={id} disabled={disabled} onChoose={onChange} />
      </>}
    </div>
  );
}

let lastKey = 0;
export const newRecipeLine = () => ({ key: `new-${lastKey += 1}`, item: null, factor_per_unit: '', wastage_pct: '', unit: '' });
export const recipeLinesFrom = (lines = []) => (lines || []).map((line) => ({
  key: `line-${line.id}`, id: line.id, item: { id: line.material_id, code: line.material_code, name_en: line.material_name_en, name_ar: line.material_name_ar },
  factor_per_unit: String(line.factor_per_unit ?? ''), wastage_pct: String(line.wastage_pct ?? ''), unit: line.unit || '', notes: line.notes || null,
}));
const isBlankLine = (line) => !line.item && line.factor_per_unit === '';
export const recipeLinesComplete = (lines) => (lines || []).filter((line) => !isBlankLine(line)).every((line) => line.item && line.factor_per_unit !== '');
export const recipeLinesPayload = (lines) => (lines || []).filter((line) => !isBlankLine(line)).map((line) => ({
  material_id: line.item.id, factor_per_unit: Number(line.factor_per_unit), wastage_pct: Number(line.wastage_pct || 0), unit: line.unit || null, notes: line.notes || null,
}));

// The materials one unit of output takes. `mayRemove` guards the stored lines: removing one is a separate delete.
export function RecipeLinesField({ id, label, value, onChange, error, mayRemove }) {
  const { t } = useLocale();
  const lines = Array.isArray(value) ? value : [];
  const change = (key, values) => onChange(lines.map((line) => (line.key === key ? { ...line, ...values } : line)));
  return (
    <fieldset id={id} className="form-group admin-lines">
      <legend className="form-label">{label}</legend>
      <ul className="stock-lines">
        {lines.map((line, index) => (
          <li key={line.key} className="stock-line">
            <div className="stock-line-head">
              <h3>{t('inventory.documents.lineNumber', { number: index + 1 })}</h3>
              {(!line.id || mayRemove) && <button type="button" className="btn stock-remove" aria-label={t('inventory.documents.removeLine', { number: index + 1 })} onClick={() => onChange(lines.filter((other) => other.key !== line.key))}><Trash2 size={16} aria-hidden="true" /></button>}
            </div>
            <div className="stock-line-fields">
              <ItemChoice id={`${id}-${line.key}`} label={t('inventory.documents.item')} item={line.item} disabled={Boolean(line.id)} onChange={(item) => change(line.key, { item, unit: item?.unit || '' })} />
              <label><span className="form-label">{t('admin.fields.factor_per_unit')} *</span><input className="form-input" type="number" min="0" step="any" value={line.factor_per_unit} onChange={(event) => change(line.key, { factor_per_unit: event.target.value })} /></label>
              <label><span className="form-label">{t('admin.fields.wastage_pct')}</span><input className="form-input" type="number" min="0" max="100" step="any" value={line.wastage_pct} onChange={(event) => change(line.key, { wastage_pct: event.target.value })} /></label>
              <label><span className="form-label">{t('admin.fields.unit')}</span><input className="form-input" value={line.unit} onChange={(event) => change(line.key, { unit: event.target.value })} /></label>
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="btn" onClick={() => onChange([...lines, newRecipeLine()])}>{t('admin.lookup.addLine')}</button>
      {error && <div className="form-error" role="alert">{t('admin.lookup.linesIncomplete')}</div>}
    </fieldset>
  );
}

// What a replenishment policy is about: every item, one category, or one item.
export function PolicyTargetField({ scope, user, value, onChange, disabled, ...field }) {
  const { t } = useLocale();
  const [categories, setCategories] = useState([]);
  const [item, setItem] = useState(null);
  const readable = mayLoad(user, 'items');
  useEffect(() => {
    if (scope !== 'category' || !readable) return undefined;
    let live = true;
    getJson('/items/categories').then((body) => { if (live) setCategories(body.data?.categories || []); }).catch(() => { if (live) setCategories([]); });
    return () => { live = false; };
  }, [scope, readable]);
  const known = item && String(item.id) === String(value);
  useEffect(() => {
    if (scope !== 'material' || !value || known || !readable) return undefined;
    let live = true;
    getJson(`/items/${value}`).then((body) => { if (live) setItem(body.data); }).catch(() => { if (live) setItem({ id: value, code: `#${value}` }); });
    return () => { live = false; };
  }, [scope, value, known, readable]);
  if (!scope || scope === 'default') return null;
  if (scope === 'material' && readable) {
    return <div className="form-group"><ItemChoice id={field.id} label={t('inventory.documents.item')} item={value ? (known ? item : { id: value, code: `#${value}` }) : null} disabled={disabled} onChange={(next) => { setItem(next); onChange(next ? String(next.id) : ''); }} /></div>;
  }
  if (scope === 'category' && categories.length) {
    return <FormField {...field} label={t('admin.options.category')} as="select" required value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      <>
        <option key="empty" value="">{t('common.select')}</option>
        {value && !categories.includes(value) && <option key="current" value={value}>{translateEnum(t, 'itemCategory', value)}</option>}
        {categories.map((category) => <option key={category} value={category}>{translateEnum(t, 'itemCategory', category)}</option>)}
      </>
    </FormField>;
  }
  return <FormField {...field} required value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} />;
}
