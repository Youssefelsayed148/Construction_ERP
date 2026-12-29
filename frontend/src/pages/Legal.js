import { formatDate as sharedDate, localizedName } from '../utils/formatters';
import { apiBody } from '../services/apiClient';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocale } from '../hooks/useLocale';
import ConfirmDialog from '../components/common/ConfirmDialog';
import LoadMore from '../components/common/LoadMore';
import { mayLoad } from '../utils/access';
import { codesNamed, useDebounced, useSideList } from './company/shared';
import { authService } from '../services/api';
import { errorMessage } from '../utils/errorMessage';
import { EmptyState, ErrorState } from '../components/common/States';
import { Search, Plus, Edit, Eye, Trash2, Shield, CheckCircle, XCircle, X } from 'lucide-react';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiBody(url, { headers: headers(), ...options });

const STATUS_TABS = ['all', 'pending', 'verified', 'rejected'];

const STATUS_LABELS = {
  en: { all: 'All', pending: 'Pending', verified: 'Verified', rejected: 'Rejected' },
  ar: { all: 'الكل', pending: 'معلق', verified: 'معتمد', rejected: 'مرفوض' }
};

const DOC_TYPE_LABELS = {
  en: {
    contract: 'Contract', permit: 'Permit', insurance: 'Insurance',
    report: 'Report', license: 'License', compliance: 'Compliance', other: 'Other'
  },
  ar: {
    contract: 'عقد', permit: 'تصريح', insurance: 'تأمين',
    report: 'تقرير', license: 'رخصة', compliance: 'امتثال', other: 'أخرى'
  }
};

const docTypes = ['contract', 'permit', 'insurance', 'report', 'license', 'compliance', 'other'];

