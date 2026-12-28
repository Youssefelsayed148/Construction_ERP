import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { mayLoad } from '../../utils/access';
import { formatDate, localizedName } from '../../utils/formatters';
import { getJson, sendJson } from '../mywork/api';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import LineFields from './LineFields';
import useStock, { availableIn } from './useStock';
import { incompleteLines, isBlank, isShortage, canReturn, lineFromDocument, lineFromIssue, linePayload, linesToSend, mayDo, newLine, refusalText, refusedLines } from './documents';

// The posted issues of the warehouse: a return that names one goes back at its cost and reverses the project's share.
function IssueChooser({ warehouseId, disabled, onLines, onError }) {
  const { t, locale } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const [issues, setIssues] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setIssues([]);
    if (!warehouseId) return undefined;
    let live = true;
    getJson(`/inventory/issues?warehouse_id=${warehouseId}&status=posted&limit=100`).then((body) => { if (live) setIssues(body.data || []); })
      .catch((e) => { if (live) onError(e); });
    return () => { live = false; };
  }, [warehouseId, onError]);
  const choose = async (id) => {
    if (!id) return;
    setBusy(true);
    try { onLines((await getJson(`/inventory/issues/${id}`)).data); } catch (e) { onError(e); } finally { setBusy(false); }
  };
  return (
    <label className="stock-wide"><span className="form-label">{D('returnedIssue')}</span>
      <select className="form-select" value="" disabled={disabled || busy || !warehouseId} onChange={(event) => choose(event.target.value)}>
        <option value="">{D(warehouseId && issues.length === 0 ? 'noIssues' : 'chooseIssue')}</option>
        {issues.map((issue) => <option key={issue.id} value={issue.id}>{[issue.doc_number, formatDate(issue.posted_at || issue.created_at, locale), issue.reason].filter(Boolean).join(' · ')}</option>)}
      </select>
      <small>{D('returnedIssueHint')}</small>
    </label>
  );
}

