import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, X } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { apiUrl } from '../../services/apiClient';
import { errorMessage } from '../../utils/errorMessage';
import { formatDate } from '../../utils/formatters';
import { projectCan } from '../../utils/projectActions';
import FormActions from '../common/FormActions';
import FormField from '../common/FormField';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import { projectApi } from './projectApi';
import { DAY_ORDER, weekdayName } from './ProjectCalendars';

// Working calendars that a schedule activity can name. The project's own days off are kept in ProjectCalendars.
export default function ScheduleCalendars({ projectId }) {
  const { t } = useLocale();
  const mayAdd = projectCan(projectId)('POST /schedule/calendars');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try { setRows((await projectApi(apiUrl(`/schedule/calendars?project_id=${projectId}&limit=1000`))).data || []); } catch (failure) { setError(failure); }
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  const daysOf = (days) => DAY_ORDER.filter((day) => (days || []).map(Number).includes(day)).map((day) => weekdayName(t, day)).join(', ');
  return (
    <section className="card" aria-labelledby="schedule-calendars-title">
      <div className="card-header">
        <h3 className="card-title" id="schedule-calendars-title">{t('schedule.calendars.title')}</h3>
        {mayAdd && !adding && <button type="button" className="btn btn-primary" onClick={() => { setNotice(''); setAdding(true); }}><Plus size={16} aria-hidden="true" /> {t('schedule.calendars.add')}</button>}
      </div>
      <p className="form-hint">{t('schedule.calendars.help')} <Link to={`/projects/${projectId}`}>{t('schedule.calendars.projectCalendars')}</Link></p>
      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {adding && <CalendarForm projectId={projectId} onCancel={() => setAdding(false)} onSaved={async () => { setAdding(false); setNotice(t('schedule.calendars.saved')); await load(); }} />}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={load} />}
      {!rows && !error && <LoadingState />}
      {rows && !rows.length && !error && <EmptyState message={t('schedule.calendars.noCalendars')} />}
      {rows?.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
        <thead><tr role="row"><th role="columnheader">{t('common.name')}</th><th role="columnheader">{t('schedule.calendars.workDays')}</th><th role="columnheader">{t('schedule.calendars.specialDays')}</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} role="row" data-item-id={row.id}>
          <td role="cell" className="cell-title"><bdi>{row.name}</bdi>{row.is_default && <> <span className="badge badge-success">{t('projects.calendar.defaultBadge')}</span></>}</td>
          <td role="cell" data-label={t('schedule.calendars.workDays')}>{daysOf(row.work_days)}</td>
          <td role="cell" data-label={t('schedule.calendars.specialDays')}>{!row.exceptions?.length ? '-' : row.exceptions.map((day) => <div key={day.date}>
            {formatDate(day.date)} · {t(day.is_workday ? 'schedule.calendars.working' : 'schedule.calendars.off')}{day.note && <> · <bdi>{day.note}</bdi></>}</div>)}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  );
}

function CalendarForm({ projectId, onCancel, onSaved }) {
  const { t } = useLocale();
  const { values, errors, submitError, saving, change, submit } = useManagedForm({
    // The weekly days off of a new project calendar are Friday and Saturday.
    initialValues: { name: '', is_default: false, work_days: [0, 1, 2, 3, 4], exceptions: [] },
    rules: { name: { required: true, maxLength: 150 }, work_days: { required: true } },
    onSubmit: async (form) => {
      await projectApi(apiUrl('/schedule/calendars'), { method: 'POST', body: JSON.stringify({ project_id: Number(projectId), ...form, name: form.name.trim(), exceptions: form.exceptions.filter((day) => day.date) }) });
      await onSaved();
    },
  });
  const toggle = (day) => change('work_days', values.work_days.includes(day) ? values.work_days.filter((other) => other !== day) : [...values.work_days, day].sort());
  const setDay = (index, field, value) => change('exceptions', values.exceptions.map((day, at) => (at === index ? { ...day, [field]: value } : day)));
  return (
    <form onSubmit={submit} noValidate>
      <FormField id="calendar-name" label={t('common.name')} required maxLength={150} value={values.name} error={errors.name} onChange={(event) => change('name', event.target.value)} />
      <fieldset className="form-group" style={{ border: 0, padding: 0 }}>
        <legend className="form-label">{t('schedule.calendars.workDays')} *</legend>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {DAY_ORDER.map((day) => <label key={day} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={values.work_days.includes(day)} onChange={() => toggle(day)} /> {weekdayName(t, day)}</label>)}
        </div>
        {errors.work_days && <div className="form-error" role="alert">{t('schedule.calendars.oneDay')}</div>}
      </fieldset>
      <fieldset className="form-group" style={{ border: 0, padding: 0 }}>
        <legend className="form-label">{t('schedule.calendars.specialDays')}</legend>
        {values.exceptions.map((day, index) => <div key={index} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBlockEnd: 8, alignItems: 'center' }}>
          <input type="date" required className="form-input" style={{ flex: '1 1 140px' }} aria-label={t('common.date')} value={day.date} onChange={(event) => setDay(index, 'date', event.target.value)} />
          <select className="form-select" style={{ flex: '1 1 120px' }} aria-label={t('common.type')} value={day.is_workday ? 'working' : 'off'} onChange={(event) => setDay(index, 'is_workday', event.target.value === 'working')}>
            <option value="off">{t('schedule.calendars.off')}</option><option value="working">{t('schedule.calendars.working')}</option>
          </select>
          <input className="form-input" style={{ flex: '2 1 160px' }} aria-label={t('common.notes')} placeholder={t('common.notes')} value={day.note} onChange={(event) => setDay(index, 'note', event.target.value)} />
          <button type="button" className="btn btn-sm" aria-label={t('common.buttons.remove')} onClick={() => change('exceptions', values.exceptions.filter((_, at) => at !== index))}><X size={14} aria-hidden="true" /></button>
        </div>)}
        <button type="button" className="btn btn-sm" onClick={() => change('exceptions', [...values.exceptions, { date: '', is_workday: false, note: '' }])}><Plus size={14} aria-hidden="true" /> {t('schedule.calendars.addDay')}</button>
      </fieldset>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input type="checkbox" checked={values.is_default} onChange={(event) => change('is_default', event.target.checked)} /> {t('projects.calendar.setAsDefault')}</label>
      <p className="form-hint">{t('schedule.calendars.permanent')}</p>
      <FormActions saving={saving} error={submitError} onCancel={onCancel} />
    </form>
  );
}
