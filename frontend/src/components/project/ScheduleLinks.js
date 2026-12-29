import React, { useCallback, useEffect, useState } from 'react';
import { Link2, Plus, Trash2 } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { apiUrl } from '../../services/apiClient';
import { errorMessage } from '../../utils/errorMessage';
import { formatDate, formatNumber, formatPercent, localizedName } from '../../utils/formatters';
import { projectCan } from '../../utils/projectActions';
import ConfirmDialog from '../common/ConfirmDialog';
import FormActions from '../common/FormActions';
import FormField from '../common/FormField';
import LoadMore from '../common/LoadMore';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import ActivitySelect, { activityName } from './ActivitySelect';
import { projectApi } from './projectApi';

const LINK_TYPES = ['FS', 'SS', 'FF', 'SF'];
const PAGE = 200;

// The order of the work: which activity waits for which, and which activity a milestone follows.
export default function ScheduleLinks({ projectId }) {
  return <><ActivityLinks projectId={projectId} /><MilestoneLinks projectId={projectId} /></>;
}

// A list that is read page by page.
function usePages(path) {
  const [{ rows, total }, setState] = useState({ rows: null, total: null });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (offset = 0) => {
    setError(null); setLoading(true);
    try {
      const { data, totalCount } = await projectApi(apiUrl(`${path}&limit=${PAGE}&offset=${offset}`));
      setState((current) => ({ rows: offset ? [...current.rows, ...(data || [])] : data || [], total: totalCount ?? null }));
    } catch (failure) { setError(failure); } finally { setLoading(false); }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { rows, total, error, loading, load };
}

function ActivityLinks({ projectId }) {
  const { t } = useLocale();
  const can = projectCan(projectId);
  const mayRemove = can('DELETE /schedule/relationships/:id');
  const { rows, total, error, loading, load } = usePages(`/schedule/relationships?project_id=${projectId}`);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState(null);
  const [notice, setNotice] = useState('');
  const nameOf = (row, end) => activityName(row[`${end}_code`], row[`${end}_name`]);

  const remove = async () => {
    const { id } = removing;
    setRemoving(null); setBusy(true); setRemoveError(null); setNotice('');
    try {
      await projectApi(apiUrl(`/schedule/relationships/${id}`), { method: 'DELETE' });
      setNotice(t('schedule.links.removed'));
      await load();
    } catch (failure) { setRemoveError(failure); } finally { setBusy(false); }
  };

  return (
    <section className="card" aria-labelledby="schedule-links-title" style={{ marginBlockEnd: 16 }}>
      <div className="card-header">
        <h3 className="card-title" id="schedule-links-title">{t('schedule.links.title')}</h3>
        {can('POST /schedule/relationships') && !adding && <button type="button" className="btn btn-primary" onClick={() => { setNotice(''); setAdding(true); }}>
          <Plus size={16} aria-hidden="true" /> {t('schedule.links.add')}</button>}
      </div>
      <p className="form-hint">{t('schedule.links.help')}</p>
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {removeError && <p className="alert alert-danger" role="alert">{errorMessage(removeError, t)}</p>}
      {adding && <LinkForm projectId={projectId} onCancel={() => setAdding(false)}
        onSaved={async () => { setAdding(false); setNotice(t('schedule.links.saved')); await load(); }} />}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={() => load()} />}
      {!rows && !error && <LoadingState />}
      {rows && !rows.length && !error && <EmptyState message={t('schedule.links.noLinks')} />}
      {rows?.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
        <thead><tr role="row">
          <th role="columnheader">{t('schedule.links.predecessor')}</th><th role="columnheader">{t('schedule.links.successor')}</th>
          <th role="columnheader">{t('schedule.links.type')}</th><th role="columnheader">{t('schedule.links.lag')}</th>
          {mayRemove && <th role="columnheader">{t('common.actions')}</th>}
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} role="row" data-item-id={row.id}>
          <td role="cell" data-label={t('schedule.links.predecessor')}><bdi>{nameOf(row, 'predecessor')}</bdi></td>
          <td role="cell" data-label={t('schedule.links.successor')}><bdi>{nameOf(row, 'successor')}</bdi></td>
          <td role="cell" data-label={t('schedule.links.type')}>{t(`schedule.links.types.${row.relationship_type}`)}</td>
          <td role="cell" data-label={t('schedule.links.lag')}><bdi>{formatNumber(row.lag_days || 0)}</bdi></td>
          {mayRemove && <td role="cell" className="cell-actions"><button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setRemoving(row)}>
            <Trash2 size={14} aria-hidden="true" /> {t('schedule.links.remove')}</button></td>}
        </tr>)}</tbody>
      </table></div>}
      {rows && <LoadMore loadedCount={rows.length} totalCount={total} loading={loading} t={t} onLoadMore={() => load(rows.length)} />}
      <ConfirmDialog open={Boolean(removing)} destructive title={t('schedule.links.removeTitle')} confirmLabel={t('schedule.links.remove')}
        message={removing ? t('schedule.links.removeMessage', { predecessor: nameOf(removing, 'predecessor'), successor: nameOf(removing, 'successor') }) : ''}
        onConfirm={remove} onCancel={() => setRemoving(null)} />
    </section>
  );
}

