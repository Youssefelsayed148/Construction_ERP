import React, { useState } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { authService } from '../../services/api';
import { apiUrl } from '../../services/apiClient';
import { errorMessage } from '../../utils/errorMessage';
import { formatDate, formatNumber } from '../../utils/formatters';
import { projectCan } from '../../utils/projectActions';
import { roleMatches } from '../../utils/roles';
import ConfirmDialog from '../common/ConfirmDialog';
import { LoadingState } from '../common/States';
import { projectApi } from './projectApi';

const COLUMNS = ['activity_code', 'name', 'wbs_path', 'work_package', 'planned_start', 'planned_finish', 'original_duration', 'planned_quantity', 'percent_complete', 'is_milestone'];
const LINK_COLUMNS = ['predecessor', 'successor', 'relationship_type', 'lag_days'];
const sampleOf = (t) => [COLUMNS, ['A100', t('schedule.import.sampleRows.first'), '1.1', '', '2027-01-03', '2027-01-14', '12', '450', '0', 'N'],
  ['A110', t('schedule.import.sampleRows.second'), '1.2', '', '2027-01-17', '2027-02-04', '19', '120', '0', 'N'], ['A120', t('schedule.import.sampleRows.milestone'), '1.2', '', '2027-02-04', '2027-02-04', '0', '', '0', 'Y'],
  [], LINK_COLUMNS, ['A100', 'A110', 'FS', '2'], ['A110', 'A120', 'FS', '0']].map((row) => row.join(',')).join('\r\n');
const MAX_BYTES = 700 * 1024; // the API accepts 1 MB of JSON
const SHOWN = 100;

// The API names these roles besides the grant.
export const mayImportSchedule = (projectId) => projectCan(projectId)('POST /schedule/activities/import')
  && roleMatches(authService.getCurrentUser()?.role, ['owner', 'admin', 'project_manager', 'planning_engineer']);

