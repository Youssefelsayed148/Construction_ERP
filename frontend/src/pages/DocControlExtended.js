import { formatDate as sharedDate } from '../utils/formatters';
import { translateEnum } from '../i18n/enums';
import { apiFetch, apiResponseJson } from '../services/apiClient';
// Phase 21 — document control extended tabs: controlled registers,
// transmittals, correspondence, cross-record search.
// Rendered inside the ProjectDocuments page's tab strip; every tab renders an
// explicit empty state (the zero-records requirement), never a blank screen.

import React, { useState, useEffect, useCallback, useRef } from 'react';
import TextEntryDialog from '../components/common/TextEntryDialog';
import LoadMore from '../components/common/LoadMore';
import { Plus, Send, FileText, Search, Download, AlertTriangle } from 'lucide-react';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiFetch(url, { headers: headers(), ...options }).then(r => {
  if (!r.ok) return r.json().then(e => { throw new Error(e.error || 'Request failed'); });
  return apiResponseJson(r);
});

const downloadPdf = async (url, filename) => {
  const res = await apiFetch(url, { headers: headers() });
  if (!res.ok) throw new Error('PDF failed');
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
};

const fmtDate = sharedDate;


const TR_STATUS_BADGE = { draft: 'badge-info', sent: 'badge-warning', acknowledged: 'badge-success', closed: 'badge-info' };
const CORR_STATUS_BADGE = { draft: 'badge-info', sent: 'badge-warning', received: 'badge-info', responded: 'badge-success', closed: 'badge-info' };
const CORR_TYPE_LABEL = { letter: 'Letter', notice: 'Notice', instruction: 'Instruction', claim: 'Claim' };

// ============ CONTROLLED REGISTERS ============

