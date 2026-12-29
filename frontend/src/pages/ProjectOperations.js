import { apiFetch } from '../services/apiClient';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { formatCurrency, formatDate, formatNumber, localizedName } from '../utils/formatters';
import { translateStatus } from '../i18n/enums';
import ProcurementWorkspace from '../components/project/ProcurementWorkspace';
import ProjectFinanceWorkbench from '../components/project/ProjectFinanceWorkbench';
import GuaranteesInsurances from '../components/project/GuaranteesInsurances';
import ProjectContracts from '../components/project/ProjectContracts';
import { useLocale } from '../hooks/useLocale';
import LoadMore from '../components/common/LoadMore';
import { ErrorState } from '../components/common/States';
import { pageSections } from '../utils/projectNav';
import useProjectSection from '../components/project/useProjectSection';
import { authService } from '../services/api';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;
const tokenHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}` });

async function get(path) {
  const response = await apiFetch(`${API_URL}${path}`, { headers: tokenHeaders() });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) throw new Error(body.error || `Request failed (${response.status})`);
  const data = body.data;
  const rawCount = response.headers?.get?.('X-Total-Count');
  const totalCount = rawCount == null ? null : Number(rawCount);
  if (data && typeof data === 'object' && totalCount != null && Number.isFinite(totalCount)) Object.defineProperty(data, 'totalCount', { value: totalCount, configurable: true });
  return data;
}

const sectionKeys = (projectId) => pageSections(authService.getCurrentUser(), projectId, 'operations').map(({ key }) => key);

const EMPTY = { materials: [], inventory: [], procurement: {}, commercial: null, valuations: [], retention: null, finance: null };

function Status({ value }) {
  const { t } = useLocale();
  return <span className="badge badge-info">{value ? translateStatus(t, value) : '\u2014'}</span>;
}

function Empty() {
  const { t } = useLocale();
  return <div className="card" style={{ color: 'var(--color-text-secondary)', textAlign: 'center', padding: 28 }}>{t('projects.operations.noRecords')}</div>;
}

function ProjectOperations() {
  const { id } = useParams();
  const navigate = useNavigate();
  const active = useProjectSection(id, 'operations');
  const [data, setData] = useState(EMPTY);
  const listLengths = useRef({ materials: 0, inventory: 0, valuations: 0 });
  const [totalCounts, setTotalCounts] = useState({ materials: null, inventory: null, valuations: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const { t } = useLocale();

  const load = useCallback(async () => {
    setLoading(true);
    const paths = {
      materials: `/materials/requirements?project_id=${id}&limit=200&offset=0`,
      inventory: `/warehouses?project_id=${id}&limit=200&offset=0`,
      procurement: `/procurement/project/${id}`,
      commercial: `/commercial/project/${id}/commercial`,
      valuations: `/invoices?project_id=${id}&limit=200&offset=0`,
      retention: `/finance-ledger/retention?project_id=${id}`,
      finance: `/finance/project/${id}`,
    };
    // A section without an address here loads its own records.
    const entries = await Promise.all(sectionKeys(id).filter((key) => paths[key]).map(async (key) => {
      try { return [key, await get(paths[key]), false]; } catch { return [key, null, true]; }
    }));
    const next = { ...EMPTY }; const nextErrors = {};
    const counts = { materials: null, inventory: null, valuations: null };
    for (const [key, value, error] of entries) {
      if (error) nextErrors[key] = true;
      else {
        next[key] = value;
        if (Object.hasOwn(counts, key)) counts[key] = value?.totalCount ?? null;
      }
    }
    setData(next); setErrors(nextErrors); setTotalCounts(counts); setLoading(false);
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const loadMore = async () => {
    const route = active === 'materials' ? `/materials/requirements?project_id=${id}` : active === 'inventory' ? `/warehouses?project_id=${id}` : active === 'valuations' ? `/invoices?project_id=${id}` : null;
    if (!route) return;
    setLoadingMore(true);
    const params = new URLSearchParams(route.split('?')[1]);
    params.set('limit', '200'); params.set('offset', String(listLengths.current[active]));
    try {
      const rows = await get(`${route.split('?')[0]}?${params}`);
      setData(current => ({ ...current, [active]: [...(current[active] || []), ...(rows || [])] }));
      setTotalCounts(current => ({ ...current, [active]: rows?.totalCount ?? null }));
    } catch (error) { setErrors(current => ({ ...current, [active]: true })); }
    finally { setLoadingMore(false); }
  };

  listLengths.current = { materials: data.materials.length, inventory: data.inventory.length, valuations: data.valuations.length };

  return (
    <div className="page-container project-operations">
      {/* These load their own records and have their own refresh. */}
      {!['procurement', 'contracts', 'guarantees'].includes(active) && <div className="project-page-actions">
        <button className="btn" onClick={load} disabled={loading}><RefreshCw size={16} /> {t('projects.operations.refresh')}</button>
      </div>}

      {errors[active] && !loading && <ErrorState message={t('projects.operations.loadError')} onRetry={load} />}
      {loading ? <div className="card" style={{ padding: 40, textAlign: 'center' }}><span className="spinner" /><span className="sr-only">{t('common.loading')}</span></div> : (!errors[active] || data[active]?.length > 0) && (
        <>
          {active === 'materials' && <Materials rows={data.materials || []} />}
          {active === 'inventory' && <Inventory rows={data.inventory || []} navigate={navigate} />}
          {active === 'procurement' && <ProcurementWorkspace projectId={id} />}
          {active === 'commercial' && <>
            <Commercial data={data.commercial} />
            {/* The records are normally under Finance; who works on claims and budgets without that section finds them here. */}
            {!sectionKeys(id).includes('finance') && <ProjectFinanceWorkbench projectId={id} invoices={data.valuations || []} />}
          </>}
          {active === 'contracts' && <ProjectContracts projectId={id} />}
          {active === 'guarantees' && <GuaranteesInsurances projectId={id} />}
          {active === 'valuations' && <Valuations rows={data.valuations || []} />}
          {active === 'retention' && <Retention data={data.retention} />}
          {active === 'finance' && <Finance data={data.finance} projectId={id} invoices={data.valuations || []} />}
          {['materials', 'inventory', 'valuations'].includes(active) && <LoadMore loadedCount={data[active]?.length || 0} totalCount={totalCounts[active]} loading={loadingMore} t={t} onLoadMore={loadMore} />}
        </>
      )}
    </div>
  );
}

function Materials({ rows }) {
  const { t } = useLocale();
  if (!rows.length) return <Empty />;
  return <div className="table-container"><table className="table"><thead><tr>{['material', 'location', 'boqItem', 'required', 'issued', 'remaining', 'needDate'].map((key) => <th key={key}>{t(`projects.operations.fields.${key}`)}</th>)}</tr></thead><tbody>
    {rows.map((row) => <tr key={row.id} data-item-id={row.id}><td>{row.material_code} — {localizedName(row, undefined, 'material_name')}</td><td>{row.location_name || '\u2014'}</td><td>{row.boq_item_code || row.boq_item_description || '\u2014'}</td><td>{formatNumber(row.gross_requirement ?? 0)}</td><td>{formatNumber(row.already_consumed ?? 0)}</td><td>{formatNumber(row.net_requirement ?? 0)}</td><td>{formatDate(row.required_date ?? row.source_activity_date)}</td></tr>)}
  </tbody></table></div>;
}

function Inventory({ rows, navigate }) {
  const { t } = useLocale();
  if (!rows.length) return <Empty />;
  return <div className="operations-grid">{rows.map((row) => <div className="card" key={row.id} data-item-id={row.id}><h3>{localizedName(row, undefined, 'name')}</h3><p>{row.type || row.warehouse_type || t('projects.operations.warehouse')}</p><p style={{ color: 'var(--color-text-secondary)' }}>{localizedName(row, undefined, 'project_name') || t('projects.operations.projectWarehouse')}</p><button className="btn" onClick={() => navigate('/inventory')}>{t('projects.operations.openInventory')}</button></div>)}</div>;
}

function Commercial({ data }) {
  const { t } = useLocale();
  if (!data) return <Empty />;
  const metrics = [
    ['original_contract', data.original_contract_value], ['approved_variations', data.approved_variations],
    ['revised_contract', data.revised_contract_value], ['current_budget', data.current_budget],
    ['committed_cost', data.committed_cost], ['actual_cost', data.actual_cost],
    ['eac', data.eac], ['forecast_profit', data.forecast_profit],
    ['cash_contribution', data.cash_contribution],
  ];
  return <div className="stats-grid">{metrics.map(([key, value]) => <div className="stat-card" key={key}><div className="stat-label">{t(`commercial.fields.${key}`)}</div><div className="stat-value">{formatCurrency(value || 0)}</div></div>)}</div>;
}

function Valuations({ rows }) {
  const { t } = useLocale();
  if (!rows.length) return <Empty />;
  return <div className="table-container"><table className="table"><thead><tr>{['certificate', 'periodWork', 'certified', 'retention', 'netAmount', 'status', 'issueDate'].map((key) => <th key={key}>{t(`projects.operations.fields.${key}`)}</th>)}</tr></thead><tbody>
    {rows.map((row) => <tr key={row.id} data-item-id={row.id}><td>{row.invoice_number || `#${row.id}`}</td><td>{formatCurrency(row.gross_current_work || 0)}</td><td>{formatCurrency(row.certified_gross ?? row.amount ?? 0)}</td><td>{formatCurrency(row.retention_amount || 0)}</td><td>{formatCurrency(row.net_amount ?? row.amount ?? 0)}</td><td><Status value={row.status} /></td><td>{formatDate(row.issue_date)}</td></tr>)}
  </tbody></table></div>;
}

