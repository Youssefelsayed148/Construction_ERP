import { formatDate as sharedDate, localizedName } from '../utils/formatters';
import { errorMessage } from '../utils/errorMessage';
import { ErrorState } from '../components/common/States';
import { projectCan } from '../utils/projectActions';
import { translateEnum } from '../i18n/enums';
import { projectApi as fetchApi } from '../components/project/projectApi';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useLocale } from '../hooks/useLocale';
import LoadMore from '../components/common/LoadMore';
import useProjectSection from '../components/project/useProjectSection';
import { Plus, Search, X, FileText, FolderOpen, MessageSquare, PackageCheck, History, CheckCircle, XCircle, Upload, Download, AlertTriangle, Send, Replace } from 'lucide-react';
import { RegisterTab, TransmittalsTab, CorrespondenceTab, DocSearchTab } from './DocControlExtended';
import DocumentUpload from '../components/DocumentUpload';
import { openProtectedFile } from '../components/ProtectedMedia';
import RecordSelect from '../components/project/RecordSelect';
import WorkPackageSelect from '../components/project/WorkPackageSelect';
import { notifyError } from '../components/common/Toast';

const API_BASE_URL = (process.env.REACT_APP_API_URL || '').replace(/\/$/, '');
const API_URL = `${API_BASE_URL}/api`;

const formatDate = sharedDate;

const DOC_STATUS_LABELS = {
  en: { draft: 'Draft', review: 'In Review', submitted: 'Waiting for approval', approved: 'Approved', awaiting_acknowledgement: 'Waiting for acknowledgement', acknowledged: 'Acknowledged', rejected: 'Rejected', archived: 'Archived' },
  ar: { draft: 'مسودة', review: 'قيد المراجعة', submitted: 'بانتظار الاعتماد', approved: 'معتمد', awaiting_acknowledgement: 'بانتظار الإقرار بالاستلام', acknowledged: 'تم الإقرار بالاستلام', rejected: 'مرفوض', archived: 'مؤرشف' }
};
const DOC_STATUS_BADGE = { draft: 'badge-info', review: 'badge-warning', submitted: 'badge-warning', approved: 'badge-success', awaiting_acknowledgement: 'badge-warning', acknowledged: 'badge-success', rejected: 'badge-danger', archived: 'badge-info' };

const DOC_TYPE_LABELS = {
  en: { drawing: 'Drawing', contract: 'Contract', report: 'Report', photo: 'Photo', rfi: 'RFI', other: 'Other' },
  ar: { drawing: 'رسم هندسي', contract: 'عقد', report: 'تقرير', photo: 'صورة', rfi: 'طلب معلومات', other: 'أخرى' }
};

// An approved document stays in force until something approved takes its place; the API holds the same rule.
const inForce = (doc) => doc.approved_version_id != null || ['approved', 'awaiting_acknowledgement', 'acknowledged'].includes(doc.status);
const isReplaced = (doc) => doc.doc_status === 'superseded';

const RFI_STATUS_LABELS = {
  en: { draft: 'Draft', submitted: 'Submitted', open: 'Open', coordinator: 'Coordinator review', discipline_review: 'Discipline review', answered: 'Answered', acknowledged: 'Acknowledged', closed: 'Closed' },
  ar: { draft: 'مسودة', submitted: 'مقدم', open: 'مفتوح', coordinator: 'مراجعة المنسق', discipline_review: 'مراجعة التخصص', answered: 'تمت الإجابة', acknowledged: 'تم الاستلام', closed: 'مغلق' }
};
const RFI_STATUS_BADGE = { draft: 'badge-info', submitted: 'badge-warning', open: 'badge-warning', coordinator: 'badge-warning', discipline_review: 'badge-warning', answered: 'badge-success', acknowledged: 'badge-success', closed: 'badge-info' };
// The revisioned response register only accepts the stage that follows the record's current status.
const RFI_NEXT_STAGES = {
  draft: ['coordinator'], submitted: ['coordinator'], open: ['coordinator'], coordinator: ['discipline_review'],
  discipline_review: ['discipline_review', 'official_response'], answered: ['acknowledgement'],
};

const SUBMITTAL_TYPE_LABELS = {
  en: { material: 'Material', shop_drawing: 'Shop Drawing', sample: 'Sample', method: 'Method Statement' },
  ar: { material: 'مواد', shop_drawing: 'رسم تنفيذي', sample: 'عينة', method: 'بيان طريقة' }
};
const SUBMITTAL_STATUS_LABELS = {
  en: { submitted: 'Submitted', internal_technical_review: 'Internal technical review', pm: 'Project manager review', consultant_coordinator: 'Consultant coordinator review', reviewer: 'Reviewer review', resubmit_required: 'Resubmission required', closed: 'Closed' },
  ar: { submitted: 'مقدم', internal_technical_review: 'المراجعة الفنية الداخلية', pm: 'مراجعة مدير المشروع', consultant_coordinator: 'مراجعة منسق الاستشاري', reviewer: 'مراجعة المراجع', resubmit_required: 'يلزم إعادة التقديم', closed: 'مغلق' }
};
const SUBMITTAL_STATUS_BADGE = { submitted: 'badge-info', internal_technical_review: 'badge-warning', pm: 'badge-warning', consultant_coordinator: 'badge-warning', reviewer: 'badge-warning', resubmit_required: 'badge-danger', closed: 'badge-success' };
const SUBMITTAL_NEXT_STAGES = {
  submitted: ['internal_technical_review'], internal_technical_review: ['pm'], pm: ['consultant_coordinator'],
  consultant_coordinator: ['reviewer'], reviewer: ['reviewer', 'response'],
};

