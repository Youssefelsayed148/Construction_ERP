import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { sendJson } from '../mywork/api';
import { incompleteLines, itemLabel, newLine } from './documents';
import ItemPicker, { quantityText } from './ItemPicker';
import { mayDoWarehouse } from './WarehouseList';
import useStock from './useStock';

function TransferLine({ line, number, stock, sourceId, error, disabled, removable, total, onChange, onRemove }) {
  const { t, locale } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const id = (name) => `transfer-${line.key}-${name}`;
  const held = line.item && stock.find(line.item.id);
  const unit = held?.unit || line.item?.unit || '';
  const available = line.item && stock.items ? held?.available ?? 0 : null;
  const over = available != null && total > available;
  const described = [error && id('error'), available != null && id('available')].filter(Boolean).join(' ') || undefined;
  return (
    <li className={`stock-line${error ? ' stock-line-refused' : ''}`}>
      <div className="stock-line-head">
        <h3>{D('lineNumber', { number })}</h3>
        {removable && <button type="button" className="btn stock-remove" disabled={disabled} onClick={onRemove} aria-label={D('removeLine', { number })}><Trash2 size={16} aria-hidden="true" /></button>}
      </div>
      <div className="stock-line-fields">
        <div className="stock-item">
          {line.item ? (<>
            <span className="form-label">{D('item')}</span>
            <div className="stock-chosen"><bdi>{itemLabel(line.item, locale)}</bdi>
              <button type="button" className="btn" disabled={disabled} onClick={() => onChange({ item: null })}>{D('changeItem')}</button>
            </div>
          </>) : (<>
            <label className="form-label" htmlFor={id('item')}>{D('item')} *</label>
            <ItemPicker id={id('item')} stock={stock.items} find={stock.find} stockKnown={Boolean(stock.items)} disabled={disabled || !sourceId}
              invalid={Boolean(error)} describedBy={described} onChoose={(item) => onChange({ item })} />
          </>)}
        </div>
        <div>
          <label className="form-label" htmlFor={id('quantity')}>{unit ? D('quantityIn', { unit }) : D('quantity')} *</label>
          <input id={id('quantity')} className="form-input" type="number" inputMode="decimal" min="0" step="any" value={line.quantity} disabled={disabled}
            aria-invalid={Boolean(error) || undefined} aria-describedby={described} onChange={(event) => onChange({ quantity: event.target.value })} />
          {available != null && <small id={id('available')} className={over ? 'stock-over' : undefined}>{D(over ? 'overAvailable' : 'available', { quantity: quantityText(available), unit })}</small>}
        </div>
      </div>
      {error && <p className="form-error" id={id('error')} role="alert">{error}</p>}
    </li>
  );
}

export default function TransferForm({ user, warehouses, warehousesError, onSaved, onCancel, onDirty }) {
  const { t, locale } = useLocale();
  const T = (key, values) => t(`inventory.transfers.${key}`, values);
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [lines, setLines] = useState(() => [newLine()]);
  const [lineErrors, setLineErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [asking, setAsking] = useState(false);
  const stock = useStock(user, from);
  const allowed = useMemo(() => warehouses.filter((item) => mayDoWarehouse(user, 'manage', item.project_id ?? null)), [warehouses, user]);
  const changed = () => { setTouched(true); onDirty(true); };
  const nameOf = (item) => [localizedName(item, locale), item.project_name].filter(Boolean).join(' · ');

  const chooseFrom = (id) => {
    changed(); setFrom(id); setLineErrors({});
    if (id === to) setTo('');
    setLines([newLine()]); // the items on offer are the ones the source holds
  };
  const change = (key, values) => { changed(); setLines((current) => current.map((line) => (line.key === key ? { ...line, ...values } : line))); setLineErrors((current) => ({ ...current, [key]: undefined })); };
  const totalOf = (line) => lines.filter((other) => other.item && other.item.id === line.item?.id).reduce((sum, other) => sum + (Number(other.quantity) || 0), 0);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const problems = Object.fromEntries(Object.entries(incompleteLines(lines)).map(([key, message]) => [key, D(message)]));
    for (const line of lines) {
      const held = line.item && stock.items ? stock.find(line.item.id) : null;
      if (!problems[line.key] && line.item && stock.items && totalOf(line) > (held?.available ?? 0)) {
        problems[line.key] = D('overAvailable', { quantity: quantityText(held?.available ?? 0), unit: held?.unit || line.item.unit || '' });
      }
    }
    setLineErrors(problems);
    if (Object.keys(problems).length) return;
    setBusy(true);
    try {
      const { data } = await sendJson('/warehouses/transfers', 'POST', {
        from_warehouse_id: Number(from), to_warehouse_id: Number(to), items: lines.map((line) => ({ item_id: Number(line.item.id), quantity: Number(line.quantity) })),
      });
      onDirty(false);
      onSaved(data);
    } catch (e) { setError(e); setBusy(false); }
  };

  return (
    <form className="card stock-form" onSubmit={submit}>
      <h2>{T('add')}</h2>
      <p className="stock-hint">{T('formHint')}</p>
      {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
      {warehousesError && <div className="alert alert-danger" role="alert">{errorMessage(warehousesError, t)}</div>}
      <div className="stock-fields">
        <label><span className="form-label">{T('from')} *</span>
          <select className="form-select" required value={from} disabled={busy} onChange={(event) => chooseFrom(event.target.value)}>
            <option value="">{t('common.select')}</option>
            {allowed.map((item) => <option key={item.id} value={item.id}>{nameOf(item)}</option>)}
          </select>
          {stock.error && <small className="form-error" role="alert">{D('stockUnknown')}</small>}
        </label>
        <label><span className="form-label">{T('to')} *</span>
          <select className="form-select" required value={to} disabled={busy} onChange={(event) => { changed(); setTo(event.target.value); }}>
            <option value="">{t('common.select')}</option>
            {allowed.filter((item) => String(item.id) !== from).map((item) => <option key={item.id} value={item.id}>{nameOf(item)}</option>)}
          </select>
        </label>
      </div>
      <h3 className="stock-lines-title">{D('lines')}</h3>
      {!from && <p className="stock-hint">{T('sourceFirst')}</p>}
      <ol className="stock-lines">
        {lines.map((line, index) => (
          <TransferLine key={line.key} line={line} number={index + 1} stock={stock} sourceId={from} error={lineErrors[line.key]} disabled={busy} removable={lines.length > 1}
            total={totalOf(line)} onChange={(values) => change(line.key, values)} onRemove={() => { changed(); setLines(lines.filter((other) => other.key !== line.key)); }} />
        ))}
      </ol>
      <button type="button" className="btn btn-outline" disabled={busy || !from} onClick={() => { changed(); setLines([...lines, newLine()]); }}><Plus size={16} aria-hidden="true" /> {D('addLine')}</button>
      <div className="stock-actions">
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>{D(busy ? 'saving' : 'saveDraft')}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => (touched ? setAsking(true) : onCancel())}>{t('common.cancel')}</button>
      </div>
      <ConfirmDialog open={asking} message={t('common.dialogs.unsavedChanges')} confirmLabel={D('leave')} destructive onConfirm={onCancel} onCancel={() => setAsking(false)} />
    </form>
  );
}
