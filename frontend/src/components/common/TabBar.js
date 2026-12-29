import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';

// One row of tabs. items: [{ key, label, icon, count, more, to }]; tabs marked `more` wait under a "More" button, and the
// open one is always shown in the row. Items with an address (`to`) are links in a <nav>; without one they are tabs.
export default function TabBar({ items, active, onSelect, label }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const more = useRef(null);
  const list = useRef(null);
  const links = items.some((item) => item.to);
  const shown = items.filter((item) => !item.more || item.key === active);
  const rest = items.filter((item) => item.more && item.key !== active);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.key === 'Escape') more.current?.querySelector('button').focus();
      if (event.key === 'Escape' || (event.type === 'pointerdown' && !more.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  // On a narrow screen the row scrolls sideways: keep the open entry in sight.
  useEffect(() => {
    if (links) list.current?.querySelector('.active')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [links, active]);

  const onKeyDown = (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const rtl = document.documentElement.dir === 'rtl';
    const step = (event.key === 'ArrowRight') !== rtl ? 1 : -1;
    const at = shown.findIndex((item) => item.key === active);
    const next = (at + step + shown.length) % shown.length;
    event.preventDefault();
    onSelect(shown[next].key);
    list.current?.querySelectorAll('[role="tab"]')[next]?.focus();
  };

  const content = (item) => (<>
    {item.icon && <item.icon size={15} aria-hidden="true" />}
    <span>{item.label}</span>
    {item.count > 0 && <span className="tab-count">{item.count}</span>}
  </>);
  const tabClass = (item) => `tab-bar-tab${item.key === active ? ' active' : ''}`;
  const Bar = links ? 'nav' : 'div';

  return (
    <Bar className="tab-bar" aria-label={links ? label : undefined}>
      {links ? (
        <div className="tab-bar-list" ref={list}>
          {shown.map((item) => (
            <Link key={item.key} to={item.to} className={tabClass(item)} aria-current={item.key === active ? 'page' : undefined}>{content(item)}</Link>
          ))}
        </div>
      ) : (
        <div className="tab-bar-list" role="tablist" aria-label={label} ref={list} onKeyDown={onKeyDown}>
          {shown.map((item) => (
            <button key={item.key} type="button" role="tab" aria-selected={item.key === active} tabIndex={item.key === active ? 0 : -1}
              className={tabClass(item)} onClick={() => onSelect(item.key)}>
              {content(item)}
            </button>
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <div className="tab-bar-more" ref={more}>
          <button type="button" className="tab-bar-tab" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <span>{t('common.more')}</span><ChevronDown size={15} aria-hidden="true" />
          </button>
          {open && (
            <div className="tab-bar-menu">
              {rest.map((item) => (item.to
                ? <Link key={item.key} to={item.to} onClick={() => setOpen(false)}>{content(item)}</Link>
                : <button key={item.key} type="button" onClick={() => { setOpen(false); onSelect(item.key); }}>{content(item)}</button>
              ))}
            </div>
          )}
        </div>
      )}
    </Bar>
  );
}