function Legal() {
  const { t, locale } = useLocale();
  const user = authService.getCurrentUser();
  const mayCreate = mayLoad(user, 'legal', 'create') && mayLoad(user, 'projects'); // the form needs a project
  const mayEdit = mayLoad(user, 'legal', 'edit');
  const mayDelete = mayLoad(user, 'legal', 'delete');
  const [documents, setDocuments] = useState([]);
  const documentsLength = useRef(0);
  documentsLength.current = documents.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const search = useDebounced(searchQuery.trim());
  const latest = useRef(0);
  const [showModal, setShowModal] = useState(false);
  const [editingDocument, setEditingDocument] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadDocuments = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    // An answer to an earlier search must not replace the list of the current one.
    latest.current += 1;
    const request = latest.current;
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (search) {
        params.append('search', search);
        params.append('search_types', codesNamed(search, docTypes, (code) => DOC_TYPE_LABELS[locale]?.[code] || code).join(','));
      }
      params.append('limit', '200');
      params.append('offset', String(append ? documentsLength.current : 0));
      const res = await fetchApi(`${API_URL}/legal?${params}`);
      if (res.success && request === latest.current) {
        setDocuments(current => append ? [...current, ...(res.data || [])] : (res.data || []));
        setTotalCount(res.totalCount ?? null);
      }
    } catch (e) { if (request === latest.current) setLoadError(e); }
    finally { if (request === latest.current) { setLoading(false); setLoadingMore(false); } }
  }, [statusFilter, search, locale]);

  useEffect(() => { loadDocuments(); }, [loadDocuments]);

  const handleStatusUpdate = async (id, status) => {
    setActionError(null);
    try {
      await fetchApi(`${API_URL}/legal/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status })
      });
      loadDocuments();
    } catch (e) { setActionError(e); }
  };

  const handleDelete = (id) => setDeleteTarget(documents.find((item) => item.id === id));

  const confirmDelete = async () => {
    const id = deleteTarget?.id;
    setDeleteTarget(null);
    if (!id) return;
    setActionError(null);
    try {
      await fetchApi(`${API_URL}/legal/${id}`, { method: 'DELETE' });
      loadDocuments();
    } catch (e) { setActionError(e); }
  };

  const statusLabel = (s) => STATUS_LABELS[locale]?.[s] || s;
  const docTypeLabel = (t) => DOC_TYPE_LABELS[locale]?.[t] || t;
  const statusBadgeClass = (s) => {
    if (s === 'verified') return 'badge-success';
    if (s === 'rejected') return 'badge-danger';
    return 'badge-warning';
  };
  const statusText = (s) => {
    if (s === 'verified') return t('legal.system.verified');
    if (s === 'rejected') return t('legal.system.rejected');
    return t('legal.system.pending');
  };

  const formatDate = sharedDate;

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('legal.system.legalDocuments')}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('legal.system.legalComplianceDocumentManagement')}</p>
        </div>
        {mayCreate && <button className="btn btn-primary" onClick={() => { setEditingDocument(null); setShowModal(true); }}>
          <Plus size={16} />
          {t('legal.system.addDocument')}
        </button>}
      </div>

      <div className="level-line" />

      {/* Status filter tabs */}
      <div className="filter-chips">
        {STATUS_TABS.map(s => (
          <button
            key={s}
            className={`btn ${statusFilter === s ? 'btn-primary' : ''}`}
            style={{ padding: '6px 16px', fontSize: '13px' }}
            onClick={() => setStatusFilter(s)}
          >
            {statusLabel(s)}
          </button>
        ))}
      </div>

      {/* Search */}
      <div style={{ marginBottom: '20px' }}>
        <div className="search-box">
          <Search size={16} style={{ color: 'var(--color-text-secondary)' }} />
          <input
            className="form-input"
            enterKeyHint="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('legal.system.searchDocuments')}
            aria-label={t('legal.system.searchDocuments')}
          />
          {searchQuery && (
            <button type="button" className="search-clear" aria-label={t('navigation.mobile.clearSearch')} onClick={() => setSearchQuery('')}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadDocuments()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : documents.length === 0 ? !loadError && (search ? <EmptyState filtered /> :
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <Shield size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('legal.system.noDocumentsFoundAddYourFirstDocument')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table table-cards" role="table">
            <thead>
              <tr role="row">
                <th role="columnheader">{t('legal.system.title')}</th>
                <th role="columnheader">{t('common.category')}</th>
                <th role="columnheader">{t('common.status')}</th>
                <th role="columnheader">{t('legal.system.submittedBy')}</th>
                <th role="columnheader">{t('legal.system.date')}</th>
                <th role="columnheader">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {documents.map(doc => (
                <tr role="row" key={doc.id} data-item-id={doc.id}>
                  <td role="cell" className="cell-title" style={{ fontWeight: 500 }}>{doc.title}</td>
                  <td role="cell" data-label={t('common.category')} style={{ color: 'var(--color-text-secondary)', fontSize: '13px' }}>
                    {docTypeLabel(doc.document_type)}
                  </td>
                  <td role="cell" data-label={t('common.status')}>
                    <span className={`badge ${statusBadgeClass(doc.status)}`}>
                      {statusText(doc.status)}
                    </span>
                  </td>
                  <td role="cell" data-label={t('legal.system.submittedBy')}>{doc.submitted_by || '-'}</td>
                  <td role="cell" data-label={t('legal.system.date')} style={{ fontFamily: 'monospace', fontSize: '13px' }}>{formatDate(doc.date || doc.created_at)}</td>
                  <td role="cell" className="cell-actions">
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      {mayEdit && doc.status !== 'verified' && (
                        <button
                          className="btn btn-success"
                          style={{ padding: '6px 10px' }}
                          onClick={() => handleStatusUpdate(doc.id, 'verified')}
                          title={t('legal.system.verify')} aria-label={t('legal.system.verify')}
                        >
                          <CheckCircle size={14} />
                        </button>
                      )}
                      {mayEdit && doc.status !== 'rejected' && (
                        <button
                          className="btn btn-danger"
                          style={{ padding: '6px 10px' }}
                          onClick={() => handleStatusUpdate(doc.id, 'rejected')}
                          title={t('legal.system.reject')} aria-label={t('legal.system.reject')}
                        >
                          <XCircle size={14} />
                        </button>
                      )}
                      <button className="btn" style={{ padding: '6px 10px' }} title={t(mayEdit ? 'common.edit' : 'common.view')} aria-label={t(mayEdit ? 'common.edit' : 'common.view')} onClick={() => { setEditingDocument(doc); setShowModal(true); }}>
                        {mayEdit ? <Edit size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      </button>
                      {mayDelete && <button className="btn btn-danger" style={{ padding: '6px 10px' }} title={t('common.delete')} aria-label={t('common.delete')} onClick={() => handleDelete(doc.id)}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LoadMore loadedCount={documents.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadDocuments({ append: true })} />
      {showModal && <LegalModal
        readOnly={Boolean(editingDocument) && !mayEdit}
        document={editingDocument}
        locale={locale}
        t={t}
        onClose={() => setShowModal(false)}
        onSave={loadDocuments}
      />}
      <ConfirmDialog open={Boolean(deleteTarget)} title={t('common.dialogs.confirmTitle')} message={t('common.dialogs.confirmDelete')} confirmLabel={t('common.delete')} destructive requireText={deleteTarget?.title || ''} onConfirm={confirmDelete} onCancel={() => setDeleteTarget(null)} />
    </div>
  );
}

function LegalModal({ readOnly, document, locale, t, onClose, onSave }) {
  const isEdit = !!document;
  const [form, setForm] = useState({
    title: document?.title || '',
    document_type: document?.document_type || 'contract',
    description: document?.description || '',
    submitted_by: document?.submitted_by || '',
    status: document?.status || 'pending',
  });
  const [projectId, setProjectId] = useState('');
  const { rows: projects, error: projectsError, reload } = useSideList('/projects?limit=1000', !isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isEdit && !projectId) { setError(t('common.validation.required')); return; }
    setSaving(true);
    setError('');
    try {
      // The API sets the status of a new document itself, and a document's project is fixed at creation.
      const { status, ...fields } = form;
      const body = isEdit ? form : { ...fields, project_id: Number(projectId) };
      const url = isEdit ? `${API_URL}/legal/${document.id}` : `${API_URL}/legal`;
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetchApi(url, { method, body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit
              ? (t('legal.system.editDocument'))
              : (t('legal.system.addNewDocument'))}
          </h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="legal-form" onSubmit={handleSubmit}><fieldset className="plain-fieldset" disabled={readOnly}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="legal-title">{t('legal.system.title')} *</label>
                <input id="legal-title" className="form-input" value={form.title} onChange={e => handleChange('title', e.target.value)} required />
              </div>

              {!isEdit && (
                <div className="form-group">
                  <label className="form-label" htmlFor="legal-projectid">{t('legal.system.project')} *</label>
                  <select id="legal-projectid" className="form-select" value={projectId} onChange={e => setProjectId(e.target.value)} required>
                    <option value="">{t('legal.system.selectProject')}</option>
                    {projects.map(p => <option key={p.id} value={p.id}>{p.code} — {localizedName(p, locale)}</option>)}
                  </select>
                  {projectsError && <ErrorState message={errorMessage(projectsError, t)} onRetry={reload} />}
                </div>
              )}

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="legal-document-type">{t('legal.system.documentType')}</label>
                  <select id="legal-document-type" className="form-select" value={form.document_type} onChange={e => handleChange('document_type', e.target.value)}>
                    {docTypes.map(t => <option key={t} value={t}>{DOC_TYPE_LABELS[locale]?.[t] || t}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="legal-submitted-by">{t('legal.system.submittedBy')}</label>
                  <input id="legal-submitted-by" className="form-input" value={form.submitted_by} onChange={e => handleChange('submitted_by', e.target.value)} />
                </div>
              </div>

              {isEdit && (
                <div className="form-group">
                  <label className="form-label" htmlFor="legal-status">{t('common.status')}</label>
                  <select id="legal-status" className="form-select" value={form.status} onChange={e => handleChange('status', e.target.value)}>
                    <option value="pending">{t('legal.system.pending')}</option>
                    <option value="verified">{t('legal.system.verified')}</option>
                    <option value="rejected">{t('legal.system.rejected')}</option>
                  </select>
                </div>
              )}

              <div className="form-group">
                <label className="form-label" htmlFor="legal-description">{t('common.description')}</label>
                <textarea id="legal-description" className="form-textarea" value={form.description} onChange={e => handleChange('description', e.target.value)} />
              </div>

              {error && <div className="alert alert-danger">{error}</div>}
            </div>
          </fieldset></form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t(readOnly ? 'common.close' : 'common.cancel')}</button>
          {!readOnly && <button type="submit" form="legal-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>}
        </div>
      </div>
    </div>
  );
}

export default Legal;
