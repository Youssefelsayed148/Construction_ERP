import { apiFetch } from '../services/apiClient';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { projectApi } from '../components/project/projectApi';
import RecordSelect from '../components/project/RecordSelect';
import LoadMore from '../components/common/LoadMore';
import { ErrorState } from '../components/common/States';
import { localizedName } from '../utils/formatters';
import { projectCan } from '../utils/projectActions';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;
const emptyForm = {
  certificate_type: 'material', title: '', issuer: '', issue_date: '', expiry_date: '',
  project_document_id: '', mir_id: '', notes: '',
};

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('token')}`,
  };
}

async function request(url, options = {}) {
  const response = await apiFetch(url, { ...options, headers: { ...authHeaders(), ...options.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) throw new Error(body.error_code || 'request_failed');
  return body.data;
}

export default function QHSECertificatesTab({ projectId, t }) {
  const can = projectCan(projectId);
  const [rows, setRows] = useState([]);
  const rowsLength = useRef(0); rowsLength.current = rows.length;
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadFailed(false);
    try {
      const body = await projectApi(`${API_URL}/qhse/certificates?project_id=${encodeURIComponent(projectId)}&limit=200&offset=${append ? rowsLength.current : 0}`);
      setRows(current => append ? [...current, ...(body.data || [])] : (body.data || []));
      setTotalCount(body.totalCount ?? null);
    } catch (err) {
      if (!append) setRows([]);
      setLoadFailed(true);
    } finally {
      setLoading(false); setLoadingMore(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const change = (event) => setForm((old) => ({ ...old, [event.target.name]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    const payload = {
      ...form,
      project_id: Number(projectId),
      project_document_id: form.project_document_id ? Number(form.project_document_id) : null,
      mir_id: form.mir_id ? Number(form.mir_id) : null,
      issue_date: form.issue_date || null,
      expiry_date: form.expiry_date || null,
    };
    try {
      await request(`${API_URL}/qhse/certificates`, { method: 'POST', body: JSON.stringify(payload) });
      setForm(emptyForm);
      setNotice(t('qhse.certificates.created'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (row, status) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await request(`${API_URL}/qhse/certificates/${row.id}`, { method: 'PUT', body: JSON.stringify({ status }) });
      setNotice(t('qhse.certificates.updated'));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="qaqc-certificate-title">
      <h2 id="qaqc-certificate-title">{t('qhse.certificates.title')}</h2>
      {notice && <p role="status" className="alert alert-success">{notice}</p>}
      {error && <p role="alert" className="alert alert-danger">{t(`errors.${error}`, { defaultValue: t('qhse.certificates.error') })}</p>}
      {can('POST /qhse/certificates') && <form className="card form-grid" onSubmit={submit}>
        <h3>{t('qhse.certificates.new')}</h3>
        <label>{t('qhse.certificates.type')}
          <select name="certificate_type" value={form.certificate_type} onChange={change}>
            {['material', 'test', 'equipment', 'calibration', 'safety', 'other'].map((type) => <option key={type} value={type}>{t(`qhse.certificates.types.${type}`)}</option>)}
          </select>
        </label>
        <label>{t('qhse.certificates.name')}<input required maxLength="255" name="title" value={form.title} onChange={change} /></label>
        <label>{t('qhse.certificates.issuer')}<input maxLength="255" name="issuer" value={form.issuer} onChange={change} /></label>
        <label>{t('qhse.certificates.issueDate')}<input type="date" name="issue_date" value={form.issue_date} onChange={change} /></label>
        <label>{t('qhse.certificates.expiryDate')}<input type="date" name="expiry_date" value={form.expiry_date} onChange={change} /></label>
        {can('GET /docs/documents') && <RecordSelect id="certificate-document" label={t('qhse.certificates.documentId')} value={form.project_document_id} onChange={(value) => setForm((old) => ({ ...old, project_document_id: value }))}
          load={(offset) => projectApi(`${API_URL}/docs/documents?project_id=${projectId}&limit=200&offset=${offset}`)} labelOf={(row) => [row.doc_number, row.title].filter(Boolean).join(' - ')} />}
        <RecordSelect id="certificate-mir" label={t('qhse.certificates.mirId')} value={form.mir_id} onChange={(value) => setForm((old) => ({ ...old, mir_id: value }))}
          load={(offset) => projectApi(`${API_URL}/qhse/mirs?project_id=${projectId}&limit=200&offset=${offset}`)} labelOf={(row, locale) => [row.mir_number, localizedName(row, locale, ['supplier_name'])].filter(Boolean).join(' - ')} />
        <label>{t('qhse.certificates.notes')}<textarea maxLength="10000" name="notes" value={form.notes} onChange={change} /></label>
        <button className="btn btn-primary" disabled={busy || loading}>{t('qhse.certificates.create')}</button>
      </form>}

      {loadFailed && <ErrorState onRetry={() => load()} />}
      {loading ? <p role="status">{t('qhse.certificates.loading')}</p> : (
        <div className="table-container">
          <table className="table"><thead><tr>
            <th>{t('qhse.certificates.number')}</th><th>{t('qhse.certificates.name')}</th>
            <th>{t('qhse.certificates.type')}</th><th>{t('qhse.certificates.expiryDate')}</th>
            <th>{t('qhse.certificates.status')}</th><th>{t('common.actions')}</th>
          </tr></thead><tbody>
            {rows.map((row) => <tr key={row.id} data-item-id={row.id}>
              <td>{row.certificate_number}</td><td>{row.title}</td>
              <td>{t(`qhse.certificates.types.${row.certificate_type}`)}</td>
              <td>{row.expiry_date || '—'}</td><td>{t(`qhse.certificates.statuses.${row.status}`)}</td>
              <td>
                {row.project_document_id && <span>{t('qhse.certificates.documentLink', { title: row.document_title || row.project_document_id })} </span>}
                {row.mir_id && <span>{t('qhse.certificates.mirLink', { number: row.mir_number || row.mir_id })} </span>}
                {can('PUT /qhse/certificates/:id') && row.status === 'active' && <>
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setStatus(row, 'superseded')}>{t('qhse.certificates.supersede')}</button>
                  <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setStatus(row, 'revoked')}>{t('qhse.certificates.revoke')}</button>
                </>}
              </td>
            </tr>)}
          </tbody></table>
          {!rows.length && !loadFailed && <p className="empty-state">{t('qhse.certificates.empty')}</p>}
        </div>
      )}
      <LoadMore loadedCount={rows.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => load({ append: true })} />
    </section>
  );
}
