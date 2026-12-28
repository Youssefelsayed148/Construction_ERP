import React, { useEffect, useId, useRef, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { formatNumber } from '../../utils/formatters';
import { getJson } from '../mywork/api';
import { itemLabel, refusalText } from './documents';

const SHOWN = 20;
const WAIT_MS = 250;
export const quantityText = (value) => formatNumber(value, { decimals: Number.isInteger(Number(value)) ? 0 : 3 });

// Search for an item by code or name. With `stock` (an issue) only what the warehouse holds is offered; otherwise the
// item list is searched on the server. `find` adds unit and usable quantity to what is listed.
export default function ItemPicker({ id, stock, find, stockKnown, disabled, invalid, describedBy, onChoose }) {
  const { t, locale } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const listId = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const [active, setActive] = useState(0);
  const box = useRef(null);
  const term = text.trim();

  useEffect(() => {
    if (stock || !open) return undefined;
    let live = true;
    setFound(null); setError(null);
    const timer = setTimeout(async () => {
      try {
        const body = await getJson(`/items?is_active=true&limit=${SHOWN}&offset=0${term ? `&search=${encodeURIComponent(term)}` : ''}`);
        if (live) setFound(body.data || []);
      } catch (e) { if (live) setError(e); }
    }, term ? WAIT_MS : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [stock, open, term]);

  const matches = (item) => !term || [item.code, item.name_en, item.name_ar].some((value) => String(value || '').toLowerCase().includes(term.toLowerCase()));
  const options = stock ? stock.filter(matches).sort((a, b) => (b.available > 0) - (a.available > 0)).slice(0, SHOWN) : found || [];
  const choose = (item) => { setOpen(false); setText(''); onChoose({ id: item.id, code: item.code, name_en: item.name_en, name_ar: item.name_ar, unit: item.unit }); };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') { setOpen(false); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true);
      if (options.length) setActive((at) => (at + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (event.key === 'Enter') {
      event.preventDefault(); // never sends the form from the search box
      if (open && options[active]) choose(options[active]);
    }
  };

  const available = (item) => (stock ? item.available : stockKnown ? find(item.id)?.available ?? 0 : null);
  const message = error ? refusalText(error, t) : !stock && found === null ? t('common.loading')
    : options.length === 0 ? D(stock && !term ? 'noStock' : 'noItems') : '';
  return (
    <div className="stock-picker" ref={box} onBlur={(event) => { if (!box.current?.contains(event.relatedTarget)) setOpen(false); }}>
      <input id={id} className="form-input" type="text" role="combobox" autoComplete="off" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined} aria-invalid={invalid || undefined} aria-describedby={describedBy}
        placeholder={D('searchItem')} value={text} disabled={disabled} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={onKeyDown}
        onChange={(event) => { setText(event.target.value); setActive(0); setOpen(true); }} />
      {open && (
        <div className="stock-options">
          {message && <p role={error ? 'alert' : 'status'}>{message}</p>}
          <ul id={listId} role="listbox" aria-label={D('item')}>
            {options.map((item, index) => {
              const usable = available(item);
              return (
                <li key={item.id} id={`${listId}-${index}`} role="option" aria-selected={index === active} tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}>
                  <bdi>{itemLabel(item, locale)}</bdi>
                  {usable != null && <small>{D('availableShort', { quantity: quantityText(usable), unit: item.unit || '' })}</small>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