function Retention({ data }) {
  const { t } = useLocale();
  if (!data) return <Empty />;
  const metrics = [['held', data.held], ['released', data.released], ['balance', data.balance]];
  return <div className="stats-grid">{metrics.map(([key, value]) => <div className="stat-card" key={key}><div className="stat-label">{t(`projects.operations.metrics.${key}`)}</div><div className="stat-value">{formatCurrency(value || 0)}</div></div>)}</div>;
}

function Finance({ data, projectId, invoices }) {
  const { t } = useLocale();
  if (!data) return <Empty />;
  const metrics = [
    ['contractValue', data.contract_value], ['invoiced', data.total_invoiced], ['cashCollected', data.total_paid],
    ['outstanding', data.outstanding_balance], ['cashExpenses', data.total_expenses], ['forecastRevenue', data.forecast_revenue],
    ['eac', data.eac], ['forecastProfit', data.profit],
  ];
  return <>
    <div className="stats-grid">{metrics.map(([key, value]) => <div className="stat-card" key={key}><div className="stat-label">{t(`projects.operations.metrics.${key}`)}</div><div className="stat-value">{formatCurrency(value || 0)}</div></div>)}</div>
    <ProjectFinanceWorkbench projectId={projectId} invoices={invoices} />
  </>;
}

export default ProjectOperations;