// A CSV file is checked by the server first; only a file without errors can be imported, and then as a whole.
export default function ScheduleImport({ projectId, onClose, onImported }) {
  const { t } = useLocale();
  const mayReplace = projectCan(projectId)('DELETE /schedule/activities/:id');
  const [file, setFile] = useState(null); // { name, csv }
  const [replace, setReplace] = useState(false);
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [confirming, setConfirming] = useState(false);

  const send = (csv, options) => projectApi(apiUrl('/schedule/activities/import'), { method: 'POST', body: JSON.stringify({ project_id: Number(projectId), csv, ...options }) });
  const check = async (next, withReplace) => {
    setFile(next); setReplace(withReplace); setPlan(null); setProblem(''); setBusy(true);
    try { setPlan((await send(next.csv, { replace: withReplace, dry_run: true })).data); } catch (error) { setProblem(errorMessage(error, t)); } finally { setBusy(false); }
  };
  const choose = async (event) => {
    const chosen = event.target.files[0];
    event.target.value = ''; // the same file can be chosen again after it was corrected
    if (!chosen) return;
    setFile(null); setPlan(null); setProblem('');
    if (chosen.size > MAX_BYTES) { setProblem(t('schedule.import.tooLarge')); return; }
    const csv = await chosen.text();
    if (/[\uFFFD\0]/.test(csv)) { setProblem(t('schedule.import.notText')); return; }
    if (!csv.trim()) { setProblem(t('errors.schedule_import_empty')); return; }
    await check({ name: chosen.name, csv }, replace);
  };
  const run = async () => {
    setConfirming(false); setBusy(true); setProblem('');
    try { await onImported((await send(file.csv, { replace })).data); } catch (error) { setProblem(errorMessage(error, t)); setPlan(null); setBusy(false); }
  };
  const downloadSample = () => {
    const link = document.createElement('a');
    // The mark at the start makes spreadsheets read the text as UTF-8.
    link.href = URL.createObjectURL(new Blob(['\uFEFF', sampleOf(t)], { type: 'text/csv;charset=utf-8' }));
    link.download = 'schedule-sample.csv'; link.click(); URL.revokeObjectURL(link.href);
  };

  const counts = plan?.counts;
  const ready = plan && !plan.errors.length;
  const cells = [['activity_code', (row) => row.activity_code || t('schedule.import.newCode')], ['name', (row) => row.name], ['planned_start', (row) => formatDate(row.planned_start)],
    ['planned_finish', (row) => formatDate(row.planned_finish)], ['original_duration', (row) => formatNumber(row.original_duration || 0)], ['work_package', (row) => row.work_package || '-']];
  const shownNote = (total) => {
    if (total <= SHOWN) return null;
    return <p className="form-hint">{t('schedule.import.firstRows', { shown: formatNumber(SHOWN), total: formatNumber(total) })}</p>;
  };

  return (
    <section className="card" aria-labelledby="schedule-import-title" style={{ marginBlockEnd: 16 }}>
      <div className="card-header">
        <h3 className="card-title" id="schedule-import-title">{t('schedule.import.title')}</h3>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={onClose}><X size={14} aria-hidden="true" /> {t('common.close')}</button>
      </div>
      <p className="form-hint">{t('schedule.import.help')}</p>
      <details style={{ marginBlockEnd: 12 }}>
        <summary>{t('schedule.import.columnsTitle')}</summary>
        <dl className="import-columns">{COLUMNS.map((name) => <React.Fragment key={name}><dt><code dir="ltr">{name}</code></dt><dd>{t(`schedule.import.columns.${name}`)}</dd></React.Fragment>)}</dl>
        <p>{t('schedule.import.linksHelp')}</p>
        <dl className="import-columns">{LINK_COLUMNS.map((name) => <React.Fragment key={name}><dt><code dir="ltr">{name}</code></dt><dd>{t(`schedule.import.columns.${name}`)}</dd></React.Fragment>)}</dl>
      </details>
      <button type="button" className="btn" onClick={downloadSample}><Download size={16} aria-hidden="true" /> {t('schedule.import.sample')}</button>
      <div className="form-group" style={{ marginBlockStart: 12 }}>
        <label className="form-label" htmlFor="schedule-import-file">{t('schedule.import.file')}</label>
        <input id="schedule-import-file" type="file" className="form-input" accept=".csv,text/csv" disabled={busy} onChange={choose} />
        {file && <div className="form-hint"><bdi>{file.name}</bdi></div>}
      </div>
      {mayReplace && <div className="form-group">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={replace} disabled={busy} aria-describedby="schedule-import-replace-hint" onChange={(event) => (file ? check(file, event.target.checked) : setReplace(event.target.checked))} />
          {t('schedule.import.replace')}</label>
        <div className="form-hint" id="schedule-import-replace-hint">{t(replace ? 'schedule.import.replaceHint' : 'schedule.import.addHint')}</div>
      </div>}
      {busy && <LoadingState message={t(plan ? 'schedule.import.importing' : 'schedule.import.checking')} />}
      {problem && <p className="alert alert-danger" role="alert">{problem}</p>}
      {plan && plan.errors.length > 0 && <>
        <p className="alert alert-danger" role="alert">{t('schedule.import.hasErrors', { total: formatNumber(plan.errors.length) })}</p>
        <div className="table-container"><table className="table"><thead><tr><th>{t('schedule.import.line')}</th><th>{t('schedule.import.column')}</th><th>{t('schedule.import.problem')}</th></tr></thead>
          <tbody>{plan.errors.slice(0, SHOWN).map((error, index) => <tr key={index}><td>{formatNumber(error.line)}</td><td><code dir="ltr">{error.column}</code></td><td>{t(`schedule.import.problems.${error.code}`)}</td></tr>)}</tbody></table></div>
        {shownNote(plan.errors.length)}
      </>}
      {ready && <>
        <p className="alert alert-success" role="status">{t('schedule.import.summary', { created: formatNumber(counts.created), updated: formatNumber(counts.updated), links: formatNumber(counts.links) })}</p>
        {counts.removed > 0 && <p className="alert alert-danger" role="note">{t('schedule.import.willDelete', { total: formatNumber(counts.removed) })}</p>}
        {plan.activities.length > 0 && <div className="table-container"><table className="table table-cards" role="table">
          <thead><tr role="row"><th role="columnheader">{t('schedule.import.action')}</th>{cells.map(([name]) => <th key={name} role="columnheader">{t(`schedule.import.headings.${name}`)}</th>)}</tr></thead>
          <tbody>{plan.activities.slice(0, SHOWN).map((row) => <tr key={row.line} role="row">
            <td role="cell" data-label={t('schedule.import.action')}><span className={`badge ${row.id ? 'badge-info' : 'badge-success'}`}>{t(row.id ? 'schedule.import.updates' : 'schedule.import.adds')}</span></td>
            {cells.map(([name, valueOf]) => <td key={name} role="cell" data-label={t(`schedule.import.headings.${name}`)}><bdi>{valueOf(row)}</bdi></td>)}
          </tr>)}</tbody></table></div>}
        {shownNote(plan.activities.length)}
        <div className="form-actions"><button type="button" className={`btn ${counts.removed ? 'btn-danger' : 'btn-primary'}`} disabled={busy} onClick={() => (counts.removed ? setConfirming(true) : run())}>
          <Upload size={16} aria-hidden="true" /> {t(counts.removed ? 'schedule.import.runReplace' : 'schedule.import.run')}</button></div>
      </>}
      <ConfirmDialog open={confirming} destructive title={t('schedule.import.confirmTitle')} confirmLabel={t('schedule.import.runReplace')} requireText={t('schedule.import.confirmWord')}
        message={counts ? t('schedule.import.confirmMessage', { removed: formatNumber(counts.removed), created: formatNumber(counts.created) }) : ''} onConfirm={run} onCancel={() => setConfirming(false)} />
    </section>
  );
}