export function RegisterTab({ projectId, locale, t }) {
  const [rows, setRows] = useState([]);
  const rowsLength = useRef(0); rowsLength.current = rows.length;
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [filter, setFilter] = useState({ doc_type: '', discipline: '', current: 'true' });
  const [registering, setRegistering] = useState(null);
  const [docs, setDocs] = useState([]);

  const load = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    try {
      const params = new URLSearchParams({ project_id: projectId });
      Object.entries(filter).forEach(([k, v]) => { if (v) params.append(k, v); });
      params.set('limit', '200'); params.set('offset', String(append ? rowsLength.current : 0));
      const r = await fetchApi(`${API_URL}/docs/registers?${params}`);
      if (r.success) { setRows(current => append ? [...current, ...(r.data || [])] : (r.data || [])); setTotalCount(r.totalCount ?? null); }
    } catch (e) { console.error(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [projectId, filter]);

  useEffect(() => { load(); }, [load]);

  const openRegister = async () => {
    try {
      const r = await fetchApi(`${API_URL}/docs/documents?project_id=${projectId}`);
      setDocs(r.data || []);
      setRegistering(true);
    } catch (e) { alert(e.message); }
  };

  const registerDoc = async (doc) => {
    try {
      await fetchApi(`${API_URL}/docs/documents/${doc.id}/register`, { method: 'POST', body: '{}' });
      setRegistering(false);
      load();
    } catch (e) { alert(e.message); }
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <select className="form-select" style={{ maxWidth: 200 }} value={filter.doc_type} onChange={e => setFilter({ ...filter, doc_type: e.target.value })}>
          <option value="">{t('documentControl.system.allTypes')}</option>
          {['drawing', 'specification', 'contract', 'report', 'method_statement', 'as_built', 'o_m'].map(tp => <option key={tp} value={tp}>{translateEnum(t, 'documentType', tp)}</option>)}
        </select>
        <select className="form-select" style={{ maxWidth: 200 }} value={filter.discipline} onChange={e => setFilter({ ...filter, discipline: e.target.value })}>
          <option value="">{t('documentControl.system.allDisciplines')}</option>
          {['architectural', 'structural', 'civil', 'mechanical', 'electrical', 'plumbing', 'hvac', 'fire'].map(d => <option key={d} value={d}>{translateEnum(t, 'discipline', d)}</option>)}
        </select>
        <select className="form-select" style={{ maxWidth: 200 }} value={filter.current} onChange={e => setFilter({ ...filter, current: e.target.value })}>
          <option value="true">{t('documentControl.system.currentRevisions')}</option>
          <option value="">{t('documentControl.system.allRevisions')}</option>
        </select>
        <div style={{ flex: 1 }} />
        <button className="btn btn-primary" onClick={openRegister}><Plus size={16} />{t('documentControl.system.registerDocument')}</button>
      </div>
      {registering && (
        <div className="card" style={{ marginBottom: 16 }}>
          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', marginBottom: 8 }}>
            {t('documentControl.system.pickADocumentToRegisterNumberFormatProjectDisciplineType')}
          </p>
          {docs.filter(d => !d.doc_number).length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)', fontSize: 13 }}>{t('documentControl.system.allDocumentsAreAlreadyRegistered')}</p>
          ) : docs.filter(d => !d.doc_number).map(d => (
            <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--color-surface-raised)' }}>
              <span style={{ fontSize: 13 }}>{d.title} <span style={{ color: 'var(--color-text-secondary)' }}>({d.document_type})</span></span>
              <button className="btn btn-primary" style={{ padding: '4px 10px' }} onClick={() => registerDoc(d)}>{t('documentControl.system.register')}</button>
            </div>
          ))}
          <button className="btn" style={{ marginTop: 8 }} onClick={() => setRegistering(false)}>{t('documentControl.system.close')}</button>
        </div>
      )}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}><span className="spinner" /></div>
      ) : rows.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <FileText size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('documentControl.system.theControlledRegisterIsEmpty')}</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead><tr>
              <th>{t('documentControl.register.number')}</th><th>{t('documentControl.register.title')}</th>
              <th>{t('documentControl.register.type')}</th><th>{t('documentControl.register.discipline')}</th>
              <th>{t('documentControl.register.locationPackage')}</th><th>{t('documentControl.register.issueDate')}</th>
              <th>{t('documentControl.register.reviewDue')}</th><th>{t('documentControl.register.confidentiality')}</th>
              <th>{t('documentControl.register.status')}</th>
            </tr></thead>
            <tbody>
              {rows.map(d => (
                <tr key={d.id} data-item-id={d.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{d.doc_number}{!d.is_current && <span className="badge badge-danger" style={{ marginLeft: 6 }}><AlertTriangle size={10} />  {t('documentControl.system.superseded')}</span>}</td>
                  <td style={{ fontWeight: 500 }}>{d.title}</td>
                  <td>{t(`documentControl.register.types.${d.doc_type || d.document_type}`)}</td>
                  <td>{d.discipline || '-'}</td>
                  <td>{[d.location_name, d.package].filter(Boolean).join(' / ') || '-'}</td>
                  <td>{fmtDate(d.issue_date)}</td>
                  <td>{fmtDate(d.review_due_date)}</td>
                  <td>{t(`documentControl.register.confidentialityLevels.${d.confidentiality || 'internal'}`)}</td>
                  <td><span className="badge badge-info">{d.doc_status || d.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore loadedCount={rows.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => load({ append: true })} />
    </div>
  );
}

// ============ TRANSMITTALS ============

export function TransmittalsTab({ projectId, locale, t }) {
  const { rows, loading, loadingMore, totalCount, reload, loadMore } = useTransmittals(projectId);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ direction: 'outgoing', purpose: '', attention: '', response_due: '', recipient_organization_id: '', document_ids: [] });
  const [documents, setDocuments] = useState([]);
  const [recipients, setRecipients] = useState([]);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState('');

  const openModal = async () => {
    setShowModal(true); setModalLoading(true); setModalError('');
    try {
      const [documentResult, recipientResult] = await Promise.all([
        fetchApi(`${API_URL}/docs/documents?project_id=${projectId}`),
        fetchApi(`${API_URL}/docs/transmittal-recipients?project_id=${projectId}`),
      ]);
      setDocuments(documentResult.data || []);
      setRecipients(recipientResult.data || []);
    } catch (err) {
      setModalError(t(`errors.${err.error_code || err.message}`, { defaultValue: t('documentControl.transmittalForm.loadError') }));
    } finally { setModalLoading(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    try {
      await fetchApi(`${API_URL}/docs/transmittals`, { method: 'POST', body: JSON.stringify({
        project_id: Number(projectId), direction: form.direction, purpose: form.purpose,
        attention: form.attention, response_due: form.response_due || null,
        recipient_organization_id: form.recipient_organization_id ? Number(form.recipient_organization_id) : null,
        items: form.document_ids.map((document_id) => ({ document_id })),
      }) });
      setShowModal(false); setForm({ direction: 'outgoing', purpose: '', attention: '', response_due: '', recipient_organization_id: '', document_ids: [] });
      reload();
    } catch (err) { alert(err.message); }
  };

  const act = async (row, status) => {
    try {
      await fetchApi(`${API_URL}/docs/transmittals/${row.id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
      reload();
    } catch (err) { alert(err.message); }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
        <button className="btn btn-primary" onClick={openModal}><Plus size={16} />{t('documentControl.transmittalForm.new')}</button>
      </div>
      {showModal && (
        <form className="card" onSubmit={submit} style={{ marginBottom: '16px', display: 'grid', gap: '10px', maxWidth: 520 }}>
          <select className="input" value={form.direction} onChange={e => setForm({ ...form, direction: e.target.value })}>
            <option value="outgoing">{t('documentControl.transmittalForm.outgoing')}</option>
            <option value="incoming">{t('documentControl.transmittalForm.incoming')}</option>
          </select>
          <label>{t('documentControl.transmittalForm.recipient')}
            <select className="input" value={form.recipient_organization_id} onChange={e => setForm({ ...form, recipient_organization_id: e.target.value })}>
              <option value="">{t('documentControl.transmittalForm.selectRecipient')}</option>
              {recipients.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
            </select>
          </label>
          <label>{t('documentControl.transmittalForm.purpose')}<input className="input" value={form.purpose} onChange={e => setForm({ ...form, purpose: e.target.value })} /></label>
          <label>{t('documentControl.transmittalForm.attention')}<input className="input" value={form.attention} onChange={e => setForm({ ...form, attention: e.target.value })} /></label>
          <label>{t('documentControl.transmittalForm.responseDue')}<input className="input" type="date" value={form.response_due} onChange={e => setForm({ ...form, response_due: e.target.value })} /></label>
          <label>{t('documentControl.transmittalForm.documents')}
            <select className="input" multiple value={form.document_ids.map(String)} disabled={modalLoading}
              onChange={e => setForm({ ...form, document_ids: [...e.target.selectedOptions].map(option => Number(option.value)) })}>
              {documents.map((document) => <option key={document.id} value={document.id}>{document.doc_number ? `${document.doc_number} · ` : ''}{document.title}</option>)}
            </select>
          </label>
          {modalLoading && <p role="status">{t('documentControl.transmittalForm.loading')}</p>}
          {modalError && <p role="alert" className="alert alert-danger">{modalError}</p>}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-primary" type="submit" disabled={modalLoading || Boolean(modalError)}>{t('common.save') || t('documentControl.system.save')}</button>
            <button className="btn" type="button" onClick={() => setShowModal(false)}>{t('common.cancel')}</button>
          </div>
        </form>
      )}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}><span className="spinner" /></div>
      ) : rows.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <Send size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('documentControl.system.noTransmittals')}</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead><tr>
              <th>{t('documentControl.transmittalForm.number')}</th><th>{t('documentControl.transmittalForm.direction')}</th><th>{t('documentControl.transmittalForm.recipient')}</th>
              <th>{t('documentControl.transmittalForm.purpose')}</th><th>{t('documentControl.transmittalForm.documents')}</th>
              <th>{t('documentControl.transmittalForm.responseDue')}</th><th>{t('documentControl.transmittalForm.status')}</th><th>{t('common.actions')}</th>
            </tr></thead>
            <tbody>
              {rows.map(tr => (
                <tr key={tr.id} data-item-id={tr.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{tr.transmittal_number}</td>
                  <td>{tr.direction === 'incoming' ? (t('documentControl.transmittalForm.incoming')) : (t('documentControl.transmittalForm.outgoing'))}</td>
                  <td>{tr.recipient_organization_name || '-'}</td>
                  <td>{tr.purpose || '-'}</td>
                  <td>{tr.item_count || 0}</td>
                  <td>{fmtDate(tr.response_due)}</td>
                  <td><span className={`badge ${TR_STATUS_BADGE[tr.status]}`}>{translateEnum(t, 'status', tr.status)}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {tr.status === 'draft' && <button className="btn" style={{ padding: '4px 10px' }} onClick={() => act(tr, 'sent')}><Send size={12} /> {t('documentControl.system.send')}</button>}
                    {tr.status === 'sent' && <button className="btn" style={{ padding: '4px 10px' }} onClick={() => act(tr, 'acknowledged')}>{t('documentControl.system.acknowledge')}</button>}
                    {(tr.status === 'sent' || tr.status === 'acknowledged') && <button className="btn" style={{ padding: '4px 10px' }} onClick={() => act(tr, 'closed')}>{t('documentControl.system.close')}</button>}
                    <button className="btn" style={{ padding: '4px 10px' }} onClick={async () => {
                      const res = await apiFetch(`${API_URL}/docs/transmittals/${tr.id}/pdf`, { headers: headers() });
                      const blob = await res.blob();
                      const a = document.createElement('a');
                      a.href = URL.createObjectURL(blob); a.download = `${tr.transmittal_number}.pdf`; a.click(); URL.revokeObjectURL(a.href);
                    }}><Download size={14} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore loadedCount={rows.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={loadMore} />
    </div>
  );
}

function useTransmittals(projectId) {
  const [rows, setRows] = useState([]);
  const rowsLength = useRef(0); rowsLength.current = rows.length;
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const reload = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    try {
      const r = await fetchApi(`${API_URL}/docs/transmittals?project_id=${projectId}&limit=200&offset=${append ? rowsLength.current : 0}`);
      if (r.success) { setRows(current => append ? [...current, ...(r.data || [])] : (r.data || [])); setTotalCount(r.totalCount ?? null); }
    } catch (e) { console.error(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [projectId]);
  useEffect(() => { reload(); }, [reload]);
  return { rows, loading, loadingMore, totalCount, reload, loadMore: () => reload({ append: true }) };
}

// ============ CORRESPONDENCE ============

export function CorrespondenceTab({ projectId, locale, t }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [amendTarget, setAmendTarget] = useState(null);
  const [form, setForm] = useState({ corr_type: 'letter', subject: '', body: '', response_due: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetchApi(`${API_URL}/docs/correspondence?project_id=${projectId}`);
      if (r.success) setRows(r.data || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    try {
      await fetchApi(`${API_URL}/docs/correspondence`, { method: 'POST', body: JSON.stringify({
        project_id: Number(projectId), corr_type: form.corr_type, subject: form.subject,
        body: form.body, response_due: form.response_due || null,
      }) });
      setShowModal(false); setForm({ corr_type: 'letter', subject: '', body: '', response_due: '' });
      load();
    } catch (err) { alert(err.message); }
  };

  const act = async (row, status) => {
    try {
      await fetchApi(`${API_URL}/docs/correspondence/${row.id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
      load();
    } catch (err) { alert(err.message); }
  };

  const amend = (row) => setAmendTarget(row);

  const submitAmendment = async (body) => {
    try {
      await fetchApi(`${API_URL}/docs/correspondence/${amendTarget.id}/amend`, { method: 'POST', body: JSON.stringify({ body, note: 'Amended' }) });
      setAmendTarget(null);
      await load();
    } catch (err) { throw err; }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}><Plus size={16} />{t('documentControl.system.newCorrespondence')}</button>
      </div>
      {showModal && (
        <form className="card" onSubmit={submit} style={{ marginBottom: '16px', display: 'grid', gap: '10px', maxWidth: 560 }}>
          <div className="responsive-grid responsive-grid--two" style={{ gap: 10 }}>
            <select className="input" value={form.corr_type} onChange={e => setForm({ ...form, corr_type: e.target.value })}>
              {Object.entries(CORR_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{translateEnum(t, 'correspondenceType', k)}</option>)}
            </select>
            <input className="input" type="date" title={t('documentControl.transmittalForm.responseDue')} value={form.response_due} onChange={e => setForm({ ...form, response_due: e.target.value })} />
          </div>
          <input className="input" required placeholder={t('documentControl.system.subject')} value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })} />
          <textarea className="input" rows={4} placeholder={t('documentControl.system.body')} value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-primary" type="submit">{t('common.save') || t('documentControl.system.save')}</button>
            <button className="btn" type="button" onClick={() => setShowModal(false)}>{t('documentControl.system.cancel')}</button>
          </div>
        </form>
      )}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}><span className="spinner" /></div>
      ) : rows.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <FileText size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('documentControl.system.noCorrespondence')}</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead><tr>
              <th>{t('documentControl.system.ref')}</th><th>{t('documentControl.register.type')}</th><th>{t('documentControl.system.subject')}</th>
              <th>{t('documentControl.system.rev')}</th><th>{t('documentControl.system.responseDue')}</th><th>{t('documentControl.transmittalForm.status')}</th><th>{t('common.actions')}</th>
            </tr></thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.id} data-item-id={c.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{c.corr_number}</td>
                  <td>{translateEnum(t, 'correspondenceType', c.corr_type)}</td>
                  <td>{c.subject}</td>
                  <td>{c.revision}</td>
                  <td>{fmtDate(c.response_due)}</td>
                  <td><span className={`badge ${CORR_STATUS_BADGE[c.status]}`}>{translateEnum(t, 'status', c.status)}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {c.status === 'draft' && <button className="btn" style={{ padding: '4px 10px' }} onClick={() => act(c, 'sent')}><Send size={12} /> {t('documentControl.system.send')}</button>}
                    {c.status === 'sent' && <button className="btn" style={{ padding: '4px 10px' }} onClick={() => act(c, 'responded')}>{t('documentControl.system.responded')}</button>}
                    {(c.status === 'sent' || c.status === 'responded') && <button className="btn" style={{ padding: '4px 10px' }} onClick={() => act(c, 'closed')}>{t('documentControl.system.close')}</button>}
                    {c.status !== 'closed' && <button className="btn" style={{ padding: '4px 10px' }} onClick={() => amend(c)}>{t('documentControl.system.amend')}</button>}
                    <button className="btn" style={{ padding: '4px 10px' }} onClick={() => downloadPdf(`${API_URL}/docs/correspondence/${c.id}/pdf`, `${c.corr_number}.pdf`)}><Download size={14} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TextEntryDialog open={Boolean(amendTarget)} title={t('common.dialogs.amendCorrespondenceTitle')} label={t('common.dialogs.amendedBodyLabel')} initialValue={amendTarget?.body || ''} multiline onSubmit={submitAmendment} onCancel={() => setAmendTarget(null)} />
    </div>
  );
}

