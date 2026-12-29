import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PackageMinus, PackageOpen, Plus, Scale } from 'lucide-react';
import { useLocale } from '../hooks/useLocale';
import useUrlTab from '../hooks/useUrlTab';
import { useSessionUser } from '../store/AuthContext';
import { translateStatus } from '../i18n/enums';
import { mayLoad } from '../utils/access';
import { formatDate, localizedName } from '../utils/formatters';
import ConfirmDialog from '../components/common/ConfirmDialog';
import TabBar from '../components/common/TabBar';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { getJson } from './mywork/api';
import DocumentForm from './stock/DocumentForm';
import DocumentView from './stock/DocumentView';
import { STATUSES, STATUS_BADGE, TYPES, mayDo, refusalText } from './stock/documents';
import '../styles/stock.css';

const PAGE_SIZE = 50;
const ICONS = { issues: PackageMinus, returns: PackageOpen, adjustments: Scale };

function DocumentList({ type, projects, projectId, onProject, addressOf }) {
  const { t, locale } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const request = useRef(0);

  const load = useCallback(async (offset = 0) => {
    request.current += 1;
    const current = request.current;
    setLoading(true); setError(null);
    if (!offset) setRows(null);
    try {
      const query = new URLSearchParams({ limit: PAGE_SIZE, offset, ...(status ? { status } : {}), ...(projectId ? { project_id: projectId } : {}) });
      const page = (await getJson(`/inventory/${type}?${query}`)).data || [];
      if (current !== request.current) return;
      setRows((previous) => (offset ? [...(previous || []), ...page] : page));
      setMore(page.length === PAGE_SIZE); // the API sends no total for these lists
    } catch (e) { if (current === request.current) setError(e); } finally { if (current === request.current) setLoading(false); }
  }, [type, status, projectId]);
  useEffect(() => { load(); return () => { request.current += 1; }; }, [load]);

  const projectName = (row) => {
    if (row.project_id == null) return D('noProject');
    const project = projects.find((item) => Number(item.id) === Number(row.project_id));
    return project ? localizedName(project, locale) || project.code : D('projectNumber', { id: row.project_id });
  };
  return (
    <>
      <div className="stock-filters">
        <label><span className="form-label">{D('status')}</span>
          <select className="form-select" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">{t('common.all')}</option>
            {STATUSES.map((value) => <option key={value} value={value}>{translateStatus(t, value)}</option>)}
          </select>
        </label>
        {(projects.length > 0 || projectId) && (
          <label><span className="form-label">{D('projectShort')}</span>
            <select className="form-select" value={projectId} onChange={(event) => onProject(event.target.value)}>
              <option value="">{t('common.all')}</option>
              {projectId && !projects.some((item) => String(item.id) === projectId) && <option value={projectId}>{D('projectNumber', { id: projectId })}</option>}
              {projects.map((item) => <option key={item.id} value={item.id}>{[item.code, localizedName(item, locale)].filter(Boolean).join(' - ')}</option>)}
            </select>
          </label>
        )}
      </div>
      {error && <ErrorState message={refusalText(error, t)} onRetry={() => load(rows?.length || 0)} />}
      {loading && !rows && <LoadingState />}
      {rows?.length === 0 && <EmptyState message={D(status || projectId ? 'noMatch' : `empty.${type}`)} />}
      {rows?.length > 0 && (
        <ul className="stock-list">
          {rows.map((row) => (
            <li key={row.id} data-item-id={row.id}>
              <Link to={addressOf(row.id)}>
                <span className="stock-list-main"><strong><bdi>{row.doc_number}</bdi></strong><span>{row.reason || D('lineCount', { count: row.line_count })}</span></span>
                <span className="stock-list-meta"><span>{row.warehouse_name}</span><span>{projectName(row)}</span><span>{formatDate(row.created_at, locale)}</span></span>
                <span className={`badge ${STATUS_BADGE[row.status] || 'badge-info'}`}>{translateStatus(t, row.status)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {more && <div className="load-more"><button type="button" className="btn" disabled={loading} onClick={() => load(rows.length)}>{t(loading ? 'common.loading' : 'common.pagination.loadMore')}</button></div>}
    </>
  );
}

// Material issues, returns and stock adjustments: a draft with lines, then posting moves the stock.
export default function StockDocuments() {
  const { t } = useLocale();
  const D = (key, values) => t(`inventory.documents.${key}`, values);
  const user = useSessionUser();
  const [params, setParams] = useSearchParams();
  const [type] = useUrlTab(TYPES, 'issues');
  const [projects, setProjects] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [warehousesError, setWarehousesError] = useState(null);
  const [notice, setNotice] = useState('');
  const [leaving, setLeaving] = useState(null);
  const dirty = useRef(false);
  const onDirty = useCallback((value) => { dirty.current = value; }, []);

  const mayCreate = mayDo(user, 'create');
  const item = params.get('item');
  const creating = !item && params.get('new') === '1' && mayCreate;
  const projectId = /^\d+$/.test(params.get('project_id') || '') ? params.get('project_id') : '';
  const readProjects = mayLoad(user, 'projects');
  const readWarehouses = mayCreate && mayLoad(user, 'warehouses');

  useEffect(() => {
    let live = true;
    // Project names are a help: without them the lists show the project number.
    if (readProjects) getJson('/projects?limit=1000&offset=0').then((body) => { if (live) setProjects(body.data || []); }).catch(() => {});
    if (readWarehouses) getJson('/warehouses?limit=1000&offset=0').then((body) => { if (live) setWarehouses(body.data || []); }).catch((e) => { if (live) setWarehousesError(e); });
    return () => { live = false; };
  }, [readProjects, readWarehouses]);

  useEffect(() => {
    const warn = (event) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const address = (values) => {
    const next = new URLSearchParams({ tab: type, ...(projectId ? { project_id: projectId } : {}) });
    Object.entries(values).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
    return next;
  };
  const go = (values, options) => { dirty.current = false; setLeaving(null); setNotice(''); setParams(address(values), options); };
  // Typed lines are not thrown away without asking.
  const leave = (values) => { if (dirty.current) setLeaving(values); else go(values); };

  return (
    <div className="page-container stock-page">
      <div className="page-header">
        <div>
          <h1>{D('title')}</h1>
          <p className="stock-hint">{D('description')}</p>
        </div>
        {mayCreate && !creating && !item && <button type="button" className="btn btn-primary" onClick={() => go({ new: '1' })}><Plus size={16} aria-hidden="true" /> {D(`new.${type}`)}</button>}
      </div>
      <TabBar label={D('title')} active={type} onSelect={(tab) => leave({ tab })} items={TYPES.map((key) => ({ key, icon: ICONS[key], label: D(`tabs.${key}`) }))} />
      {item ? (
        <DocumentView key={`${type}-${item}`} type={type} id={item} user={user} projects={projects} warehouses={warehouses} notice={notice} onNotice={setNotice} onDirty={onDirty} onBack={() => go({})} />
      ) : creating ? (
        <DocumentForm key={type} type={type} user={user} projects={projects} warehouses={warehouses} warehousesError={warehousesError} onDirty={onDirty} onCancel={() => go({})}
          onSaved={(doc) => { go({ item: String(doc.id) }, { replace: true }); setNotice(D('saved', { number: doc.doc_number })); }} />
      ) : (
        <DocumentList key={type} type={type} projects={projects} projectId={projectId} onProject={(id) => go({ project_id: id }, { replace: true })} addressOf={(id) => `?${address({ item: String(id) })}`} />
      )}
      <ConfirmDialog open={Boolean(leaving)} message={t('common.dialogs.unsavedChanges')} confirmLabel={D('leave')} destructive onConfirm={() => go(leaving)} onCancel={() => setLeaving(null)} />
    </div>
  );
}
