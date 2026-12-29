import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bell, ClipboardList, History, Inbox, ListChecks } from 'lucide-react';
import { useLocale } from '../hooks/useLocale';
import { useUrlTab } from '../hooks/useUrlTab';
import { useSessionUser } from '../store/AuthContext';
import { errorMessage } from '../utils/errorMessage';
import { mayLoad } from '../utils/access';
import TabBar from '../components/common/TabBar';
import { ErrorState, LoadingState } from '../components/common/States';
import { ApprovalsSection, approvalViews } from './Approvals';
import ShortcutBar from './mywork/ShortcutBar';
import TodoTab from './mywork/TodoTab';
import QuantitiesWaiting from './mywork/QuantitiesWaiting';
import NotificationsTab from './mywork/NotificationsTab';
import { groupTodo, openCount } from './mywork/todo';
import { getJson, sendJson } from './mywork/api';
import '../styles/mywork.css';

const NOTIFICATIONS_PAGE = 50;
const APPROVAL_VIEW = { approvals: 'pending', requests: 'mine', audit: 'audit' };

class ActionsBoundary extends React.Component {
  state = { failed: false, attempt: 0 };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <div className="page-container" role="alert">
      <h1>{this.props.t('actions.myActions.title')}</h1>
      <p>{this.props.t('actions.system.displayFailed')}</p>
      <button className="btn btn-primary" onClick={() => this.setState(state => ({ failed: false, attempt: state.attempt + 1 }))}>
        {this.props.t('actions.system.retry')}
      </button>
    </div>;
    return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
  }
}

// My Work, the start page: tasks, approvals and notifications in one place.
export default function MyActions() {
  const { t } = useLocale();
  return <ActionsBoundary t={t}><MyWork /></ActionsBoundary>;
}