function LinkForm({ projectId, onCancel, onSaved }) {
  const { t } = useLocale();
  const { values, errors, submitError, saving, change, submit } = useManagedForm({
    initialValues: { predecessor_id: '', successor_id: '', relationship_type: 'FS', lag_days: '0' },
    rules: { predecessor_id: { required: true }, successor_id: { required: true }, lag_days: { required: true, pattern: /^-?\d{1,4}$/ } },
    onSubmit: async (form) => {
      await projectApi(apiUrl('/schedule/relationships'), { method: 'POST', body: JSON.stringify({
        project_id: Number(projectId), predecessor_id: Number(form.predecessor_id), successor_id: Number(form.successor_id),
        relationship_type: form.relationship_type, lag_days: Number(form.lag_days),
      }) });
      await onSaved();
    },
  });
  const pick = (name, label, otherEnd) => <ActivitySelect id={`link-${name}`} projectId={projectId} required label={label} value={values[name]} error={errors[name]}
    onChange={(value) => change(name, value)} keep={(row) => String(row.id) !== String(values[otherEnd])} />;
  return (
    <form onSubmit={submit} noValidate>
      <div className="responsive-grid responsive-grid--two" style={{ columnGap: 12 }}>
        {pick('predecessor_id', t('schedule.links.predecessor'), 'successor_id')}
        {pick('successor_id', t('schedule.links.successor'), 'predecessor_id')}
        <FormField id="link-type" as="select" label={t('schedule.links.type')} value={values.relationship_type} onChange={(event) => change('relationship_type', event.target.value)}>
          {LINK_TYPES.map((type) => <option key={type} value={type}>{t(`schedule.links.types.${type}`)}</option>)}
        </FormField>
        <FormField id="link-lag" type="number" step="1" required label={t('schedule.links.lag')} hint={t('schedule.links.lagHint')} value={values.lag_days} error={errors.lag_days}
          onChange={(event) => change('lag_days', event.target.value)} />
      </div>
      <FormActions saving={saving} error={submitError} onCancel={onCancel} />
    </form>
  );
}

