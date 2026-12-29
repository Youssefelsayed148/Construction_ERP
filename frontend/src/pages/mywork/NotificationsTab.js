import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { formatDateTime } from '../../utils/formatters';
import LoadMore from '../../components/common/LoadMore';
import { inAppPath } from './api';

export default function NotificationsTab({ list, mayMark, busy, loadingMore, onRead, onReadAll, onLoadMore }) {
  const { t, locale } = useLocale();
  const L = (key) => t(`actions.myActions.${key}`);
  if (list.rows.length === 0) return <div className="work-empty" role="status">{L('noNotifs')}</div>;
  return (
    <>
      {mayMark && list.unread > 0 && (
        <div className="work-toolbar">
          <button type="button" className="btn btn-outline" disabled={busy} onClick={onReadAll}><CheckCheck size={16} aria-hidden="true" />{L('markAllRead')}</button>
        </div>
      )}
      <ul className="work-list">
        {list.rows.map((item) => {
          const unread = item.status === 'unread';
          const link = inAppPath(item.link);
          const read = () => { if (unread && mayMark) onRead(item.id); };
          return (
            <li key={item.id} className={`work-row${unread ? ' work-row-unread' : ''}`} data-item-id={item.id}>
              <div className="work-row-text">
                <div className="work-row-title">
                  {unread && <span className="work-dot" role="img" aria-label={L('unread')} />}
                  {link ? <Link to={link} onClick={read}>{item.title}</Link> : item.title}
                </div>
                {item.body && <div className="work-row-body">{item.body}</div>}
                <div className="work-row-meta"><span>{formatDateTime(item.created_at, locale)}</span></div>
              </div>
              {unread && mayMark && (
                <div className="work-row-actions"><button type="button" className="btn" disabled={busy} onClick={read}>{L('markRead')}</button></div>
              )}
            </li>
          );
        })}
      </ul>
      <LoadMore loadedCount={list.rows.length} totalCount={list.total} loading={loadingMore} t={t} onLoadMore={onLoadMore} />
    </>
  );
}
