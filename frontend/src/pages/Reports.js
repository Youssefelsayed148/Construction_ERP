import { translateEnum } from '../i18n/enums';
import { apiFetch, apiResponseJson } from '../services/apiClient';
// Phase 24 — reports workspace: catalog + saved views + scheduled reports +
// exports (CSV/PDF) + the automatic project report. Permission-aware: the
// columns shown are exactly what the server returned for this user.

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLocale } from '../hooks/useLocale';
import TextEntryDialog from '../components/common/TextEntryDialog';
import LoadMore from '../components/common/LoadMore';
import { ArrowLeft, Save, Package } from 'lucide-react';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiFetch(url, { headers: headers(), ...options }).then(r => {
  if (!r.ok) return r.json().then(e => { throw new Error(e.error || 'Request failed'); });
  return apiResponseJson(r);
});

function download(url, filename) {
  apiFetch(url, { headers: headers() }).then(r => {
    if (!r.ok) throw new Error('Export failed');
    return r.blob();
  }).then(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }).catch(e => alert(e.message));
}

export default function Reports() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t } = useLocale();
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
  const [showViewDialog, setShowViewDialog] = useState(false);

  const loadCatalog = useCallback(async () => {
    try {
      const r = await fetchApi(`${API_URL}/reports/catalog`);
      if (r.success) setCatalog(r.data);
    } catch (e) { console.error(e); }
  }, []);

  const loadSaved = useCallback(async () => {
    try {
      const r = await fetchApi(`${API_URL}/reports/saved-views`);
      if (r.success) setSavedViews(r.data || []);
    } catch (e) { console.error(e); }
  }, []);

  const loadScheduled = useCallback(async () => {
    try {
      const r = await fetchApi(`${API_URL}/reports/scheduled${id ? `?project_id=${id}` : ''}`);
      if (r.success) setScheduled(r.data || []);
    } catch (e) { console.error(e); }
  }, [id]);

  const loadData = useCallback(async (key, { append = false } = {}) => {
    if (!append) setReportKey(key); else setLoadingMore(true);
    try {
      const params = new URLSearchParams();
      if (id) params.set('project_id', id);
      params.set('limit', '200'); params.set('offset', String(append ? rowsLength.current : 0));
      const r = await fetchApi(`${API_URL}/reports/data/${key}?${params}`);
      if (r.success) {
        setRows(current => append ? [...current, ...(r.data.rows || [])] : (r.data.rows || []));
        setColumns(r.data.columns || []); setRowsTotalCount(r.totalCount ?? null);
      }
    } catch (e) { console.error(e); }
    finally { setLoadingMore(false); }
  }, [id]);

  useEffect(() => {
    (async () => {
      await Promise.all([loadCatalog(), loadSaved(), loadScheduled()]);
      await loadData('projects');
      if (id) {
        try {
          const r = await fetchApi(`${API_URL}/reports/project-report/${id}`);
          if (r.success) setProjectReport(r.data);
        } catch (e) { console.error(e); }
      }
      setLoading(false);
    })();
  }, [loadCatalog, loadSaved, loadScheduled, loadData, id]);

  const saveView = () => setShowViewDialog(true);

  const createSavedView = async (name) => {
    await fetchApi(`${API_URL}/reports/saved-views`, { method: 'POST', body: JSON.stringify({
      module: reportKey, name, params: id ? { project_id: id } : {},
    }) });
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
    } catch (e) { alert(e.message); }
  };

  const reportSpec = catalog && (catalog.reports || []).find(r => r.key === reportKey);
  const isProjectReport = Boolean(id);

  return (
    <div className="page-container">
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '20px' }}>
        <button className="btn" onClick={() => navigate(id ? `/projects/${id}` : '/dashboard')}><ArrowLeft size={16} /></button>
        <div>
          <h1>{t('reports.title')}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('reports.system.catalogExportsSavedViewsSchedules')}
          </p>
        </div>
      </div>
      <div className="level-line" />

      {loading || !catalog ? (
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
            {reportSpec && (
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
                )}
                <LoadMore loadedCount={rows.length} totalCount={rowsTotalCount} loading={loadingMore} t={t} onLoadMore={() => loadData(reportKey, { append: true })} />
              </div>
            )}
          </div>

          <div className="card" style={{ padding: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => download(`${API_URL}/reports/export/${reportKey}?format=csv${id ? `&project_id=${id}` : ''}`, `${reportKey}-report.csv`)}><Save size={14} /> CSV</button>
              <button className="btn" onClick={() => download(`${API_URL}/reports/export/${reportKey}?format=pdf${id ? `&project_id=${id}` : ''}`, `${reportKey}-report.pdf`)}><Package size={14} /> PDF</button>
              <button className="btn" onClick={saveView}>{t('reports.system.saveView')}</button>
              <button className="btn" onClick={scheduleReport}>{t('reports.system.schedule')}</button>
            </div>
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
                        onClick={() => download(`${API_URL}/reports/scheduled/${s.id}/latest`, `${s.report_key}-report.${s.format}`)}>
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
              <button className="btn" onClick={() => download(`${API_URL}/reports/project-report/${id}/pdf`, `project-report-${id}.pdf`)}><Save size={14} /> PDF</button>
              <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                {(projectReport?.sections || []).map(s => (
                  <div key={s.key} style={{ borderBottom: '1px solid var(--color-surface-raised)', paddingBottom: 6 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{t(`reports.sections.${s.key}`, { defaultValue: s.title })}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{(s.lines || []).join(' · ')}</div>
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
