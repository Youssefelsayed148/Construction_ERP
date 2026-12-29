import React from 'react';
import { useLocale } from '../../hooks/useLocale';
import { itemLabel } from './documents';
import ItemPicker from './ItemPicker';

// One material of the item list: a search box until it is chosen, then its name.
export default function MaterialField({ id, value, required = false, disabled, hint, error, clearLabel, onChange }) {
  const { t, locale } = useLocale();
  const D = (key) => t(`inventory.documents.${key}`);
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="form-group">
      {value ? (<>
        <span className="form-label">{D('item')}</span>
        <div className="stock-chosen"><bdi>{itemLabel(value, locale)}</bdi>
          {onChange && <button type="button" className="btn" disabled={disabled} onClick={() => onChange(null)}>{clearLabel || D('changeItem')}</button>}
        </div>
      </>) : (<>
        <label className="form-label" htmlFor={id}>{D('item')}{required ? ' *' : ''}</label>
        <ItemPicker id={id} stock={null} find={() => undefined} stockKnown={false} disabled={disabled} invalid={Boolean(error)} describedBy={described} onChoose={onChange} />
        {hint && <div className="form-hint" id={`${id}-hint`}>{hint}</div>}
        {error && <div className="form-error" id={`${id}-error`} role="alert">{error}</div>}
      </>)}
    </div>
  );
}
