import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, ChevronRight, CircleCheck, Clock, Forward, Inbox } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { translateEnum } from '../../i18n/enums';
import { errorMessage } from '../../utils/errorMessage';
import { formatDate, localizedName } from '../../utils/formatters';
import { can, grantsKnown, mayLoad } from '../../utils/access';
import { canOpenProjectPage } from '../../utils/projectNav';
import ReasonDialog from '../../components/common/ReasonDialog';
import useReasonPrompt from '../../components/common/useReasonPrompt';
import { OPEN_GROUPS, QUIET_GROUPS } from './todo';
import { inAppPath, sendJson } from './api';
import { delegateSource } from './delegates';
import DelegateDialog from './DelegateDialog';
import TaskComments from './TaskComments';

const GROUPS = {
  overdue: { icon: AlertTriangle, label: 'overdue' },
  due_today: { icon: CalendarClock, label: 'dueToday' },
  due_soon: { icon: Clock, label: 'dueSoon' },
  awaiting_me: { icon: Inbox, label: 'awaitingMe' },
  delegated: { icon: Forward, label: 'delegated' },
  recently_completed: { icon: CircleCheck, label: 'recentlyCompleted' },
};
const PRIORITIES = ['critical', 'high', 'medium', 'low'];
const PRIORITY_BADGE = { critical: 'badge-danger', high: 'badge-warning' };
const isOpen = (item) => item.status === 'open' || item.status === 'in_progress';

// The grant each decision route asks for: an approval request its own verb, a workflow step the step permission.
function mayDecide(user, { path, kind }, decision) {
  if (!grantsKnown(user)) return true;
  return kind === 'request' ? can(user, 'approvals', decision) : can(user, path.split('/')[1], 'decide_step');
}

