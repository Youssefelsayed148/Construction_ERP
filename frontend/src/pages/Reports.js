import { translateEnum, translateStatus } from '../i18n/enums';
import { ApiError, apiFetch } from '../services/apiClient';
import { projectApi as fetchApi } from '../components/project/projectApi';
import { errorMessage } from '../utils/errorMessage';
import { ErrorState } from '../components/common/States';
import { projectCan } from '../utils/projectActions';
// Phase 24 — reports workspace: catalog + saved views + scheduled reports +
// exports (CSV/PDF) + the automatic project report. Permission-aware: the
// columns shown are exactly what the server returned for this user.

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useLocale } from '../hooks/useLocale';
import TextEntryDialog from '../components/common/TextEntryDialog';
import LoadMore from '../components/common/LoadMore';
import { Save, Package } from 'lucide-react';
import { notifyError } from '../components/common/Toast';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

function download(url, filename, t) {
  apiFetch(url).then(r => {
    if (!r.ok) throw new ApiError({ status: r.status });
    return r.blob();
  }).then(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }).catch(e => notifyError(errorMessage(e, t)));
}

export default function Reports() {
  const { id } = useParams();
  const { t, locale } = useLocale();
  const can = projectCan(id);
  const [catalog, setCatalog] = useState(null);
  const [savedViews, setSavedViews] = useState([]);
  const [scheduled, setScheduled] = useState([]);
  const [reportKey, setReportKey] = useState('projects');
  const [rows, setRows] = useState([]);
  const rowsLength = useRef(0); rowsLength.current = rows.length;
  const [rowsTotalCount, setRowsTotalCount] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [columns, setColumns] = useState([]);
  const [projectReport, setProjectReport] = useState(null);
  const [loading, setLoading] = useState(true);
  // The parts that did not load: catalog, saved, scheduled, data, project.
  const [failed, setFailed] = useState({});
  const mark = useCallback((part, value) => setFailed(current => ({ ...current, [part]: value })), []);
  const [showViewDialog, setShowViewDialog] = useState(false);

  const loadCatalog = useCallback(async () => {
    try {
      const r = await fetchApi(`${API_URL}/reports/catalog`);
      setCatalog(r.data);
      mark('catalog', false);
    } catch (e) { mark('catalog', true); }
  }, [mark]);

  const loadSaved = useCallback(async () => {
    try {
      const r = await fetchApi(`${API_URL}/reports/saved-views`);
      setSavedViews(r.data || []);
      mark('saved', false);
    } catch (e) { mark('saved', true); }
  }, [mark]);

  const loadScheduled = useCallback(async () => {
    try {
      const r = await fetchApi(`${API_URL}/reports/scheduled${id ? `?project_id=${id}` : ''}`);
      setScheduled(r.data || []);
      mark('scheduled', false);
    } catch (e) { mark('scheduled', true); }
  }, [id, mark]);

  const loadData = useCallback(async (key, { append = false } = {}) => {
    if (!append) setReportKey(key); else setLoadingMore(true);
    try {
      const params = new URLSearchParams();
      if (id) params.set('project_id', id);
      params.set('limit', '200'); params.set('offset', String(append ? rowsLength.current : 0));
      const r = await fetchApi(`${API_URL}/reports/data/${key}?${params}`);
      setRows(current => append ? [...current, ...(r.data.rows || [])] : (r.data.rows || []));
      setColumns(r.data.columns || []); setRowsTotalCount(r.totalCount ?? null);
      mark('data', false);
    } catch (e) {
      if (!append) { setRows([]); setRowsTotalCount(null); }
      mark('data', true);
    }
    finally { setLoadingMore(false); }
  }, [id, mark]);

  const loadProjectReport = useCallback(async () => {
    try {
      const r = await fetchApi(`${API_URL}/reports/project-report/${id}`);
      setProjectReport(r.data);
      mark('project', false);
    } catch (e) { mark('project', true); }
  }, [id, mark]);

  useEffect(() => {
    (async () => {
      await Promise.all([loadCatalog(), loadSaved(), loadScheduled()]);
      await loadData('projects');
      if (id) await loadProjectReport();
      setLoading(false);
    })();
  }, [loadCatalog, loadSaved, loadScheduled, loadData, loadProjectReport, id]);

  const saveView = () => setShowViewDialog(true);

  const createSavedView = async (name) => {
    try {
      await fetchApi(`${API_URL}/reports/saved-views`, { method: 'POST', body: JSON.stringify({
        module: reportKey, name, params: id ? { project_id: id } : {},
      }) });
    } catch (e) { throw new Error(errorMessage(e, t)); }
    setShowViewDialog(false);
    await loadSaved();
  };

  const scheduleReport = async () => {
    if (!id) { alert(t('reports.system.openFromInsideAProjectFirst')); return; }
    try {
      await fetchApi(`${API_URL}/reports/scheduled`, { method: 'POST', body: JSON.stringify({
        project_id: Number(id), report_key: reportKey, name: `${reportKey} weekly`, frequency: 'weekly', format: 'pdf',
      }) });
      loadScheduled();
    } catch (e) { notifyError(errorMessage(e, t)); }
  };

  const reportSpec = catalog && (catalog.reports || []).find(r => r.key === reportKey);
  const isProjectReport = Boolean(id);

  return (
    <div className="page-container">
      {!loading && failed.catalog ? <ErrorState onRetry={loadCatalog} /> : loading || !catalog ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}><span className="spinner" /></div>
      ) : (
        <div style={{ display: 'grid', gap: 20 }}>
          <div className="card" style={{ padding: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {(catalog.reports || []).map(r => (
                <button key={r.key} className={`btn ${reportKey === r.key ? 'btn-primary' : ''}`} style={{ padding: '4px 12px', fontSize: 12 }} onClick={() => loadData(r.key)}>
                  {t(`reports.catalog.${r.key}.title`, { defaultValue: r.label })}
                </button>
              ))}
            </div>
            {failed.data && <ErrorState onRetry={() => loadData(reportKey)} />}
            {reportSpec && !(failed.data && rows.length === 0) && (
              <div className="table-container">
                <table className="table">
                  <thead><tr>{columns.map(c => <th key={c.key}>{t(`reports.catalog.${reportKey}.columns.${c.key}`, { defaultValue: c.label })}</th>)}</tr></thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr><td colSpan={columns.length || 1} style={{ textAlign: 'center', color: 'var(--color-text-secondary)' }}>
                        {t('reports.system.noRecords')}
                      </td></tr>
                    ) : rows.map((row, i) => (
                      <tr key={row.id || i}>{columns.map(c => <td key={c.key}>{String(row[c.key] == null ? '-' : row[c.key]).slice(0, 40)}</td>)}</tr>
                    ))}
                    </tbody>
                  </table>
                <LoadMore loadedCount={rows.length} totalCount={rowsTotalCount} loading={loadingMore} t={t} onLoadMore={() => loadData(reportKey, { append: true })} />
              </div>
            )}
          </div>

          <div className="card" style={{ padding: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {can('GET /reports/export/:reportKey') && <button className="btn" onClick={() => download(`${API_URL}/reports/export/${reportKey}?format=csv${id ? `&project_id=${id}` : ''}`, `${reportKey}-report.csv`, t)}><Save size={14} /> CSV</button>}
              {can('GET /reports/export/:reportKey') && <button className="btn" onClick={() => download(`${API_URL}/reports/export/${reportKey}?format=pdf${id ? `&project_id=${id}` : ''}`, `${reportKey}-report.pdf`, t)}><Package size={14} /> PDF</button>}
              {can('POST /reports/saved-views') && <button className="btn" onClick={saveView}>{t('reports.system.saveView')}</button>}
              {can('POST /reports/scheduled') && <button className="btn" onClick={scheduleReport}>{t('reports.system.schedule')}</button>}
            </div>
            {(failed.saved || failed.scheduled) && <ErrorState onRetry={() => { loadSaved(); loadScheduled(); }} />}
            {savedViews.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <h4 style={{ fontSize: 13, marginBottom: 6 }}>{t('reports.system.savedViews')}</h4>
                {savedViews.map(v => <div key={v.id} style={{ fontSize: 13, padding: '3px 0' }}>{v.name} · {t(`reports.catalog.${v.module}.title`, { defaultValue: v.module })}</div>)}
              </div>
            )}
            {scheduled.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <h4 style={{ fontSize: 13, marginBottom: 6 }}>{t('reports.system.scheduledReports')}</h4>
                {scheduled.map(s => (
                  <div key={s.id} style={{ fontSize: 13, padding: '3px 0' }}>
                    {s.name} — {translateEnum(t, 'frequency', s.frequency)} ({s.format}{t('reports.system.runs')} {s.run_count}
                    {s.has_output && (
                      <button className="btn btn-sm" style={{ marginInlineStart: 8 }}
                        onClick={() => download(`${API_URL}/reports/scheduled/${s.id}/latest`, `${s.report_key}-report.${s.format}`, t)}>
                        <Save size={12} /> {t('reports.system.downloadLatest')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {isProjectReport && (
            <div className="card" style={{ padding: 12 }}>
              <h3 className="card-title" style={{ fontSize: 14, marginBottom: 8 }}>
                {t('reports.system.automaticProjectReport')} — {projectReport?.project_name || ''}
              </h3>
              <button className="btn" onClick={() => download(`${API_URL}/reports/project-report/${id}/pdf?lang=${locale}`, `project-report-${id}.pdf`, t)}><Save size={14} /> PDF</button>
              {failed.project && <ErrorState onRetry={loadProjectReport} />}
              <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                {(projectReport?.sections || []).map(s => (
                  <div key={s.key} style={{ borderBottom: '1px solid var(--color-surface-raised)', paddingBottom: 6 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{t(`reports.sections.${s.key}`, { defaultValue: s.title })}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{(s.items ? s.items.map((item, i) => t(`reports.lines.${item.key}`, { ...item.params, ...(item.key === 'status' && { status: translateStatus(t, item.params.status) }), defaultValue: s.lines[i] })) : s.lines || []).join(' · ')}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <TextEntryDialog open={showViewDialog} title={t('common.dialogs.saveViewTitle')} label={t('common.dialogs.saveViewLabel')} onSubmit={createSavedView} onCancel={() => setShowViewDialog(false)} />
    </div>
  );
}
