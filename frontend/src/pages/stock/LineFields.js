import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { formatDate } from '../../utils/formatters';
import { getJson } from '../mywork/api';
import { itemLabel } from './documents';
import ItemPicker, { quantityText } from './ItemPicker';

// The lots of the chosen item; most items have none and the field stays away.
function useLots(type, warehouseId, itemId) {
  const [lots, setLots] = useState([]);
  useEffect(() => {
    setLots([]);
    if (!warehouseId || !itemId) return undefined;
    let live = true;
    const all = type === 'issues' ? '' : '&include_empty=true';
    // Without the list the lot stays with the server's own rule, so a failure here does not block the line.
    getJson(`/inventory/lots?warehouse_id=${warehouseId}&material_id=${itemId}&limit=200${all}`)
      .then((body) => { if (live) setLots(body.data || []); }).catch(() => {});
    return () => { live = false; };
  }, [type, warehouseId, itemId]);
  return lots;
}

export default function LineFields({ type, line, number, warehouseId, stock, error, disabled, removable, onChange, onRemove }) {
  const { t, locale } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const linked = line.issueLineId != null;
  const lots = useLots(type, linked ? null : warehouseId, line.item?.id);
  const id = (name) => `stock-${line.key}-${name}`;
  const held = line.item && stock.find(line.item.id);
  const unit = held?.unit || line.item?.unit || '';
  const available = line.item && stock.items ? held?.available ?? 0 : null;
  const takes = type === 'issues' || (type === 'adjustments' && line.direction === 'remove');
  const over = takes && available != null && Number(line.quantity) > available;
  const described = [error && id('error'), (available != null || line.issued != null) && id('available')].filter(Boolean).join(' ') || undefined;
  const lotName = (lot) => [lot.lot_number, lot.expiry_date && D('expires', { date: formatDate(lot.expiry_date, locale) }), D('availableShort', { quantity: quantityText(lot.available), unit })].filter(Boolean).join(' · ');
  const listed = lots.some((lot) => String(lot.lot_id) === line.lotId);

  return (
    <li className={`stock-line${error ? ' stock-line-refused' : ''}`}>
      <div className="stock-line-head">
        <h3>{D('lineNumber', { number })}</h3>
        {removable && (
          <button type="button" className="btn stock-remove" disabled={disabled} onClick={onRemove} aria-label={D('removeLine', { number })}>
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="stock-line-fields">
        <div className="stock-item">
          {line.item ? (<>
            <span className="form-label">{D('item')}</span>
            <div className="stock-chosen">
              <bdi>{itemLabel(line.item, locale)}</bdi>
              {!linked && <button type="button" className="btn" disabled={disabled} onClick={() => onChange({ item: null, lotId: '', lotNumber: '' })}>{D('changeItem')}</button>}
            </div>
          </>) : (<>
            <label className="form-label" htmlFor={id('item')}>{D('item')} *</label>
            <ItemPicker id={id('item')} stock={type === 'issues' ? stock.items : null} find={stock.find} stockKnown={Boolean(stock.items)}
              disabled={disabled || !warehouseId} invalid={Boolean(error)} describedBy={described} onChoose={(item) => onChange({ item, lotId: '', lotNumber: '' })} />
          </>)}
        </div>
        {type === 'adjustments' && (
          <label><span className="form-label">{D('direction')}</span>
            <select className="form-select" value={line.direction} disabled={disabled} onChange={(event) => onChange({ direction: event.target.value })}>
              <option value="add">{D('add')}</option>
              <option value="remove">{D('remove')}</option>
            </select>
          </label>
        )}
        <div>
          <label className="form-label" htmlFor={id('quantity')}>{unit ? D('quantityIn', { unit }) : D('quantity')}{linked ? '' : ' *'}</label>
          <input id={id('quantity')} className="form-input" type="number" inputMode="decimal" min="0" step="any" value={line.quantity} disabled={disabled}
            aria-invalid={Boolean(error) || undefined} aria-describedby={described} onChange={(event) => onChange({ quantity: event.target.value })} />
          {(available != null || line.issued != null) && (
            <small id={id('available')} className={over ? 'stock-over' : undefined}>
              {line.issued != null ? D('issuedQuantity', { quantity: quantityText(line.issued), left: quantityText(line.returnable), unit })
                : D(over ? 'overAvailable' : 'available', { quantity: quantityText(available), unit })}
            </small>
          )}
        </div>
        {!linked && (lots.length > 0 || line.lotId) && (
          <label><span className="form-label">{D('lot')}</span>
            <select className="form-select" value={line.lotId} disabled={disabled} onChange={(event) => onChange({ lotId: event.target.value })}>
              <option value="">{D(takes ? 'lotAutomatic' : 'lotNone')}</option>
              {line.lotId && !listed && <option value={line.lotId}>{line.lotNumber || `#${line.lotId}`}</option>}
              {lots.map((lot) => <option key={lot.lot_id} value={lot.lot_id}>{lotName(lot)}</option>)}
            </select>
          </label>
        )}
        {linked && <p className="stock-linked">{D('fromIssue')}{line.lotNumber ? ` · ${D('lot')} ${line.lotNumber}` : ''}</p>}
        <label className="stock-notes"><span className="form-label">{D('lineNotes')}</span>
          <input className="form-input" type="text" value={line.notes} disabled={disabled} onChange={(event) => onChange({ notes: event.target.value })} />
        </label>
      </div>
      {error && <p className="form-error" id={id('error')} role="alert">{error}</p>}
    </li>
  );
}
