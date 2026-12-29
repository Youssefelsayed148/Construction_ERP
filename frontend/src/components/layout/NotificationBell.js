import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { apiJson, apiUrl } from '../../services/apiClient';
import { formatDateTime } from '../../utils/formatters';
import { useDismiss } from './useDismiss';

const REFRESH_MS = 60000;

export default function NotificationBell({ canMarkRead }) {
  const { t, locale } = useLocale();
  const navigate = useNavigate();
  const box = useRef(null);
  const trigger = useRef(null);
  const busy = useRef(false);
  const refused = useRef(false);
  const changes = useRef(0);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (busy.current || refused.current) return;
    busy.current = true;
    const before = changes.current;
    try {
      const { data } = await apiJson(apiUrl('/notifications?limit=10&offset=0'));
      // Something was marked read meanwhile: this answer is older than the screen.
      if (before === changes.current) { setRows(data?.data || []); setUnread(Number(data?.unread) || 0); }
      setError(null);
    } catch (failure) {
      if (failure.status === 403) refused.current = true;
      setError('navigation.topbar.notifications.error');
    } finally { busy.current = false; }
  }, []);

  // Every minute while somebody is looking and the device is online.
  useEffect(() => {
    let timer = null;
    const looking = () => document.visibilityState !== 'hidden' && navigator.onLine !== false;
    const sync = () => {
      clearInterval(timer); timer = null;
      if (looking()) { load(); timer = setInterval(load, REFRESH_MS); }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    const events = ['focus', 'online', 'offline'];
    events.forEach((name) => window.addEventListener(name, sync));
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
      events.forEach((name) => window.removeEventListener(name, sync));
    };
  }, [load]);

  const close = useCallback((refocus) => { setOpen(false); if (refocus) trigger.current?.focus(); }, []);
  useDismiss(box, open, close);

  const post = async (path) => {
    changes.current += 1;
    try { await apiJson(apiUrl(path), { method: 'POST' }); changes.current += 1; setError(null); return true; }
    catch { changes.current += 1; setError('navigation.topbar.notifications.markError'); return false; }
  };
  const openRow = async (row) => {
    if (row.link) { close(false); navigate(row.link); }
    if (row.status !== 'unread' || !canMarkRead) return;
    if (await post(`/notifications/${row.id}/read`)) {
      setRows((list) => list.map((item) => (item.id === row.id ? { ...item, status: 'read' } : item)));
      setUnread((count) => Math.max(0, count - 1));
    }
  };
  const readAll = async () => {
    if (await post('/notifications/read-all')) {
      setRows((list) => list.map((item) => ({ ...item, status: 'read' }))); setUnread(0);
    }
  };

  const label = unread ? t('navigation.topbar.notifications.openUnread', { count: unread }) : t('navigation.topbar.notifications.open');
  return (
    <div ref={box} className="topbar-item">
      <button ref={trigger} type="button" className="topbar-button" aria-haspopup="dialog" aria-expanded={open} aria-label={label}
        onClick={() => { if (!open) load(); setOpen(!open); }}>
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && <span className="topbar-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && <div className="topbar-panel" role="dialog" aria-label={t('navigation.topbar.notifications.title')}>
        <div className="topbar-panel-head">
          <strong>{t('navigation.topbar.notifications.title')}</strong>
          {canMarkRead && unread > 0 && <button type="button" className="btn btn-outline" onClick={readAll}>{t('navigation.topbar.notifications.readAll')}</button>}
        </div>
        {error && <div className="topbar-note" role="alert">{t(error)}</div>}
        {!rows && !error && <div className="topbar-note" role="status">{t('navigation.topbar.notifications.loading')}</div>}
        {rows && !rows.length && <div className="topbar-note">{t('navigation.topbar.notifications.empty')}</div>}
        {(rows || []).map((row) => {
          const content = <><bdi>{row.title}</bdi>{row.body && <small><bdi>{row.body}</bdi></small>}<small>{formatDateTime(row.created_at, locale)}</small>
            {row.status === 'unread' && <span className="topbar-hidden">{t('navigation.topbar.notifications.unread')}</span>}</>;
          const className = `topbar-option${row.status === 'unread' ? ' is-unread' : ''}`;
          return row.link || (row.status === 'unread' && canMarkRead)
            ? <button type="button" key={row.id} className={className} onClick={() => openRow(row)}>{content}</button>
            : <div key={row.id} className={`${className} is-static`}>{content}</div>;
        })}
        <Link className="topbar-all" to="/my-actions?tab=notifications" onClick={() => close(false)}>{t('navigation.topbar.notifications.all')}</Link>
      </div>}
    </div>
  );
}
