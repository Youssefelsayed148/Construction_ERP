import React, { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { errorMessage } from '../../utils/errorMessage';
import { formatDateTime } from '../../utils/formatters';
import FormField from '../../components/common/FormField';
import { ErrorState, LoadingState } from '../../components/common/States';
import { getJson, sendJson } from './api';

// The conversation about one task; opened from its row in My Work.
export default function TaskComments({ id, item, user, mayWrite }) {
  const { t, locale } = useLocale();
  const L = (key) => t(`actions.myActions.${key}`);
  const [comments, setComments] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try { setComments((await getJson(`/actions/${item.id}/comments?limit=200`)).data || []); } catch (e) { setLoadError(e); }
  }, [item.id]);
  useEffect(() => { load(); }, [load]);

  const send = async (event) => {
    event.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true); setError(null);
    try {
      const { data } = await sendJson(`/actions/${item.id}/comments`, 'POST', { body: body.trim() });
      setComments((current) => [...(current || []), { author_name: user?.name, ...data }]);
      setBody('');
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  return (
    <div className="work-comments" id={id} role="group" aria-label={L('comments')}>
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={load} />}
      {!comments && !loadError && <LoadingState />}
      {comments?.length === 0 && <p className="work-comments-empty">{L('noComments')}</p>}
      {comments?.length > 0 && (
        <ul>
          {comments.map((comment) => (
            <li key={comment.id}>
              <div className="work-row-meta"><strong><bdi>{comment.author_name || L('unknownAuthor')}</bdi></strong><span>{formatDateTime(comment.created_at, locale)}</span></div>
              <p dir="auto">{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
      {mayWrite && comments && (
        <form onSubmit={send}>
          <FormField id={`${id}-new`} label={L('writeComment')} as="textarea" rows={2} maxLength={5000} dir="auto" value={body} disabled={busy} onChange={(event) => setBody(event.target.value)} />
          {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
          <button type="submit" className="btn btn-primary" disabled={busy || !body.trim()} aria-busy={busy || undefined}>{L('sendComment')}</button>
        </form>
      )}
    </div>
  );
}
