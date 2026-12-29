import React, { useMemo, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { errorMessage } from '../../utils/errorMessage';
import { mayLoad } from '../../utils/access';
import { localizedName } from '../../utils/formatters';
import FormField from '../../components/common/FormField';
import { useSideList } from '../company/shared';
import { sendJson } from '../mywork/api';
import { mayDo, refusalText } from './documents';
import MaterialField from './MaterialField';

const EMPTY = { warehouse_id: '', lot_number: '', batch_number: '', supplier_id: '', manufactured_date: '', received_date: '', expiry_date: '', notes: '' };

export default function LotForm({ user, warehouses, warehousesError, onSaved, onCancel, onDirty }) {
  const { t, locale } = useLocale();
  const L = (key) => t(`inventory.lots.${key}`);
  const [values, setValues] = useState(EMPTY);
  const [material, setMaterial] = useState(null);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { rows: suppliers } = useSideList('/suppliers?limit=1000&offset=0', mayLoad(user, 'suppliers'));
  const allowed = useMemo(() => warehouses.filter((item) => mayDo(user, 'create', item.project_id ?? null)), [warehouses, user]);
  const field = (key, props) => ({ id: `lot-${key}`, value: values[key], disabled: busy, ...props,
    onChange: (event) => { const { value } = event.target; onDirty(true); setValues((current) => ({ ...current, [key]: value })); } });

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!material) { setProblem(t('inventory.documents.chooseItem')); return; }
    setBusy(true); setError(null);
    try {
      const filled = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
      const { data } = await sendJson('/inventory/lots', 'POST', { ...filled, warehouse_id: Number(values.warehouse_id), material_id: Number(material.id),
        ...(filled.supplier_id ? { supplier_id: Number(filled.supplier_id) } : {}) });
      onDirty(false);
      onSaved(data);
    } catch (e) { setError(e); setBusy(false); }
  };

  return (
    <form className="card stock-form" onSubmit={submit}>
      <h2>{L('add')}</h2>
      <p className="stock-hint">{L('formHint')}</p>
      {error && <div className="alert alert-danger" role="alert">{refusalText(error, t)}</div>}
      {warehousesError && <div className="alert alert-danger" role="alert">{errorMessage(warehousesError, t)}</div>}
      <div className="stock-fields">
        <FormField {...field('warehouse_id', { required: true })} label={t('inventory.documents.warehouse')} as="select">
          <>
            <option key="empty" value="">{t('common.select')}</option>
            {allowed.map((item) => <option key={item.id} value={item.id}>{[localizedName(item, locale), item.project_name].filter(Boolean).join(' · ')}</option>)}
          </>
        </FormField>
        <MaterialField id="lot-material" required value={material} disabled={busy} error={problem} onChange={(item) => { onDirty(true); setProblem(''); setMaterial(item); }} />
        <FormField {...field('lot_number', { required: true, maxLength: 100, pattern: '.*\\S.*', dir: 'auto' })} label={L('number')} />
        <FormField {...field('batch_number', { maxLength: 100, dir: 'auto' })} label={L('batch')} />
        <FormField {...field('manufactured_date', { type: 'date' })} label={L('manufactured')} />
        <FormField {...field('expiry_date', { type: 'date', min: values.manufactured_date || undefined })} label={L('expiry')} />
        <FormField {...field('received_date', { type: 'date' })} label={L('received')} hint={L('receivedHint')} />
        {suppliers.length > 0 && (
          <FormField {...field('supplier_id')} label={L('supplier')} as="select">
            <>
              <option key="empty" value="">{t('common.select')}</option>
              {suppliers.map((item) => <option key={item.id} value={item.id}>{localizedName(item, locale)}</option>)}
            </>
          </FormField>
        )}
        <div className="stock-wide"><FormField {...field('notes', { rows: 2, dir: 'auto' })} label={L('notes')} as="textarea" /></div>
      </div>
      <div className="stock-actions">
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>{t(busy ? 'common.loading' : 'common.save')}</button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  );
}