function MyWork() {
  const { t } = useLocale();
  const user = useSessionUser();
  const [params, setParams] = useSearchParams();

  // Each tab needs the grant of the API behind it; nothing is requested without it.
  const views = approvalViews(user);
  const mayTodo = mayLoad(user, 'actions');
  const mayNotifications = mayLoad(user, 'notifications');
  const keys = [mayTodo && 'todo', views.pending && 'approvals', views.mine && 'requests', mayNotifications && 'notifications', views.audit && 'audit'].filter(Boolean);
  const [tab, setTab] = useUrlTab(keys, keys[0]);

  const [todo, setTodo] = useState({ buckets: null, error: null });
  const [notes, setNotes] = useState({ list: null, error: null });
  const [pendingCount, setPendingCount] = useState(0);
  const [quantities, setQuantities] = useState(0);
  const [marking, setMarking] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const shownNotes = useRef(0); shownNotes.current = notes.list?.rows.length || 0;

  const loadTodo = useCallback(async () => {
    if (!mayTodo) return;
    try { const body = await getJson('/actions/my'); setTodo({ buckets: body.buckets || {}, error: null }); }
    catch (error) { setTodo((current) => ({ ...current, error })); }
  }, [mayTodo]);

  const loadNotes = useCallback(async () => {
    if (!mayNotifications) return;
    try {
      const body = await getJson(`/notifications?limit=${NOTIFICATIONS_PAGE}&offset=0`);
      const rows = body.data || [];
      setNotes({ list: { rows, total: body.totalCount ?? null, unread: body.unread ?? rows.filter((row) => row.status === 'unread').length }, error: null });
    } catch (error) { setNotes((current) => ({ ...current, error })); }
  }, [mayNotifications]);

  // The open approvals tab reports its own count; the other tabs ask for the number alone.
  const countPending = useCallback(async () => {
    if (!views.pending || tab === 'approvals') return;
    try { const body = await getJson('/approvals/pending?limit=1&offset=0'); setPendingCount(body.totalCount ?? body.count ?? 0); }
    catch { /* the tab itself shows the problem */ }
  }, [views.pending, tab]);

  useEffect(() => { loadTodo(); }, [loadTodo, tab]);
  useEffect(() => { loadNotes(); }, [loadNotes]);
  useEffect(() => { countPending(); }, [countPending]);

  const loadMoreNotes = async () => {
    setLoadingMore(true);
    try {
      const body = await getJson(`/notifications?limit=${NOTIFICATIONS_PAGE}&offset=${shownNotes.current}`);
      setNotes((current) => ({ list: { ...current.list, rows: [...current.list.rows, ...(body.data || [])], total: body.totalCount ?? null }, error: null }));
    } catch (error) { setNotes((current) => ({ ...current, error })); }
    finally { setLoadingMore(false); }
  };

  const markRead = async (id) => {
    try {
      await sendJson(`/notifications/${id}/read`, 'POST');
      setNotes((current) => ({ error: null, list: { ...current.list, unread: Math.max(0, current.list.unread - 1),
        rows: current.list.rows.map((row) => (row.id === id ? { ...row, status: 'read' } : row)) } }));
    } catch (error) { setNotes((current) => ({ ...current, error })); }
  };
  const markAllRead = async () => {
    setMarking(true);
    try {
      await sendJson('/notifications/read-all', 'POST');
      setNotes((current) => ({ error: null, list: { ...current.list, unread: 0, rows: current.list.rows.map((row) => ({ ...row, status: 'read' })) } }));
    } catch (error) { setNotes((current) => ({ ...current, error })); }
    finally { setMarking(false); }
  };

  const closeLinked = useCallback(() => setParams((current) => {
    const next = new URLSearchParams(current); next.delete('item'); return next;
  }, { replace: true }), [setParams]);

  const groups = useMemo(() => groupTodo(todo.buckets || {}), [todo.buckets]);
  const tabs = {
    todo: { icon: ListChecks, label: t('actions.myActions.todo'), count: openCount(groups) },
    approvals: { icon: Inbox, label: t('actions.myActions.approvals'), count: pendingCount },
    requests: { icon: ClipboardList, label: t('approvals.system.myRequests') },
    notifications: { icon: Bell, label: t('actions.myActions.notifications'), count: notes.list?.unread || 0 },
    audit: { icon: History, label: t('approvals.system.auditLog'), more: true },
  };

  const problem = tab === 'todo' ? todo.error : tab === 'notifications' ? notes.error : null;
  const reload = tab === 'todo' ? loadTodo : loadNotes;
  const waiting = !problem && ((tab === 'todo' && !todo.buckets) || (tab === 'notifications' && !notes.list));

  return (
    <div className="page-container mywork">
      <div className="page-header"><h1>{t('actions.myActions.title')}</h1></div>
      <ShortcutBar user={user} />
      <TabBar items={keys.map((key) => ({ key, ...tabs[key] }))} active={tab} onSelect={setTab} label={t('actions.myActions.title')} />

      {problem && <ErrorState message={errorMessage(problem, t)} onRetry={reload} />}
      {waiting && <LoadingState />}
      {tab === 'todo' && <QuantitiesWaiting user={user} onCount={setQuantities} />}
      {tab === 'todo' && todo.buckets && (
        <TodoTab otherWork={quantities > 0} user={user} groups={groups} approvalsOpen={views.pending} onChanged={() => Promise.all([loadTodo(), countPending()])} />
      )}
      {APPROVAL_VIEW[tab] && (
        <ApprovalsSection key={tab} view={APPROVAL_VIEW[tab]} linkedId={params.get('item')} onLinkedClose={closeLinked}
          onCount={tab === 'approvals' ? setPendingCount : undefined} />
      )}
      {tab === 'notifications' && notes.list && (
        <NotificationsTab list={notes.list} mayMark={mayLoad(user, 'notifications', 'edit')} busy={marking} loadingMore={loadingMore}
          onRead={markRead} onReadAll={markAllRead} onLoadMore={loadMoreNotes} />
      )}
    </div>
  );
}
