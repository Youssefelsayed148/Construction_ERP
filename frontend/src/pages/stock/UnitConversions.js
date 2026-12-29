import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { mayLoad } from '../../utils/access';
import { formatNumber } from '../../utils/formatters';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import FormField from '../../components/common/FormField';
import { EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { getJson, sendJson } from '../mywork/api';
import { itemLabel, materialOf, mayDo, refusalText } from './documents';
import MaterialField from './MaterialField';

const UNITS_LIST = 'stock-units';
// Up to six decimals, as the factor is stored.
const factorText = (value) => formatNumber(value, { decimals: (Number(value).toFixed(6).replace(/0+$/, '').split('.')[1] || '').length });

function ConversionForm({ conversion, mayPick, onSaved, onCancel, onDirty }) {
  const { t } = useLocale();
  const C = (key, params) => t(`inventory.conversions.${key}`, params);
  const [values, setValues] = useState({ from_unit: conversion?.from_unit || '', to_unit: conversion?.to_unit || '', factor: conversion ? String(Number(conversion.factor)) : '', notes: conversion?.notes || '' });
  const [material, setMaterial] = useState(conversion?.material_id ? materialOf(conversion) : null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const field = (key, props) => ({ id: `conversion-${key}`, value: values[key], disabled: busy, ...props,
    onChange: (event) => { const { value } = event.target; onDirty(true); setValues((current) => ({ ...current, [key]: value })); } });

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    const body = { from_unit: values.from_unit.trim(), to_unit: values.to_unit.trim(), factor: Number(values.factor), notes: values.notes.trim() };
    try {
      if (conversion) await sendJson(`/inventory/conversions/${conversion.id}`, 'PUT', body);
      else await sendJson('/inventory/conversions', 'POST', { ...body, material_id: material ? Number(material.id) : null });
      onDirty(false);
      onSaved();
    } catch (e) { setError(e); setBusy(false); }
  };

  return (
    <form className="card stock-form" onSubmit={submit}>
      <h2>{C(conversion ? 'editTitle' : 'add')}</h2>
      <p className="stock-hint">{C('formHint')}</p>
      {error && <div className="alert alert-danger" role="alert">{refusalText(error, t)}</div>}
      <div className="stock-fields">
        <FormField {...field('from_unit', { required: true, maxLength: 50, pattern: '.*\\S.*', dir: 'auto', list: UNITS_LIST })} label={C('from')} />
        <FormField {...field('to_unit', { required: true, maxLength: 50, pattern: '.*\\S.*', dir: 'auto', list: UNITS_LIST })} label={C('to')} />
        <FormField {...field('factor', { required: true, type: 'number', inputMode: 'decimal', min: '0.000001' })} label={values.from_unit.trim() ? C('factor', { from: values.from_unit.trim() }) : C('factorPlain')} />
        {/* The material of a saved conversion does not change; another material is another conversion. */}
        {conversion ? (material && <MaterialField id="conversion-material" value={material} />)
          : mayPick && <MaterialField id="conversion-material" value={material} disabled={busy} hint={C('materialHint')} clearLabel={C('clearMaterial')} onChange={(item) => { onDirty(true); setMaterial(item); }} />}
        <div className="stock-wide"><FormField {...field('notes', { rows: 2, dir: 'auto' })} label={C('notes')} as="textarea" /></div>
      </div>
      <div className="stock-actions">
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>{t(busy ? 'common.loading' : 'common.save')}</button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}

function Converter({ mayPick }) {
  const { t } = useLocale();
  const C = (key, params) => t(`inventory.conversions.${key}`, params);
  const [values, setValues] = useState({ quantity: '', from: '', to: '' });
  const [material, setMaterial] = useState(null);
  const [answer, setAnswer] = useState(null); // { result } | { error }
  const [busy, setBusy] = useState(false);
  const field = (key, props) => ({ id: `convert-${key}`, value: values[key], disabled: busy, required: true, ...props,
    onChange: (event) => { const { value } = event.target; setAnswer(null); setValues((current) => ({ ...current, [key]: value })); } });

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setAnswer(null);
    const query = new URLSearchParams({ quantity: values.quantity, from: values.from.trim(), to: values.to.trim(), ...(material ? { material_id: material.id } : {}) });
    try { setAnswer({ result: (await getJson(`/inventory/conversions/convert?${query}`)).data }); } catch (error) { setAnswer({ error }); } finally { setBusy(false); }
  };
  return (
    <form className="card stock-form" onSubmit={submit}>
      <h2>{C('convertTitle')}</h2>
      <div className="stock-fields">
        <FormField {...field('quantity', { type: 'number', inputMode: 'decimal', min: '0' })} label={C('quantity')} />
        {mayPick && <MaterialField id="convert-material" value={material} disabled={busy} clearLabel={C('clearMaterial')} onChange={(item) => { setAnswer(null); setMaterial(item); }} />}
        <FormField {...field('from', { maxLength: 50, dir: 'auto', list: UNITS_LIST })} label={C('from')} />
        <FormField {...field('to', { maxLength: 50, dir: 'auto', list: UNITS_LIST })} label={C('to')} />
      </div>
      {answer?.error && <div className="alert alert-danger" role="alert">{refusalText(answer.error, t)}</div>}
      {answer?.result && <p className="stock-result" role="status">{C('result', { quantity: factorText(answer.result.quantity), from: answer.result.from, to: answer.result.to, result: factorText(answer.result.result) })}</p>}
      <div className="stock-actions"><button type="submit" className="btn btn-outline" disabled={busy} aria-busy={busy || undefined}>{C('convert')}</button></div>
    </form>
  );
}

// How many of one unit make another, for one material or for all of them.
export default function UnitConversions({ user, creating, editing, onEdit, onClose, onDirty, notice, onNotice }) {
  const { t, locale } = useLocale();
  const C = (key, params) => t(`inventory.conversions.${key}`, params);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(null);
  const [refused, setRefused] = useState(null); // { id, error }
  const load = useCallback(async () => {
    setError(null);
    try { setRows((await getJson('/inventory/conversions')).data || []); } catch (e) { setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const units = useMemo(() => [...new Set((rows || []).flatMap((row) => [row.from_unit, row.to_unit]))].sort(), [rows]);
  const equation = (row) => C('equation', { from: row.from_unit, factor: factorText(row.factor), to: row.to_unit });
  const mayEdit = mayDo(user, 'edit');
  const mayDelete = mayDo(user, 'delete');
  const mayPick = mayLoad(user, 'items');

  const remove = async (row) => {
    setDeleting(null); setBusy(row.id); setRefused(null); onNotice('');
    try {
      await sendJson(`/inventory/conversions/${row.id}`, 'DELETE');
      onNotice(C('deleted'));
      load();
    } catch (e) { setRefused({ id: row.id, error: e }); } finally { setBusy(null); }
  };

  const suggestions = <datalist id={UNITS_LIST}>{units.map((unit) => <option key={unit} value={unit} />)}</datalist>;
  if (creating || editing) {
    return <>{suggestions}<ConversionForm key={editing?.id || 'new'} conversion={editing} mayPick={mayPick} onDirty={onDirty} onCancel={() => onClose()} onSaved={() => { onClose(C('saved')); load(); }} /></>;
  }
  return (
    <>
      {suggestions}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {error && <ErrorState message={refusalText(error, t)} onRetry={load} />}
      {!rows && !error && <LoadingState />}
      {rows?.length === 0 && <EmptyState message={C('empty')} />}
      {rows?.length > 0 && (
        <ul className="stock-read-lines stock-conversions">
          {rows.map((row) => (
            <li key={row.id} data-item-id={row.id}>
              <div className="stock-read-main"><strong><bdi>{equation(row)}</bdi></strong></div>
              <div className="stock-read-meta">
                <span><bdi>{row.material_id ? itemLabel(materialOf(row), locale) : C('allMaterials')}</bdi></span>
                {row.notes && <span>{row.notes}</span>}
              </div>
              {refused?.id === row.id && <p className="form-error" role="alert">{refusalText(refused.error, t)}</p>}
              {(mayEdit || mayDelete) && (
                <div className="stock-actions">
                  {mayEdit && <button type="button" className="btn btn-outline" disabled={busy != null} onClick={() => onEdit(row)}>{t('common.edit')}</button>}
                  {mayDelete && <button type="button" className="btn btn-danger" disabled={busy != null} aria-busy={busy === row.id || undefined} onClick={() => setDeleting(row)}>{t('common.delete')}</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows && <Converter mayPick={mayPick} />}
      <ConfirmDialog open={Boolean(deleting)} title={C('deleteTitle')} message={deleting ? C('deleteMessage', { equation: equation(deleting) }) : ''} confirmLabel={t('common.delete')} destructive
        onConfirm={() => remove(deleting)} onCancel={() => setDeleting(null)} />
    </>
  );
}