// ============ CROSS-RECORD SEARCH ============

export function DocSearchTab({ projectId, locale, t }) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);

  const run = async (e) => {
    e.preventDefault();
    if (!term.trim()) return;
    setLoading(true);
    try {
      const r = await fetchApi(`${API_URL}/docs/search?project_id=${projectId}&q=${encodeURIComponent(term)}`);
      setResults(r.data || []);
      setSearched(true);
    } catch (err) { alert(err.message); }
    finally { setLoading(false); }
  };

  return (
    <div>
      <form onSubmit={run} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input className="input" placeholder={t('documentControl.system.searchDocumentsTransmittalsCorrespondenceRfisSubmittals')} value={term} onChange={e => setTerm(e.target.value)} style={{ flex: 1 }} />
        <button className="btn btn-primary" type="submit"><Search size={16} />{t('documentControl.system.search')}</button>
      </form>
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}><span className="spinner" /></div>
      ) : !searched ? (
        <p style={{ color: 'var(--color-text-secondary)', textAlign: 'center', padding: 40 }}>
          {t('documentControl.system.typeATermToSearchAcrossCurrentAndHistoricalRecords')}
        </p>
      ) : results.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 60 }}>
          <Search size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: 16 }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('documentControl.system.noResults')}</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead><tr><th>{t('documentControl.system.record')}</th><th>{t('documentControl.system.number')}</th><th>{t('documentControl.register.title')}</th><th>{t('documentControl.transmittalForm.status')}</th></tr></thead>
            <tbody>
              {results.map(r => (
                <tr key={`${r.record_type}-${r.id}`}>
                  <td>{r.record_type}{r.record_type === 'document' && !r.is_current ? <span className="badge badge-danger" style={{ marginLeft: 6 }}>{t('documentControl.system.superseded')}</span> : null}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 13 }}>{r.number || '-'}</td>
                  <td>{r.title}</td>
                  <td>{r.status || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