function ProjectDocuments() {
  const { id } = useParams();
  const { t, locale } = useLocale();
  const tab = useProjectSection(id, 'documents');

  return (
    <div className="page-container">
      {tab === 'library' && <LibraryTab projectId={id} locale={locale} t={t} />}
      {tab === 'rfis' && <RfisTab projectId={id} locale={locale} t={t} />}
      {tab === 'submittals' && <SubmittalsTab projectId={id} locale={locale} t={t} />}
      {tab === 'register' && <RegisterTab projectId={id} locale={locale} t={t} />}
      {tab === 'transmittals' && <TransmittalsTab projectId={id} locale={locale} t={t} />}
      {tab === 'correspondence' && <CorrespondenceTab projectId={id} locale={locale} t={t} />}
      {tab === 'search' && <DocSearchTab projectId={id} locale={locale} t={t} />}
    </div>
  );
}

// ============ DOCUMENT LIBRARY ============

function LibraryTab({ projectId, locale, t }) {
  const can = projectCan(projectId);
  const [documents, setDocuments] = useState([]);
  const documentsLength = useRef(0); documentsLength.current = documents.length;
  const canFile = can('POST /documents/upload');
  const [categories, setCategories] = useState([]);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showUpload, setShowUpload] = useState(false);
  const [versionDoc, setVersionDoc] = useState(null);
  const [historyDoc, setHistoryDoc] = useState(null);
  const [replaceDoc, setReplaceDoc] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadFailed(false);
    try {
      const params = new URLSearchParams({ project_id: projectId });
      params.set('limit', '200'); params.set('offset', String(append ? documentsLength.current : 0));
      if (categoryFilter) params.append('category_id', categoryFilter);
      if (searchQuery) params.append('search', searchQuery);
      const res = await fetchApi(`${API_URL}/docs/documents?${params}`);
      if (res.success) { setDocuments(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { if (!append) setDocuments([]); setLoadFailed(true); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [projectId, categoryFilter, searchQuery]);

  const loadCategories = useCallback(async () => {
    try {
      const res = await fetchApi(`${API_URL}/docs/categories`);
      setCategories(res.data || []); setCategoriesFailed(false);
    } catch (e) { setCategoriesFailed(true); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadCategories(); }, [loadCategories]);

  const openFile = (url) => openProtectedFile(url).catch(error => notifyError(errorMessage(error, t)));

  const act = async (docId, action) => {
    setBusyId(docId); setNotice('');
    try {
      await fetchApi(`${API_URL}/docs/documents/${docId}/${action}`, { method: 'POST' });
      if (action === 'submit') setNotice(t('documentControl.system.submitted'));
      load();
    } catch (e) { notifyError(errorMessage(e, t)); } finally { setBusyId(null); }
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: '12px', marginBottom: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--color-surface)', padding: '8px 12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-surface-raised)', minWidth: '240px' }}>
          <Search size={14} style={{ color: 'var(--color-text-secondary)' }} />
          <input className="form-input" style={{ background: 'transparent', border: 'none', padding: 0, flex: 1 }}
            value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('documentControl.system.search2')} />
          {searchQuery && <button onClick={() => setSearchQuery('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-text-secondary)' }}><X size={14} /></button>}
        </div>
        <select className="form-select" style={{ maxWidth: '200px' }} value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
          <option value="">{t('documentControl.system.allCategories')}</option>
          {categories.map(c => <option key={c.id} value={c.id}>{translateEnum(t, 'documentCategory', c.name)}</option>)}
        </select>
        <div style={{ flex: 1 }} />
        {can('POST /docs/documents') && canFile && <button className="btn btn-primary" onClick={() => setShowUpload(true)}>
          <Plus size={16} />
          {t('documentControl.system.uploadDocument')}
        </button>}
      </div>

      {notice && <p className="alert alert-success" role="status">{notice}</p>}
      {categoriesFailed && !loadFailed && <ErrorState message={t('documentControl.system.categoriesFailed')} onRetry={loadCategories} />}
      {loadFailed && <ErrorState onRetry={() => load()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}><span className="spinner" /></div>
      ) : documents.length === 0 ? !loadFailed && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <FolderOpen size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('documentControl.system.noDocuments')}</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>{t('documentControl.register.title')}</th>
                <th>{t('documentControl.system.category')}</th>
                <th>{t('documentControl.register.type')}</th>
                <th>{t('documentControl.system.ver')}</th>
                <th>{t('common.status')}</th>
                <th>{t('documentControl.system.updated')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {documents.map(doc => (
                <tr key={doc.id} data-item-id={doc.id}>
                  <td style={{ fontWeight: 500 }}>
                    <a href="#open-file" onClick={e => { e.preventDefault(); openFile(doc.file_url); }} style={{ color: 'var(--color-accent)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <FileText size={14} />
                      {doc.title}
                    </a>
                    {doc.description && <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>{doc.description}</div>}
                    {/* Phase 21: prominent superseded-revision warning */}
                    {isReplaced(doc) && (
                      <div className="badge badge-danger" style={{ marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <AlertTriangle size={12} />
                        {t('documentControl.system.supersededDoNotUseForConstruction')}
                      </div>
                    )}
                    {isReplaced(doc) && doc.superseded_by_title && <div style={{ fontSize: '12px', marginTop: 4 }}>
                      {t('documentControl.system.replacedBy', { title: [doc.superseded_by_number, doc.superseded_by_title].filter(Boolean).join(' · ') })}
                    </div>}
                    {/* The title opens the approved file; a newer revision under approval is opened on purpose. */}
                    {doc.pending_file_url && (
                      <div style={{ fontSize: '12px', marginTop: 4, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                        <span className="badge badge-warning">{t('documentControl.system.approvedRevisionInForce', { version: doc.approved_version_no })}</span>
                        <button className="btn" style={{ padding: '2px 8px', fontSize: '12px' }} onClick={() => openFile(doc.pending_file_url)}>
                          {t('documentControl.system.openPendingRevision', { version: doc.pending_version_no })}
                        </button>
                      </div>
                    )}
                    {doc.doc_number && (
                      <div style={{ fontSize: '12px', fontFamily: 'monospace', color: 'var(--color-text-secondary)', marginTop: 4 }}>
                        {doc.doc_number}{doc.revision_code ? ` · ${doc.revision_code}` : ''}
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: '13px' }}>{translateEnum(t, 'documentCategory', doc.category_name) || '-'}</td>
                  <td style={{ fontSize: '13px' }}>{DOC_TYPE_LABELS[locale]?.[doc.document_type] || doc.document_type}</td>
                  <td style={{ fontFamily: 'monospace' }}>{t('documentControl.system.v')}{doc.version}</td>
                  <td><span className={`badge ${DOC_STATUS_BADGE[doc.status]}`}>{DOC_STATUS_LABELS[locale]?.[doc.status] || doc.status}</span></td>
                  <td style={{ fontFamily: 'monospace', fontSize: '13px' }}>{formatDate(doc.updated_at)}</td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', minWidth: '132px' }}>
                      {!isReplaced(doc) && ['draft', 'rejected'].includes(doc.status) && can('POST /docs/documents/:id/submit') && <button className="btn btn-primary" style={{ padding: '6px 10px' }}
                        title={t('documentControl.system.submitForReview')} aria-label={t('documentControl.system.submitForReview')} disabled={busyId === doc.id} onClick={() => act(doc.id, 'submit')}>
                        <Send size={14} />
                      </button>}
                      {!isReplaced(doc) && (['draft', 'review', 'submitted'].includes(doc.status) || (doc.status === 'approved' && doc.pending_file_url)) && (
                        <>
                          {can('POST /docs/documents/:id/approve') && <button className="btn btn-success" style={{ padding: '6px 10px' }} title={t('documentControl.system.approve')} disabled={busyId === doc.id} onClick={() => act(doc.id, 'approve')}>
                            <CheckCircle size={14} />
                          </button>}
                          {can('POST /docs/documents/:id/reject') && <button className="btn btn-danger" style={{ padding: '6px 10px' }} title={t('documentControl.system.reject')} disabled={busyId === doc.id} onClick={() => act(doc.id, 'reject')}>
                            <XCircle size={14} />
                          </button>}
                        </>
                      )}
                      {can('POST /docs/documents/:id/versions') && canFile && <button className="btn" style={{ padding: '6px 10px' }} title={t('documentControl.system.newVersion')} onClick={() => setVersionDoc(doc)}>
                        <Upload size={14} />
                      </button>}
                      {!isReplaced(doc) && doc.status !== 'archived' && can('POST /docs/documents/:id/supersede') && <button className="btn" style={{ padding: '6px 10px' }}
                        title={t('documentControl.system.replace')} aria-label={t('documentControl.system.replace')} disabled={busyId === doc.id} onClick={() => setReplaceDoc(doc)}>
                        <Replace size={14} />
                      </button>}
                      <button className="btn" style={{ padding: '6px 10px' }} title={t('documentControl.system.versionHistory')} onClick={() => setHistoryDoc(doc)}>
                        <History size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showUpload && <UploadDocModal projectId={projectId} categories={categories} locale={locale} t={t} onClose={() => setShowUpload(false)} onSave={load} />}
      {versionDoc && <NewVersionModal doc={versionDoc} locale={locale} t={t} onClose={() => setVersionDoc(null)} onSave={load} />}
      {replaceDoc && <ReplaceDocModal projectId={projectId} doc={replaceDoc} t={t} onClose={() => setReplaceDoc(null)}
        onSave={() => { setReplaceDoc(null); setNotice(t('documentControl.system.replaced')); load(); }} />}
      {historyDoc && <VersionHistoryModal doc={historyDoc} locale={locale} t={t} onClose={() => setHistoryDoc(null)} />}
      <LoadMore loadedCount={documents.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => load({ append: true })} />
    </div>
  );
}

function UploadDocModal({ projectId, categories, locale, t, onClose, onSave }) {
  const may = projectCan(projectId);
  const [form, setForm] = useState({
    title: '', description: '', document_type: 'drawing', doc_type: 'drawing', discipline: 'general',
    category_id: '', tags: '', issue_date: '', review_due_date: '', confidentiality: 'internal',
    portal_visibility: 'internal', project_location_id: '', package: '', originator_organization_id: '', recipient_organization_id: '',
  });
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) { setError(t('documentControl.system.chooseAFileFirst')); return; }
    setSaving(true); setError('');
    try {
      const body = {
        project_id: Number(projectId),
        category_id: form.category_id ? Number(form.category_id) : null,
        title: form.title,
        description: form.description,
        document_type: form.document_type,
        file_url: file.file_url,
        file_type: file.file_type,
        file_size_bytes: file.file_size_bytes,
        tags: form.tags ? form.tags.split(',').map(s => s.trim()).filter(Boolean) : [],
        doc_type: form.doc_type,
        discipline: form.discipline,
        issue_date: form.issue_date || null,
        review_due_date: form.review_due_date || null,
        confidentiality: form.confidentiality,
        portal_visibility: form.portal_visibility,
        project_location_id: form.project_location_id ? Number(form.project_location_id) : null,
        package: form.package || null,
        originator_organization_id: form.originator_organization_id ? Number(form.originator_organization_id) : null,
        recipient_organization_id: form.recipient_organization_id ? Number(form.recipient_organization_id) : null,
      };
      const res = await fetchApi(`${API_URL}/docs/documents`, { method: 'POST', body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else setError(res.error || 'Save failed');
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('documentControl.system.uploadDocument')}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('documentControl.register.title')} *</label>
                <input className="form-input" value={form.title} onChange={e => handleChange('title', e.target.value)} required />
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('documentControl.system.category')}</label>
                  <select className="form-select" value={form.category_id} onChange={e => handleChange('category_id', e.target.value)}>
                    <option value="">-</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{translateEnum(t, 'documentCategory', c.name)}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('documentControl.register.type')}</label>
                  <select className="form-select" value={form.document_type} onChange={e => handleChange('document_type', e.target.value)}>
                    {['drawing', 'contract', 'report', 'photo', 'other'].map(dt => <option key={dt} value={dt}>{DOC_TYPE_LABELS[locale]?.[dt] || dt}</option>)}
                  </select>
                </div>
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <label className="form-group">{t('documentControl.register.controlledType')}
                  <select className="form-select" value={form.doc_type} onChange={e => handleChange('doc_type', e.target.value)}>
                    {['drawing', 'specification', 'contract', 'report', 'method_statement', 'as_built', 'o_m', 'other'].map(type => <option key={type} value={type}>{t(`documentControl.register.types.${type}`)}</option>)}
                  </select>
                </label>
                <label className="form-group">{t('documentControl.register.discipline')}
                  <select className="form-select" value={form.discipline} onChange={e => handleChange('discipline', e.target.value)}>
                    {['architectural', 'structural', 'civil', 'mechanical', 'electrical', 'plumbing', 'hvac', 'fire', 'general'].map(discipline => <option key={discipline} value={discipline}>{t(`documentControl.register.disciplines.${discipline}`)}</option>)}
                  </select>
                </label>
                <label className="form-group">{t('documentControl.register.issueDate')}<input className="form-input" type="date" value={form.issue_date} onChange={e => handleChange('issue_date', e.target.value)} /></label>
                <label className="form-group">{t('documentControl.register.reviewDue')}<input className="form-input" type="date" value={form.review_due_date} onChange={e => handleChange('review_due_date', e.target.value)} /></label>
                <label className="form-group">{t('documentControl.register.confidentiality')}
                  <select className="form-select" value={form.confidentiality} onChange={e => handleChange('confidentiality', e.target.value)}>
                    {['public', 'internal', 'confidential', 'restricted'].map(level => <option key={level} value={level}>{t(`documentControl.register.confidentialityLevels.${level}`)}</option>)}
                  </select>
                </label>
                <label className="form-group">{t('documentControl.register.visibility')}
                  <select className="form-select" value={form.portal_visibility} onChange={e => handleChange('portal_visibility', e.target.value)}>
                    {['internal', 'client', 'consultant', 'subcontractor', 'all_external'].map(level => <option key={level} value={level}>{t(`documentControl.register.visibilityLevels.${level}`)}</option>)}
                  </select>
                </label>
                {may('GET /locations/project/:projectId') && <RecordSelect id="document-location" label={t('documentControl.register.locationId')} value={form.project_location_id} onChange={value => handleChange('project_location_id', value)}
                  keep={row => row.is_active !== false}
                  load={offset => fetchApi(`${API_URL}/locations/project/${projectId}?limit=200&offset=${offset}`)} labelOf={row => [row.code, localizedName(row, locale)].filter(Boolean).join(' - ')} />}
                <label className="form-group">{t('documentControl.register.package')}<input className="form-input" maxLength="150" value={form.package} onChange={e => handleChange('package', e.target.value)} /></label>
                <RecordSelect id="document-originator" label={t('documentControl.register.originatorId')} value={form.originator_organization_id} onChange={value => handleChange('originator_organization_id', value)}
                  load={offset => fetchApi(`${API_URL}/docs/transmittal-recipients?project_id=${projectId}&limit=200&offset=${offset}`)} labelOf={row => row.name} />
                <RecordSelect id="document-recipient" label={t('documentControl.register.recipientId')} value={form.recipient_organization_id} onChange={value => handleChange('recipient_organization_id', value)}
                  load={offset => fetchApi(`${API_URL}/docs/transmittal-recipients?project_id=${projectId}&limit=200&offset=${offset}`)} labelOf={row => row.name} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('common.description')}</label>
                <textarea className="form-textarea" value={form.description} onChange={e => handleChange('description', e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label">{t('documentControl.system.tagsCommaSeparated')}</label>
                <input className="form-input" value={form.tags} onChange={e => handleChange('tags', e.target.value)} placeholder={t('documentControl.system.structuralRevB')} />
              </div>
              <DocumentUpload locale={locale} multiple={false}
                label={t('documentControl.system.file')}
                onUploaded={f => setFile(f)} />
              {error && <div className="alert alert-danger">{error}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

function NewVersionModal({ doc, locale, t, onClose, onSave }) {
  const [file, setFile] = useState(null);
  const [changeDescription, setChangeDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) { setError(t('documentControl.system.chooseAFileFirst')); return; }
    setSaving(true); setError('');
    try {
      const res = await fetchApi(`${API_URL}/docs/documents/${doc.id}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          file_url: file.file_url, file_type: file.file_type,
          file_size_bytes: file.file_size_bytes, change_description: changeDescription,
        }),
      });
      if (res.success) { onSave(); onClose(); }
      else setError(res.error || 'Save failed');
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('documentControl.system.newVersion2', { title: doc.title })}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>
              {t('documentControl.system.currentVersionVWillBecomeV', { version: doc.version, value: doc.version + 1 })}
            </p>
            <div className="form-group">
              <label className="form-label">{t('documentControl.system.changeDescription')}</label>
              <textarea className="form-textarea" value={changeDescription} onChange={e => setChangeDescription(e.target.value)} />
            </div>
            <DocumentUpload locale={locale} multiple={false}
              label={t('documentControl.system.newFile')}
              onUploaded={f => setFile(f)} />
            {error && <div className="alert alert-danger">{error}</div>}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

function ReplaceDocModal({ projectId, doc, t, onClose, onSave }) {
  const [replacementId, setReplacementId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError(null);
    try {
      await fetchApi(`${API_URL}/docs/documents/${doc.id}/supersede`, { method: 'POST', body: JSON.stringify({ replacement_document_id: Number(replacementId) }) });
      onSave();
    } catch (err) { setError(err); setSaving(false); }
  };
  return (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="replace-document-title" onSubmit={handleSubmit} onClick={e => e.stopPropagation()}>
        <div className="modal-header"><h3 className="modal-title" id="replace-document-title">{t('documentControl.system.replaceTitle', { title: doc.title })}</h3></div>
        <div className="modal-body">
          <p>{t('documentControl.system.replaceHelp')}</p>
          {inForce(doc) && <p>{t('documentControl.system.replaceApprovedHelp')}</p>}
          <RecordSelect id="document-replacement" required label={t('documentControl.system.replacement')} value={replacementId} onChange={setReplacementId}
            keep={row => row.id !== doc.id && !isReplaced(row) && row.status !== 'archived' && (!inForce(doc) || inForce(row))}
            load={offset => fetchApi(`${API_URL}/docs/documents?project_id=${projectId}&limit=200&offset=${offset}`)}
            labelOf={row => [row.doc_number, row.title, `${t('documentControl.system.v')}${row.version}`].filter(Boolean).join(' · ')} />
          {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-danger" disabled={saving || !replacementId}>{saving ? <span className="spinner" /> : t('documentControl.system.replaceConfirm')}</button>
        </div>
      </form>
    </div>
  );
}

function VersionHistoryModal({ doc, locale, t, onClose }) {
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    setLoading(true); setLoadFailed(false);
    fetchApi(`${API_URL}/docs/documents/${doc.id}`)
      .then(res => setVersions(res.data.versions || []))
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, [doc.id]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('documentControl.system.versionHistory2', { title: doc.title })}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          {loading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '20px' }}><span className="spinner" /></div>
          ) : loadFailed ? <ErrorState onRetry={load} /> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {versions.map(v => (
                <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', fontSize: '13px' }}>
                  <span className="badge badge-info" style={{ fontFamily: 'monospace' }}>{t('documentControl.system.v')}{v.version_no}</span>
                  <div style={{ flex: 1 }}>
                    <div>{v.change_description || '-'}</div>
                    <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
                      {v.uploaded_by_name || ''} — {formatDate(v.created_at)}
                    </div>
                  </div>
                  <a className="btn" style={{ padding: '6px 10px' }} href="#open-file" onClick={e => { e.preventDefault(); openProtectedFile(v.file_url).catch(error => notifyError(errorMessage(error, t))); }} title={t('documentControl.system.download')}>
                    <Download size={14} />
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============ RFIs ============

function RfisTab({ projectId, locale, t }) {
  const can = projectCan(projectId);
  const [rfis, setRfis] = useState([]);
  const rfisLength = useRef(0); rfisLength.current = rfis.length;
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [respondTo, setRespondTo] = useState(null);

  const load = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadFailed(false);
    try {
      const params = new URLSearchParams({ project_id: projectId, limit: '200', offset: String(append ? rfisLength.current : 0) });
      const res = await fetchApi(`${API_URL}/docs/rfis?${params}`);
      if (res.success) { setRfis(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { if (!append) setRfis([]); setLoadFailed(true); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const closeRfi = async (rfi) => {
    try {
      // Acknowledged answers are closed by the response register; answered-only ones by document control.
      const base = rfi.status === 'acknowledged' ? 'consultant' : 'docs';
      await fetchApi(`${API_URL}/${base}/rfis/${rfi.id}/close`, { method: 'POST' });
      load();
    } catch (e) { notifyError(errorMessage(e, t)); }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
        {can('POST /docs/rfis') && <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <Plus size={16} />
          {t('documentControl.system.raiseRfi')}
        </button>}
      </div>

      {loadFailed && <ErrorState onRetry={() => load()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}><span className="spinner" /></div>
      ) : rfis.length === 0 ? !loadFailed && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <MessageSquare size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('documentControl.system.noRfis')}</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('documentControl.system.subject')}</th>
                <th>{t('common.status')}</th>
                <th>{t('documentControl.system.due')}</th>
                <th>{t('documentControl.system.raisedBy')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {rfis.map(r => (
                <tr key={r.id} data-item-id={r.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{r.rfi_number}</td>
                  <td style={{ fontWeight: 500 }}>
                    {r.subject}
                    {r.question && <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>{r.question}</div>}
                    {(r.project_location_name || r.work_package_code || r.cost_impact != null || r.schedule_impact_days != null) && <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                      {[r.project_location_name && `${t('documentControl.rfiImpacts.location')}: ${r.project_location_name}`,
                        r.work_package_code && `${t('documentControl.rfiImpacts.workPackage')}: ${r.work_package_code}`,
                        r.cost_impact != null && `${t('documentControl.rfiImpacts.cost')}: ${r.cost_impact}`,
                        r.schedule_impact_days != null && `${t('documentControl.rfiImpacts.schedule')}: ${r.schedule_impact_days}`].filter(Boolean).join(' · ')}
                    </div>}
                    {r.answer && <div style={{ fontSize: '12px', color: 'var(--color-success)', marginTop: '2px' }}>↳ {r.answer}</div>}
                  </td>
                  <td><span className={`badge ${RFI_STATUS_BADGE[r.status]}`}>{RFI_STATUS_LABELS[locale]?.[r.status] || r.status}</span></td>
                  <td style={{ fontFamily: 'monospace', fontSize: '13px' }}>
                    {formatDate(r.due_date)}
                    {r.is_overdue && <span className="badge badge-danger" style={{ marginLeft: '6px' }}>{t('documentControl.system.overdue')}</span>}
                  </td>
                  <td style={{ fontSize: '13px' }}>{r.raised_by_name || '-'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {can('POST /consultant/rfis/:id/response') && RFI_NEXT_STAGES[r.status] && (
                        <button className="btn btn-success" style={{ padding: '6px 10px', fontSize: '12px' }} onClick={() => setRespondTo(r)}>
                          {r.status === 'answered' ? t('portals.quickActions.stages.acknowledgement') : t('documentControl.system.answer')}
                        </button>
                      )}
                      {((r.status === 'answered' && can('POST /docs/rfis/:id/close')) || (r.status === 'acknowledged' && can('POST /consultant/rfis/:id/close'))) && (
                        <button className="btn" style={{ padding: '6px 10px', fontSize: '12px' }} onClick={() => closeRfi(r)}>
                          {t('documentControl.system.close')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && <RfiModal projectId={projectId} locale={locale} t={t} onClose={() => setShowModal(false)} onSave={load} />}
      {respondTo && <RfiRespondModal rfi={respondTo} locale={locale} t={t} onClose={() => setRespondTo(null)} onSave={load} />}
      <LoadMore loadedCount={rfis.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => load({ append: true })} />
    </div>
  );
}

function RfiModal({ projectId, locale, t, onClose, onSave }) {
  const [form, setForm] = useState({ subject: '', question: '', category: '', priority: 'normal', due_date: '', project_location_id: '', work_package_id: null, cost_impact: '', schedule_impact_days: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [locationOptions, setLocationOptions] = useState({ loading: true, failed: false, rows: [] });

  const pickLocation = projectCan(projectId)('GET /locations/project/:projectId');
  const loadLocations = useCallback(() => {
    if (!pickLocation) return;
    setLocationOptions({ loading: true, failed: false, rows: [] });
    fetchApi(`${API_URL}/locations/project/${projectId}`)
      .then((res) => setLocationOptions({ loading: false, failed: false, rows: (res.data || []).filter((row) => row.is_active !== false) }))
      .catch(() => setLocationOptions({ loading: false, failed: true, rows: [] }));
  }, [projectId, pickLocation]);
  useEffect(() => { loadLocations(); }, [loadLocations]);

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const body = {
        ...form, project_id: Number(projectId),
        project_location_id: form.project_location_id ? Number(form.project_location_id) : null,
        cost_impact: form.cost_impact === '' ? null : Number(form.cost_impact),
        schedule_impact_days: form.schedule_impact_days === '' ? null : Number(form.schedule_impact_days),
      };
      if (!body.due_date) delete body.due_date;
      const res = await fetchApi(`${API_URL}/docs/rfis`, { method: 'POST', body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else setError(res.error || 'Save failed');
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('documentControl.system.raiseRfi')}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('documentControl.system.subject')} *</label>
                <input className="form-input" value={form.subject} onChange={e => handleChange('subject', e.target.value)} required />
              </div>
              <div className="form-group">
                <label className="form-label">{t('documentControl.system.question')}</label>
                <textarea className="form-textarea" value={form.question} onChange={e => handleChange('question', e.target.value)} />
              </div>
              <div className="responsive-grid responsive-grid--three" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('documentControl.system.category')}</label>
                  <input className="form-input" value={form.category} onChange={e => handleChange('category', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('documentControl.system.priority')}</label>
                  <select className="form-select" value={form.priority} onChange={e => handleChange('priority', e.target.value)}>
                    {['low', 'normal', 'high', 'urgent'].map(p => <option key={p} value={p}>{translateEnum(t, 'priority', p)}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('documentControl.system.dueDate')}</label>
                  <input className="form-input" type="date" value={form.due_date} onChange={e => handleChange('due_date', e.target.value)} />
                </div>
              </div>
              {pickLocation && <div className="form-group">
                <label className="form-label">{t('documentControl.rfiImpacts.location')}</label>
                <select className="form-select" value={form.project_location_id} disabled={locationOptions.loading || locationOptions.failed} onChange={e => handleChange('project_location_id', e.target.value)}>
                  <option value="">{t('documentControl.rfiImpacts.none')}</option>
                  {locationOptions.rows.map((location) => <option key={location.id} value={location.id}>{location.code ? `${location.code} · ` : ''}{location.name || location.name_en || location.name_ar}</option>)}
                </select>
                {locationOptions.loading && <small role="status">{t('documentControl.rfiImpacts.loading')}</small>}
                {locationOptions.failed && <ErrorState message={t('documentControl.rfiImpacts.locationsUnavailable')} onRetry={loadLocations} />}
              </div>}
              <div className="form-group">
                <label className="form-label" htmlFor="rfi-work-package">{t('documentControl.rfiImpacts.workPackage')}</label>
                <WorkPackageSelect id="rfi-work-package" projectId={projectId} value={form.work_package_id} onChange={(value) => handleChange('work_package_id', value)} className="form-select" />
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group"><label className="form-label">{t('documentControl.rfiImpacts.cost')}</label><input className="form-input" type="number" step="0.01" value={form.cost_impact} onChange={e => handleChange('cost_impact', e.target.value)} /></div>
                <div className="form-group"><label className="form-label">{t('documentControl.rfiImpacts.schedule')}</label><input className="form-input" type="number" step="1" value={form.schedule_impact_days} onChange={e => handleChange('schedule_impact_days', e.target.value)} /></div>
              </div>
              {error && <div className="alert alert-danger">{error}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

function RfiRespondModal({ rfi, locale, t, onClose, onSave }) {
  const stages = RFI_NEXT_STAGES[rfi.status] || [];
  const [stage, setStage] = useState(stages[stages.length - 1] || '');
  const [answer, setAnswer] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const res = await fetchApi(`${API_URL}/consultant/rfis/${rfi.id}/response`, { method: 'POST', body: JSON.stringify({ stage, body: answer.trim(), revision: Number(rfi.revision || 1) }) });
      if (res.success) { onSave(); onClose(); }
      else setError(res.error || 'Save failed');
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{rfi.rfi_number} — {rfi.subject}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {rfi.question && <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>{rfi.question}</p>}
            <div className="form-group">
              <label className="form-label">{t('portals.quickActions.stage')}</label>
              <select className="form-select" value={stage} onChange={e => setStage(e.target.value)}>
                {stages.map(value => <option key={value} value={value}>{t(`portals.quickActions.stages.${value}`)}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">{t('documentControl.system.answer2')} *</label>
              <textarea className="form-textarea" value={answer} onChange={e => setAnswer(e.target.value)} required />
            </div>
            {error && <div className="alert alert-danger">{error}</div>}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving || !answer.trim()}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============ SUBMITTALS ============

function SubmittalsTab({ projectId, locale, t }) {
  const can = projectCan(projectId);
  const [submittals, setSubmittals] = useState([]);
  const submittalsLength = useRef(0); submittalsLength.current = submittals.length;
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [responseTarget, setResponseTarget] = useState(null);

  const load = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadFailed(false);
    try {
      const params = new URLSearchParams({ project_id: projectId, limit: '200', offset: String(append ? submittalsLength.current : 0) });
      const res = await fetchApi(`${API_URL}/docs/submittals?${params}`);
      if (res.success) { setSubmittals(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { if (!append) setSubmittals([]); setLoadFailed(true); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
        {can('POST /docs/submittals') && <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <Plus size={16} />
          {t('documentControl.system.newSubmittal')}
        </button>}
      </div>

      {loadFailed && <ErrorState onRetry={() => load()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}><span className="spinner" /></div>
      ) : submittals.length === 0 ? !loadFailed && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <PackageCheck size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('documentControl.system.noSubmittals')}</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('documentControl.register.title')}</th>
                <th>{t('documentControl.register.type')}</th>
                <th>{t('common.status')}</th>
                <th>{t('documentControl.system.submittedTo')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {submittals.map(s => (
                <tr key={s.id} data-item-id={s.id}>
                  <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{s.submittal_number}</td>
                  <td style={{ fontWeight: 500 }}>
                    {s.title}
                    {s.response && <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>↳ {s.response}</div>}
                  </td>
                  <td style={{ fontSize: '13px' }}>{SUBMITTAL_TYPE_LABELS[locale]?.[s.submittal_type] || s.submittal_type}</td>
                  <td><span className={`badge ${SUBMITTAL_STATUS_BADGE[s.status]}`}>{SUBMITTAL_STATUS_LABELS[locale]?.[s.status] || s.status}</span></td>
                  <td style={{ fontSize: '13px' }}>{s.submitted_to || '-'}</td>
                  <td>
                    {can('POST /consultant/submittals/:id/response') && SUBMITTAL_NEXT_STAGES[s.status] && (
                      <button className="btn" style={{ padding: '6px 10px', fontSize: '12px' }} onClick={() => setResponseTarget(s)}>
                        {t('documentControl.system.review')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showModal && <SubmittalModal projectId={projectId} locale={locale} t={t} onClose={() => setShowModal(false)} onSave={load} />}
      {responseTarget && <SubmittalResponseModal submittal={responseTarget} t={t} onClose={() => setResponseTarget(null)} onSave={load} />}
      <LoadMore loadedCount={submittals.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => load({ append: true })} />
    </div>
  );
}

function SubmittalResponseModal({ submittal, t, onClose, onSave }) {
  const stages = SUBMITTAL_NEXT_STAGES[submittal.status] || [];
  const [form, setForm] = useState({ stage: stages[stages.length - 1] || '', response_code: 'A', comments: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const res = await fetchApi(`${API_URL}/consultant/submittals/${submittal.id}/response`, {
        method: 'POST', body: JSON.stringify({
          stage: form.stage, comments: form.comments.trim(), revision: Number(submittal.revision_number || 1),
          ...(form.stage === 'response' ? { response_code: form.response_code } : {}),
        }),
      });
      if (res.success) { onSave(); onClose(); }
      else setError(res.error || 'Save failed');
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{submittal.submittal_number} — {submittal.title}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="form-group">
              <label className="form-label">{t('portals.quickActions.stage')}</label>
              <select className="form-select" name="stage" value={form.stage} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>
                {stages.map(value => <option key={value} value={value}>{t(`portals.quickActions.stages.${value}`)}</option>)}
              </select>
            </div>
            {form.stage === 'response' && (
              <div className="form-group">
                <label className="form-label">{t('portals.quickActions.responseCode')}</label>
                <select className="form-select" name="response_code" value={form.response_code} onChange={e => setForm(f => ({ ...f, response_code: e.target.value }))}>
                  {['A', 'B', 'C', 'D'].map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              </div>
            )}
            <div className="form-group">
              <label className="form-label">{t('portals.quickActions.comments')}</label>
              <textarea className="form-textarea" value={form.comments} onChange={e => setForm(f => ({ ...f, comments: e.target.value }))} />
            </div>
            {error && <div className="alert alert-danger">{error}</div>}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

function SubmittalModal({ projectId, locale, t, onClose, onSave }) {
  const [form, setForm] = useState({ title: '', submittal_type: 'material', submitted_to: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setError('');
    try {
      const res = await fetchApi(`${API_URL}/docs/submittals`, {
        method: 'POST', body: JSON.stringify({ ...form, project_id: Number(projectId) }),
      });
      if (res.success) { onSave(); onClose(); }
      else setError(res.error || 'Save failed');
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('documentControl.system.newSubmittal')}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('documentControl.register.title')} *</label>
                <input className="form-input" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} required />
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('documentControl.register.type')}</label>
                  <select className="form-select" value={form.submittal_type} onChange={e => setForm(f => ({ ...f, submittal_type: e.target.value }))}>
                    {['material', 'shop_drawing', 'sample', 'method'].map(st => <option key={st} value={st}>{SUBMITTAL_TYPE_LABELS[locale]?.[st] || st}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('documentControl.system.submittedTo')}</label>
                  <input className="form-input" value={form.submitted_to} onChange={e => setForm(f => ({ ...f, submitted_to: e.target.value }))}
                    placeholder={t('documentControl.register.visibilityLevels.consultant')} />
                </div>
              </div>
              {error && <div className="alert alert-danger">{error}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ProjectDocuments;
