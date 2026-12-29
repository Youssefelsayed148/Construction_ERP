import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PackageCheck, RefreshCw } from 'lucide-react';
import { apiJson, apiUrl } from '../services/apiClient';
import { useLocale } from '../hooks/useLocale';
import { formatDate, formatNumber, localizedName } from '../utils/formatters';
import { errorMessage } from '../utils/errorMessage';
import { translateStatus } from '../i18n/enums';
import LoadMore from '../components/common/LoadMore';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';

// Receiving screen (routes/procurement.js, procurement:receive): quantities only, the API sends no price. A recorded
// delivery is quarantined stock; the inspection (MIR) and the GRN stay in the procurement workspace.
const PAGE_SIZE = 20;
const START = { textAlign: 'start' };
const LAST_PROJECT = 'deliveriesProject';
const quantity = (value) => formatNumber(value, { decimals: Number.isInteger(Number(value)) ? 0 : 3 });
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

function OrderCard({ order, warehouses, busy, onRecord }) {
  const { t, locale } = useLocale();
  const [amounts, setAmounts] = useState({});
  const [warehouseId, setWarehouseId] = useState(() => (warehouses.length === 1 ? String(warehouses[0].id) : ''));
  const [date, setDate] = useState(today);
  const lines = order.lines.filter((line) => Number(amounts[line.id]) > 0)
    .map((line) => ({ purchase_order_line_id: line.id, quantity: Number(amounts[line.id]) }));
  const itemName = (line) => localizedName(line, locale, ['material_name']) || line.description || line.material_code || String(line.id);

  const submit = async (event) => {
    event.preventDefault();
    if (busy || !lines.length || !warehouseId) return;
    if (await onRecord({ purchase_order_id: order.id, warehouse_id: Number(warehouseId), delivery_date: date || null, lines })) setAmounts({});
  };

  return (
    <form className="card" data-item-id={`order-${order.id}`} onSubmit={submit} style={{ marginBottom: 16 }}>
      <h3>{order.order_number} — {localizedName(order, locale, ['supplier_name'])}</h3>
      <p style={{ color: 'var(--color-text-secondary)' }}>
        {translateStatus(t, order.status)}{order.needed_by ? ` · ${t('inventory.deliveries.neededBy', { date: formatDate(order.needed_by) })}` : ''}
      </p>
      <div className="table-container">
        <table className="table table-cards" role="table">
          <thead><tr role="row">
            {['item', 'unit', 'ordered', 'delivered', 'remaining', 'received'].map((key) => <th role="columnheader" key={key} style={START}>{t(`inventory.deliveries.${key}`)}</th>)}
          </tr></thead>
          <tbody>
            {order.lines.map((line) => (
              <tr role="row" key={line.id}>
                <td role="cell" className="cell-title">{itemName(line)}{line.description && line.description !== itemName(line) ? <div style={{ color: 'var(--color-text-secondary)' }}>{line.description}</div> : null}</td>
                <td role="cell" data-label={t('inventory.deliveries.unit')}>{t(`inventory.units.${line.unit}`, { defaultValue: line.unit || '' })}</td>
                <td role="cell" data-label={t('inventory.deliveries.ordered')}>{quantity(line.ordered_quantity)}</td>
                <td role="cell" data-label={t('inventory.deliveries.delivered')}>{quantity(line.delivered_quantity)}</td>
                <td role="cell" data-label={t('inventory.deliveries.remaining')}>{quantity(line.remaining_quantity)}</td>
                <td role="cell" className="cell-wide" data-label={t('inventory.deliveries.received')}>
                  <input className="form-input" type="number" inputMode="decimal" min="0" step="0.001" style={{ minWidth: 100 }} value={amounts[line.id] ?? ''}
                    aria-label={t('inventory.deliveries.receivedFor', { item: itemName(line) })}
                    onChange={(e) => setAmounts({ ...amounts, [line.id]: e.target.value })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="form-grid" style={{ marginTop: 12 }}>
        <label>{t('inventory.deliveries.warehouse')}
          <select className="form-input" required value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            <option value="">{t('common.select')}</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{localizedName(w, locale)}</option>)}
          </select>
        </label>
        <label>{t('inventory.deliveries.deliveryDate')}
          <input className="form-input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button className="btn btn-primary" disabled={busy || !lines.length || !warehouseId}>
          <PackageCheck size={16} aria-hidden="true" /> {t(busy ? 'inventory.deliveries.recording' : 'inventory.deliveries.record')}
        </button>
      </div>
      {!busy && (!lines.length || !warehouseId) && <p className="form-hint">{t('inventory.deliveries.toRecord')}</p>}
    </form>
  );
}

export default function Deliveries() {
  const { t, locale } = useLocale();
  const [projects, setProjects] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [data, setData] = useState(null);
  const [totalCount, setTotalCount] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [projectsError, setProjectsError] = useState(null);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');
  // Only the newest request may fill the screen: switching projects must not show the previous project's orders.
  const request = useRef(0);

  const loadProjects = useCallback(async () => {
    setProjectsError(null);
    try { setProjects((await apiJson(apiUrl('/projects?limit=1000&offset=0'))).data?.data || []); } catch (e) { setProjectsError(e); }
  }, []);
  useEffect(() => { loadProjects(); }, [loadProjects]);

  const load = useCallback(async (id, offset = 0) => {
    request.current += 1;
    const current = request.current;
    if (!id) { setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const { data: body, totalCount: total } = await apiJson(apiUrl(`/procurement/deliveries/receiving?project_id=${id}&limit=${PAGE_SIZE}&offset=${offset}`));
      if (current !== request.current) return;
      setData((previous) => (offset && previous ? { ...body.data, purchase_orders: [...previous.purchase_orders, ...body.data.purchase_orders] } : body.data));
      setTotalCount(total);
    } catch (e) {
      if (current === request.current) setError(e);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);

  const chooseProject = (id) => {
    setProjectId(id); setData(null); setTotalCount(null); setError(null); setActionError(null); setNotice('');
    if (id) localStorage.setItem(LAST_PROJECT, id);
    load(id);
  };

  // Nothing to choose: the project of the link (?project=), the only project, or the one used last on this device.
  const linkedProject = useSearchParams()[0].get('project');
  useEffect(() => {
    if (!projects) return;
    const known = (id) => projects.some((project) => String(project.id) === id);
    const id = [linkedProject, projects.length === 1 ? String(projects[0].id) : null, localStorage.getItem(LAST_PROJECT)].find((value) => value && known(value));
    if (id) chooseProject(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, linkedProject]);

  // The answer appears above the orders; bring it to whoever pressed the button further down.
  const answer = useRef(null);
  useEffect(() => { if (notice || actionError) answer.current?.scrollIntoView?.({ block: 'center' }); }, [notice, actionError]);

  const record = async (body) => {
    setBusy(true); setActionError(null); setNotice('');
    try {
      const { data: created } = await apiJson(apiUrl('/procurement/deliveries'), { method: 'POST', body: JSON.stringify(body) });
      setNotice(t('inventory.deliveries.recorded', { number: created?.data?.delivery_number || '' }));
      await load(projectId);
      return true;
    } catch (e) {
      setActionError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('inventory.deliveries.title')}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('inventory.deliveries.description')}</p>
        </div>
        <button type="button" className="btn" onClick={() => load(projectId)} disabled={!projectId || loading || busy}>
          <RefreshCw size={16} aria-hidden="true" /> {t('inventory.deliveries.refresh')}
        </button>
      </div>

      {projectsError ? <ErrorState message={errorMessage(projectsError, t)} onRetry={loadProjects} />
        : projects === null ? <LoadingState />
          : projects.length === 0 ? <EmptyState message={t('inventory.deliveries.noProjects')} /> : (
            <div className="card form-grid" style={{ maxWidth: 480, marginBottom: 16 }}>
              <label>{t('inventory.deliveries.project')}
                <select className="form-input" value={projectId} disabled={busy} onChange={(e) => chooseProject(e.target.value)}>
                  <option value="">{t('common.select')}</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.code ? `${p.code} — ` : ''}{localizedName(p, locale)}</option>)}
                </select>
              </label>
            </div>
          )}

      {notice && <div ref={answer} className="alert alert-success" role="status">{notice}</div>}
      {actionError && <div ref={answer} className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {projects?.length > 0 && !projectId && <EmptyState message={t('inventory.deliveries.chooseProject')} />}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={() => load(projectId)} />}
      {loading && !data && <LoadingState />}

      {data && (
        <>
          <h2>{t('inventory.deliveries.openOrders')}</h2>
          {data.purchase_orders.length === 0 ? <EmptyState message={t('inventory.deliveries.noOrders')} />
            : data.purchase_orders.map((order) => <OrderCard key={order.id} order={order} warehouses={data.warehouses} busy={busy} onRecord={record} />)}
          <LoadMore loadedCount={data.purchase_orders.length} totalCount={totalCount} loading={loading} t={t}
            onLoadMore={() => load(projectId, data.purchase_orders.length)} />

          <h2>{t('inventory.deliveries.recent')}</h2>
          {data.deliveries.length === 0 ? <EmptyState message={t('inventory.deliveries.noRecent')} /> : (
            <div className="table-container">
              <table className="table table-cards" role="table">
                <thead><tr role="row">
                  {['number', 'order', 'supplier', 'warehouseName', 'deliveryDate'].map((key) => <th role="columnheader" key={key} style={START}>{t(`inventory.deliveries.${key}`)}</th>)}
                  <th role="columnheader" style={START}>{t('common.status')}</th>
                </tr></thead>
                <tbody>
                  {data.deliveries.map((row) => (
                    <tr role="row" key={row.id} data-item-id={row.id}>
                      <td role="cell" className="cell-title">{row.delivery_number}</td>
                      <td role="cell" data-label={t('inventory.deliveries.order')}>{row.order_number}</td>
                      <td role="cell" data-label={t('inventory.deliveries.supplier')}>{localizedName(row, locale, ['supplier_name'])}</td>
                      <td role="cell" data-label={t('inventory.deliveries.warehouseName')}>{localizedName(row, locale, ['warehouse_name'])}</td>
                      <td role="cell" data-label={t('inventory.deliveries.deliveryDate')}>{formatDate(row.delivery_date)}</td>
                      <td role="cell" data-label={t('common.status')}>{translateStatus(t, row.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