function MilestoneLinks({ projectId }) {
  const { t, locale } = useLocale();
  const mayLink = projectCan(projectId)('POST /schedule/schedule/milestones/:id/link');
  const { rows, total, error, loading, load } = usePages(`/schedule/schedule/milestones?project_id=${projectId}`);
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [notice, setNotice] = useState('');
  const titleOf = (row) => localizedName(row, locale, ['title']);

  const save = async (milestone, activityId) => {
    setBusy(true); setSaveError(null); setNotice('');
    try {
      await projectApi(apiUrl(`/schedule/schedule/milestones/${milestone.id}/link`), { method: 'POST', body: JSON.stringify({ schedule_activity_id: activityId }) });
      setEditing(null);
      setNotice(t(activityId ? 'schedule.links.saved' : 'schedule.links.removed'));
      await load();
    } catch (failure) { setSaveError(failure); } finally { setBusy(false); }
  };
  const edit = (row) => { setNotice(''); setSaveError(null); setChoice(row.schedule_activity_id ? String(row.schedule_activity_id) : ''); setEditing(row); };

  return (
    <section className="card" aria-labelledby="schedule-milestones-title">
      <div className="card-header"><h3 className="card-title" id="schedule-milestones-title">{t('schedule.links.milestones')}</h3></div>
      <p className="form-hint">{t('schedule.links.milestonesHelp')}</p>
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {saveError && <p className="alert alert-danger" role="alert">{errorMessage(saveError, t)}</p>}
      {editing && <form key={editing.id} onSubmit={(event) => { event.preventDefault(); if (choice) save(editing, Number(choice)); }}>
        <ActivitySelect id="milestone-activity" projectId={projectId} required label={t('schedule.links.activityOf', { milestone: titleOf(editing) })} value={choice} onChange={setChoice} />
        <div className="form-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => setEditing(null)}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !choice}>{t('common.save')}</button>
        </div>
      </form>}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={() => load()} />}
      {!rows && !error && <LoadingState />}
      {rows && !rows.length && !error && <EmptyState message={t('schedule.links.noMilestones')} />}
      {rows?.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
        <thead><tr role="row">
          <th role="columnheader">{t('schedule.system.milestone')}</th><th role="columnheader">{t('schedule.links.targetDate')}</th>
          <th role="columnheader">{t('schedule.links.linkedActivity')}</th><th role="columnheader">{t('schedule.system.plannedFinish')}</th>
          <th role="columnheader">{t('schedule.percentComplete')}</th>{mayLink && <th role="columnheader">{t('common.actions')}</th>}
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} role="row" data-item-id={row.id}>
          <td role="cell" className="cell-title"><bdi>{titleOf(row)}</bdi></td>
          <td role="cell" data-label={t('schedule.links.targetDate')}>{formatDate(row.target_date)}</td>
          <td role="cell" data-label={t('schedule.links.linkedActivity')}>{row.schedule_activity_id ? <bdi>{activityName(row.activity_code, row.activity_name)}</bdi> : t('schedule.links.notLinked')}</td>
          <td role="cell" data-label={t('schedule.system.plannedFinish')}>{formatDate(row.activity_planned_finish)}</td>
          <td role="cell" data-label={t('schedule.percentComplete')}>{row.schedule_activity_id ? formatPercent(row.activity_percent_complete) : '-'}</td>
          {mayLink && <td role="cell" className="cell-actions"><div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => edit(row)}><Link2 size={14} aria-hidden="true" /> {t(row.schedule_activity_id ? 'schedule.links.change' : 'schedule.links.linkActivity')}</button>
            {row.schedule_activity_id && <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setRemoving(row)}><Trash2 size={14} aria-hidden="true" /> {t('schedule.links.remove')}</button>}
          </div></td>}
        </tr>)}</tbody>
      </table></div>}
      {rows && <LoadMore loadedCount={rows.length} totalCount={total} loading={loading} t={t} onLoadMore={() => load(rows.length)} />}
      <ConfirmDialog open={Boolean(removing)} destructive title={t('schedule.links.removeTitle')} confirmLabel={t('schedule.links.remove')}
        message={removing ? t('schedule.links.removeMilestone', { milestone: titleOf(removing) }) : ''}
        onConfirm={() => { const row = removing; setRemoving(null); save(row, null); }} onCancel={() => setRemoving(null)} />
    </section>
  );
}
