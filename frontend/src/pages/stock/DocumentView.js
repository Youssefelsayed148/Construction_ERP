import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { translateStatus } from '../../i18n/enums';
import { formatDate, localizedName } from '../../utils/formatters';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ReasonDialog from '../../components/common/ReasonDialog';
import { BackIcon, ErrorState, LoadingState } from '../../components/common/States';
import { getJson, sendJson } from '../mywork/api';
import DocumentForm from './DocumentForm';
import useStock, { availableIn } from './useStock';
import { quantityText } from './ItemPicker';
import { STATUS_BADGE, canEdit, canPost, canVoid, isShortage, itemLabel, materialOf, refusalText, refusedLines } from './documents';

export default function DocumentView({ type, id, user, projects, warehouses, notice, onNotice, onBack, onDirty }) {
  const { t, locale } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const [doc, setDoc] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [voidError, setVoidError] = useState(null);
  const [refused, setRefused] = useState([]);
  const [mode, setMode] = useState('view'); // view | edit | post | void
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const stock = useStock(user, doc?.warehouse_id);

  const load = useCallback(async () => {
    request.current += 1;
    const current = request.current;
    setLoadError(null); setDoc(null);
    try {
      const body = await getJson(`/inventory/${type}/${encodeURIComponent(id)}`);
      if (current === request.current) setDoc(body.data);
    } catch (e) { if (current === request.current) setLoadError(e); }
  }, [type, id]);
  useEffect(() => { load(); return () => { request.current += 1; }; }, [load]);

  const closeDialog = useCallback(() => setMode('view'), []);
  const post = async () => {
    setMode('view'); setBusy(true); setError(null); setRefused([]); onNotice('');
    try {
      const body = await sendJson(`/inventory/${type}/${doc.id}/post`, 'POST');
      setDoc(body.data); onNotice(D('posted', { number: body.data.doc_number })); stock.reload();
    } catch (e) {
      setRefused(refusedLines(e, doc.lines, availableIn(isShortage(e) ? await stock.reload() : null)));
      setError(e);
    } finally { setBusy(false); }
  };
  const voidIt = async (reason) => {
    setBusy(true); setVoidError(null); setError(null); setRefused([]); onNotice('');
    try {
      const body = await sendJson(`/inventory/${type}/${doc.id}/void`, 'POST', { reason });
      setDoc(body.data); setMode('view'); onNotice(D('voided', { number: body.data.doc_number })); stock.reload();
    } catch (e) { setVoidError(e); } finally { setBusy(false); }
  };

  const back = <button type="button" className="btn stock-back" onClick={onBack}><BackIcon size={16} /> {D('back')}</button>;
  if (loadError) return <>{back}<ErrorState message={refusalText(loadError, t)} onRetry={load} /></>;
  if (!doc) return <>{back}<LoadingState /></>;
  if (mode === 'edit') {
    return <DocumentForm type={type} user={user} doc={doc} projects={projects} warehouses={warehouses} onDirty={onDirty} onCancel={() => { onDirty(false); setMode('view'); }}
      onSaved={(saved) => { setDoc(saved); setMode('view'); setError(null); setRefused([]); onNotice(D('saved', { number: saved.doc_number })); }} />;
  }

  const project = projects.find((item) => Number(item.id) === Number(doc.document_project_id));
  const facts = [
    ['warehouse', doc.warehouse_name],
    ['projectShort', doc.document_project_id == null ? D('noProject') : project ? [project.code, localizedName(project, locale)].filter(Boolean).join(' - ') : D('projectNumber', { id: doc.document_project_id })],
    ['created', formatDate(doc.created_at, locale)],
    ['postedOn', doc.posted_at && formatDate(doc.posted_at, locale)],
    ['reason', doc.reason], ['notes', doc.notes], ['voidReason', doc.void_reason],
  ].filter(([, value]) => value);
  const signed = (line) => (type === 'adjustments' && Number(line.quantity) > 0 ? '+' : '') + quantityText(line.quantity);

  return (
    <>
      {back}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      <section className="card stock-document" aria-labelledby="stock-document-title">
        <div className="stock-document-head">
          <h2 id="stock-document-title">{D(`one.${type}`)} <bdi>{doc.doc_number}</bdi></h2>
          <span className={`badge ${STATUS_BADGE[doc.status] || 'badge-info'}`}>{translateStatus(t, doc.status)}</span>
        </div>
        {error && <div className="alert alert-danger" role="alert">{refusalText(error, t)}{refused.length > 0 ? ` ${D('checkLines')}` : ''}</div>}
        <dl className="stock-facts">{facts.map(([key, value]) => <div key={key}><dt>{D(key)}</dt><dd>{value}</dd></div>)}</dl>
        <h3 className="stock-lines-title">{D('lines')}</h3>
        <ul className="stock-read-lines">
          {doc.lines.map((line, index) => {
            const held = stock.find(line.material_id);
            const wrong = refused.includes(index);
            return (
              <li key={line.id} className={wrong ? 'stock-line-refused' : undefined}>
                <div className="stock-read-main"><bdi>{itemLabel(materialOf(line), locale)}</bdi><strong><bdi dir="ltr">{signed(line)}</bdi> {held?.unit || ''}</strong></div>
                <div className="stock-read-meta">
                  {line.lot_number && <span>{D('lot')} <bdi>{line.lot_number}</bdi></span>}
                  {line.issue_line_id != null && <span>{D('fromIssue')}</span>}
                  {doc.status === 'draft' && stock.items && <span>{D('available', { quantity: quantityText(held?.available ?? 0), unit: held?.unit || '' })}</span>}
                  {line.notes && <span>{line.notes}</span>}
                </div>
                {wrong && <p className="form-error" role="alert">{refusalText(error, t)}</p>}
              </li>
            );
          })}
        </ul>
        <div className="stock-actions">
          {canPost(user, type, doc) && <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => setMode('post')}>{D('post')}</button>}
          {canEdit(user, doc) && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { onNotice(''); setMode('edit'); }}>{D('edit')}</button>}
          {canVoid(user, type, doc) && <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { setVoidError(null); setMode('void'); }}>{D('void')}</button>}
        </div>
        {doc.status === 'draft' && !canPost(user, type, doc) && <p className="stock-hint">{D('waitsForPosting')}</p>}
      </section>
      <ConfirmDialog open={mode === 'post'} title={D('postTitle', { number: doc.doc_number })} message={D(`postMessage.${type}`, { warehouse: doc.warehouse_name })} confirmLabel={D('post')} onConfirm={post} onCancel={closeDialog} />
      <ReasonDialog open={mode === 'void'} title={D('voidTitle', { number: doc.doc_number })} message={D(doc.status === 'posted' ? 'voidPosted' : 'voidDraft')} confirmLabel={D('void')}
        reasonRequired busy={busy} error={voidError ? refusalText(voidError, t) : ''} onConfirm={voidIt} onCancel={closeDialog} />
    </>
  );
}
