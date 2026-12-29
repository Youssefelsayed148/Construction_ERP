import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { apiJson, apiUrl } from '../../services/apiClient';
import { useDismiss } from './useDismiss';

const MIN = 2;
const DEBOUNCE_MS = 250;
const NOTHING = { status: 'idle', rows: [] };
const isTyping = (element) => Boolean(element?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));

export default function GlobalSearch({ expanded, onExpand }) {
  const { t, locale } = useLocale();
  const navigate = useNavigate();
  const id = useId();
  const box = useRef(null);
  const input = useRef(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState(NOTHING);
  const [active, setActive] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  const term = text.trim();

  // One request per pause in typing; the answer to an older text is dropped.
  useEffect(() => {
    setActive(0);
    if (term.length < MIN) { setAnswer(NOTHING); return undefined; }
    setAnswer({ status: 'loading', rows: [] });
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const { data } = await apiJson(apiUrl(`/search?q=${encodeURIComponent(term)}&locale=${locale}`), { signal: controller.signal });
        if (current) setAnswer({ status: 'ready', rows: (data?.data || []).filter((row) => row.link) });
      } catch { if (current) setAnswer({ status: 'error', rows: [] }); }
    }, DEBOUNCE_MS);
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [term, locale]);

  // Ctrl+K anywhere, or / outside a text field. An open dialog keeps the keyboard.
  useEffect(() => {
    const onKey = (event) => {
      const combo = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyK';
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target);
      if ((!combo && !slash) || document.querySelector('.modal-overlay, [aria-modal="true"]')) return;
      event.preventDefault();
      onExpand(true); setFocusRequest((n) => n + 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onExpand]);
  useEffect(() => { if (focusRequest) { input.current?.focus(); input.current?.select(); } }, [focusRequest]);

  const close = useCallback(() => { setOpen(false); onExpand(false); }, [onExpand]);
  useDismiss(box, open || expanded, close);
  useEffect(() => { document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' }); }, [id, active]);

  const go = (row) => { close(); setText(''); input.current?.blur(); navigate(row.link); };
  const onKeyDown = (event) => {
    if (event.nativeEvent.isComposing) return;
    const count = answer.rows.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setOpen(true);
      if (count) setActive((n) => (n + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
    } else if (event.key === 'Enter' && open && answer.rows[active]) { event.preventDefault(); go(answer.rows[active]); }
  };

  const showing = open && term.length >= MIN;
  const groups = [];
  answer.rows.forEach((row, index) => {
    const last = groups[groups.length - 1];
    if (last?.type === row.type) last.rows.push({ row, index }); else groups.push({ type: row.type, rows: [{ row, index }] });
  });
  const message = { loading: 'navigation.topbar.search.loading', error: 'navigation.topbar.search.error' }[answer.status] || (groups.length ? null : 'navigation.topbar.search.empty');

  return (
    <div ref={box} className={`topbar-search${expanded ? ' is-expanded' : ''}`} role="search">
      <button type="button" className="topbar-button topbar-search-open" aria-label={t('navigation.topbar.search.open')}
        onClick={() => { onExpand(true); setFocusRequest((n) => n + 1); }}><Search size={20} aria-hidden="true" /></button>
      <div className="topbar-search-field">
        <Search size={18} aria-hidden="true" />
        <input ref={input} type="text" role="combobox" autoComplete="off" spellCheck="false" enterKeyHint="go" maxLength={100}
          aria-label={t('navigation.topbar.search.label')} placeholder={t('navigation.topbar.search.placeholder')} aria-keyshortcuts="Control+K /"
          aria-autocomplete="list" aria-expanded={showing} aria-controls={`${id}-list`}
          aria-activedescendant={showing && answer.rows[active] ? `${id}-${active}` : undefined}
          value={text} onChange={(event) => { setText(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown} />
        <button type="button" className="topbar-button topbar-search-close" aria-label={t('navigation.topbar.search.close')} onClick={() => { setText(''); close(); }}><X size={20} aria-hidden="true" /></button>
      </div>
      {showing && <div className="topbar-panel topbar-search-panel">
        <div role="status" className={message ? 'topbar-note' : undefined}>{message && t(message)}</div>
        <div role="listbox" id={`${id}-list`} aria-label={t('navigation.topbar.search.results')}>
          {groups.map(({ type, rows }) => (
            <div key={type} role="group" aria-labelledby={`${id}-${type}`}>
              <div id={`${id}-${type}`} className="topbar-group">{t(`navigation.topbar.search.types.${type}`)}</div>
              {rows.map(({ row, index }) => (
                // The focus stays in the text field, so the press must not move it.
                <div key={row.id} id={`${id}-${index}`} role="option" aria-selected={index === active} tabIndex={-1}
                  className="topbar-option" onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setActive(index)} onClick={() => go(row)}>
                  <bdi>{row.title}</bdi>{row.subtitle && row.subtitle !== row.title && <small><bdi>{row.subtitle}</bdi></small>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>}
    </div>
  );
}