export default function TodoTab({ user, groups, approvalsOpen, onChanged, otherWork = false }) {
  const { t, locale } = useLocale();
  const [params] = useSearchParams();
  const [priority, setPriority] = useState('all');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [talking, setTalking] = useState(null); // the task whose comments are open
  const [delegating, setDelegating] = useState(null);
  const [notice, setNotice] = useState('');
  const { withReason, reasonDialog } = useReasonPrompt();
  const L = (key, values) => t(`actions.myActions.${key}`, values);

  const run = async (item, work) => {
    if (busy != null) return;
    setBusy(item.id); setError(null); setNotice('');
    try { await work(); await onChanged(); } catch (e) { setError(e); }
    finally { setRejecting(null); setBusy(null); }
  };
  const act = (item, action) => run(item, () => sendJson(`/actions/${item.id}/${action}`, 'POST'));
  const decide = (item, decision, comment) => run(item, () => withReason((extra) => {
    const { path, kind } = item.decision;
    return kind === 'request'
      ? sendJson(`${path}/${decision}`, 'PUT', { notes: extra.comment || comment || null })
      : sendJson(path, 'POST', { decision, ...(comment ? { comment } : {}), ...extra });
  }));

  const titleOf = (item) => (locale !== 'en' && item.entity_type ? `${translateEnum(t, 'entityType', item.entity_type)} #${item.source_id}` : item.title);
  // Where the record is: the link the API sends, else the request's detail window, else the project of a step that is
  // decided on its own screen.
  const linkOf = (item) => {
    const link = inAppPath(item.link);
    if (link) return { to: link, label: L('open') };
    const request = approvalsOpen && item.decision?.kind === 'request' && /^\/approvals\/(\d+)$/.exec(item.decision.path);
    if (request) return { to: `/my-actions?tab=approvals&item=${request[1]}`, label: L('open') };
    if (!item.decision && item.workflow_step_instance_id != null && item.project_id != null && isOpen(item)
      && (!grantsKnown(user) || canOpenProjectPage(user, item.project_id))) return { to: `/projects/${item.project_id}`, label: L('openProject') };
    return null;
  };

  // Answering one's own task has its own grant; `create` covers sessions stored before it existed.
  const mayAct = mayLoad(user, 'actions', 'respond') || mayLoad(user, 'actions', 'create');
  // Comments and delegation are judged on the task's own project; writing and delegating both need `create`.
  const mayOn = (item, action) => mayLoad(user, 'actions', action, item.project_id ?? null);
  // Only its holder hands a task over: the named person, or the role it waits for. Never an approval step.
  const canDelegate = (item, mine) => isOpen(item) && item.workflow_step_instance_id == null && mayOn(item, 'create')
    && (item.assigned_user_id != null ? mine : Number(item.delegated_to_user_id) !== Number(user?.id)) && delegateSource(user, item.project_id) != null;
  const row = (item) => {
    const link = linkOf(item);
    const open = isOpen(item);
    const project = item.project_id != null && (localizedName(item, locale, ['project_name']) || item.project_code || L('projectNumber', { id: item.project_id }));
    const mine = item.assigned_user_id && (user?.id == null || Number(item.assigned_user_id) === Number(user.id));
    const step = item.workflow_step_instance_id != null;
    const blocked = busy != null;
    return (
      <li key={item.id} className={`work-row${talking === item.id ? ' work-row-open' : ''}`} data-item-id={item.id} aria-busy={busy === item.id || undefined}>
        <div className="work-row-text">
          <div className="work-row-title">{link ? <Link to={link.to}>{titleOf(item)}</Link> : titleOf(item)}</div>
          <div className="work-row-meta">
            <span>{translateEnum(t, 'entityType', item.entity_type || item.source_type)}{item.source_id != null ? ` #${item.source_id}` : ''}</span>
            {project && <span><bdi>{project}</bdi></span>}
            <span>{item.due_date ? `${L('due')}: ${formatDate(item.due_date, locale)}` : L('noDue')}</span>
            {!open && <span>{translateEnum(t, 'status', item.status)}</span>}
            {item.delegated_to_user_id != null && Number(item.delegated_to_user_id) !== Number(item.assigned_user_id)
              && <span>{L('delegatedTo')} {item.delegated_to_name || `#${item.delegated_to_user_id}`}</span>}
          </div>
        </div>
        {item.priority && <span className={`badge ${PRIORITY_BADGE[item.priority] || 'badge-info'}`}>{translateEnum(t, 'priority', item.priority)}</span>}
        <div className="work-row-actions">
          {mayOn(item, 'view') && (
            <button type="button" className="btn" aria-expanded={talking === item.id} aria-controls={talking === item.id ? `task-comments-${item.id}` : undefined}
              onClick={() => setTalking(talking === item.id ? null : item.id)}>{L('comments')}</button>
          )}
          {canDelegate(item, mine) && <button type="button" className="btn" disabled={blocked} onClick={() => { setNotice(''); setDelegating(item); }}>{L('delegate')}</button>}
          {open && mayAct && mine && !item.acknowledged_at && (
            <button type="button" className="btn" disabled={blocked} onClick={() => act(item, 'acknowledge')}>{L('acknowledge')}</button>
          )}
          {link && <Link className="btn btn-outline" to={link.to}>{link.label}</Link>}
          {item.decision && mayDecide(user, item.decision, 'reject') && (
            <button type="button" className="btn btn-danger" disabled={blocked} onClick={() => setRejecting(item)}>{L('reject')}</button>
          )}
          {item.decision && mayDecide(user, item.decision, 'approve') && (
            <button type="button" className="btn btn-success" disabled={blocked} onClick={() => decide(item, 'approve')}>{L('approve')}</button>
          )}
          {!step && open && mayAct && (
            <button type="button" className="btn btn-success" disabled={blocked} onClick={() => act(item, 'complete')}>{L('complete')}</button>
          )}
        </div>
        {talking === item.id && <TaskComments id={`task-comments-${item.id}`} item={item} user={user} mayWrite={mayOn(item, 'create')} />}
      </li>
    );
  };

  const wanted = (key) => groups[key].filter((item) => priority === 'all' || item.priority === priority);
  const list = (items) => <ul className="work-list">{items.map(row)}</ul>;
  const heading = (key, count) => {
    const { icon: Icon, label } = GROUPS[key];
    return <><Icon size={16} aria-hidden="true" /><span>{L(label)}</span><span className="tab-count">{count}</span></>;
  };
  const open = OPEN_GROUPS.map((key) => [key, wanted(key)]).filter(([, items]) => items.length);
  const quiet = QUIET_GROUPS.map((key) => [key, wanted(key)]).filter(([, items]) => items.length);
  const linked = params.get('item');
  const anything = [...OPEN_GROUPS, ...QUIET_GROUPS].some((key) => groups[key].length);

  return (
    <>
      {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {anything && (
        <label className="work-filter">
          <span>{L('priority')}</span>
          <select className="form-select" value={priority} onChange={(event) => setPriority(event.target.value)}>
            <option value="all">{L('all')}</option>
            {PRIORITIES.map((value) => <option key={value} value={value}>{translateEnum(t, 'priority', value)}</option>)}
          </select>
        </label>
      )}
      {open.length === 0 && !otherWork && <div className="work-empty" role="status">{L(priority === 'all' ? 'empty' : 'noMatch')}</div>}
      {open.map(([key, items]) => (
        <section key={key} className={`work-group work-group-${key}`} aria-labelledby={`work-${key}`}>
          <h2 id={`work-${key}`}>{heading(key, items.length)}</h2>
          {list(items)}
        </section>
      ))}
      {quiet.map(([key, items]) => (
        <details key={key} className="work-group work-group-quiet" open={items.some((item) => String(item.id) === linked) || undefined}>
          <summary>{heading(key, items.length)}<ChevronRight size={16} className="work-group-arrow" aria-hidden="true" /></summary>
          {list(items)}
        </details>
      ))}
      <ReasonDialog open={Boolean(rejecting)} title={L('reject')} message={rejecting && titleOf(rejecting)} confirmLabel={L('reject')}
        reasonRequired busy={busy != null} onCancel={() => setRejecting(null)} onConfirm={(reason) => decide(rejecting, 'reject', reason)} />
      {reasonDialog}
      {delegating && <DelegateDialog item={delegating} title={titleOf(delegating)} user={user} source={delegateSource(user, delegating.project_id)} onCancel={() => setDelegating(null)}
        onDone={(name) => { setDelegating(null); setNotice(L('delegateDone', { name })); onChanged(); }} />}
    </>
  );
}