// Create a document, or change a draft (`doc`); the warehouse of a draft is fixed.
export default function DocumentForm({ type, user, doc = null, projects, warehouses, warehousesError, onSaved, onCancel, onDirty }) {
  const { t, locale } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const action = doc ? 'edit' : 'create';
  const savedProject = doc?.document_project_id == null ? '' : String(doc.document_project_id);
  const [warehouseId, setWarehouseId] = useState(doc ? String(doc.warehouse_id) : '');
  const [projectId, setProjectId] = useState(savedProject);
  const [reason, setReason] = useState(doc?.reason || '');
  const [notes, setNotes] = useState(doc?.notes || '');
  const [lines, setLines] = useState(() => (doc ? doc.lines.map(lineFromDocument) : [newLine()]));
  const [lineErrors, setLineErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const alert = useRef(null);
  const stock = useStock(user, warehouseId);
  const touched = useRef(false);
  const [asking, setAsking] = useState(false);
  const changed = () => { touched.current = true; onDirty(true); };

  // Only where the server lets this user write: a grant limited to projects does not reach company warehouses.
  const allowedWarehouses = useMemo(() => warehouses.filter((item) => mayDo(user, action, item.project_id ?? null)), [warehouses, user, action]);
  const allowedProjects = useMemo(() => projects.filter((item) => mayDo(user, action, item.id)), [projects, user, action]);

  const chooseWarehouse = (id) => {
    changed(); setWarehouseId(id); setError(null); setLineErrors({});
    const next = allowedWarehouses.find((item) => String(item.id) === id);
    const previous = allowedWarehouses.find((item) => String(item.id) === warehouseId);
    if (!projectId || projectId === String(previous?.project_id ?? '')) setProjectId(next?.project_id == null ? '' : String(next.project_id));
    // Lots and issue lines belong to the warehouse that was chosen before.
    setLines((current) => {
      const kept = current.filter((line) => line.issueLineId == null).map((line) => ({ ...line, lotId: '', lotNumber: '' }));
      return kept.length ? kept : [newLine()];
    });
  };
  const change = (key, values) => { changed(); setLines((current) => current.map((line) => (line.key === key ? { ...line, ...values } : line))); setLineErrors((current) => ({ ...current, [key]: undefined })); };
  const addIssue = (issue) => {
    changed(); setError(null);
    if (issue.document_project_id != null && allowedProjects.some((item) => Number(item.id) === Number(issue.document_project_id))) setProjectId(String(issue.document_project_id));
    setLines((current) => {
      const present = new Set(current.map((line) => line.issueLineId));
      return [...current.filter((line) => !isBlank(line)), ...issue.lines.filter((line) => !present.has(line.id) && canReturn(line)).map(lineFromIssue)];
    });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const problems = incompleteLines(lines);
    const sent = linesToSend(lines);
    setLineErrors(Object.fromEntries(Object.entries(problems).map(([key, message]) => [key, D(message)])));
    if (Object.keys(problems).length) return;
    if (!sent.length) { setError(D('errors.lines_required')); return; }
    const payload = sent.map((line) => linePayload(type, line));
    const project = projectId === '' ? null : Number(projectId);
    setBusy(true);
    try {
      const body = doc
        // The project is sent only when it changes: moving a document to another project is checked separately.
        ? await sendJson(`/inventory/${type}/${doc.id}`, 'PUT', { ...(projectId !== savedProject ? { project_id: project } : {}), reason: reason.trim(), notes: notes.trim(), lines: payload })
        : await sendJson(`/inventory/${type}`, 'POST', { warehouse_id: Number(warehouseId), project_id: project, reason: reason.trim() || null, notes: notes.trim() || null, lines: payload });
      onDirty(false);
      onSaved(body.data);
    } catch (e) {
      const at = refusedLines(e, payload, availableIn(isShortage(e) ? await stock.reload() : null));
      setLineErrors(Object.fromEntries(at.map((index) => [sent[index].key, refusalText(e, t)])));
      setError(at.length ? D('checkLines') : refusalText(e, t));
      setBusy(false);
      alert.current?.scrollIntoView?.({ block: 'nearest' });
    }
  };

  return (
    <form className="card stock-form" onSubmit={submit}>
      <h2>{doc ? D('editTitle', { number: doc.doc_number }) : D(`new.${type}`)}</h2>
      <p className="stock-hint">{D(`about.${type}`)}</p>
      <div ref={alert}>{error && <div className="alert alert-danger" role="alert">{typeof error === 'string' ? error : refusalText(error, t)}</div>}</div>
      <div className="stock-fields">
        <label><span className="form-label">{D('warehouse')} *</span>
          {doc ? <input className="form-input" value={doc.warehouse_name || ''} readOnly disabled /> : (
            <select className="form-select" required value={warehouseId} disabled={busy} onChange={(event) => chooseWarehouse(event.target.value)}>
              <option value="">{t('common.select')}</option>
              {allowedWarehouses.map((item) => <option key={item.id} value={item.id}>{[localizedName(item, locale), item.project_name].filter(Boolean).join(' · ')}</option>)}
            </select>
          )}
          {!doc && warehousesError && <small className="form-error" role="alert">{refusalText(warehousesError, t)}</small>}
          {!doc && !warehousesError && !mayLoad(user, 'warehouses') && <small className="form-error">{D('noWarehouses')}</small>}
          {stock.error && <small className="form-error" role="alert">{D('stockUnknown')}</small>}
        </label>
        <label><span className="form-label">{D(`project.${type}`)}</span>
          <select className="form-select" value={projectId} disabled={busy} onChange={(event) => { changed(); setProjectId(event.target.value); }}>
            <option value="">{D('noProject')}</option>
            {projectId && !allowedProjects.some((item) => String(item.id) === projectId) && <option value={projectId}>{D('projectNumber', { id: projectId })}</option>}
            {allowedProjects.map((item) => <option key={item.id} value={item.id}>{[item.code, localizedName(item, locale)].filter(Boolean).join(' - ')}</option>)}
          </select>
        </label>
        <label className="stock-wide"><span className="form-label">{D('reason')}{type === 'adjustments' ? ' *' : ''}</span>
          <input className="form-input" type="text" required={type === 'adjustments'} value={reason} disabled={busy} onChange={(event) => { changed(); setReason(event.target.value); }} />
        </label>
        {type === 'returns' && <IssueChooser warehouseId={warehouseId} disabled={busy} onLines={addIssue} onError={setError} />}
      </div>

      <h3 className="stock-lines-title">{D('lines')}</h3>
      {!warehouseId && <p className="stock-hint">{D('warehouseFirst')}</p>}
      <ol className="stock-lines">
        {lines.map((line, index) => (
          <LineFields key={line.key} type={type} line={line} number={index + 1} warehouseId={warehouseId} stock={stock} error={lineErrors[line.key]} disabled={busy}
            removable={lines.length > 1} onChange={(values) => change(line.key, values)} onRemove={() => { changed(); setLines(lines.filter((other) => other.key !== line.key)); }} />
        ))}
      </ol>
      {lines.some((line) => line.issueLineId != null) && <p className="stock-hint">{D('blankSkipped')}</p>}
      <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { changed(); setLines([...lines, newLine()]); }}><Plus size={16} aria-hidden="true" /> {D('addLine')}</button>

      <label className="stock-document-notes"><span className="form-label">{D('notes')}</span>
        <textarea className="form-textarea" rows={2} value={notes} disabled={busy} onChange={(event) => { changed(); setNotes(event.target.value); }} />
      </label>
      <div className="stock-actions">
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined}>{D(busy ? 'saving' : 'saveDraft')}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => (touched.current ? setAsking(true) : onCancel())}>{t('common.cancel')}</button>
      </div>
      <p className="stock-hint">{D('draftHint')}</p>
      <ConfirmDialog open={asking} message={t('common.dialogs.unsavedChanges')} confirmLabel={D('leave')} destructive onConfirm={onCancel} onCancel={() => setAsking(false)} />
    </form>
  );
}
