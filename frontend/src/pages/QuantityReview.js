import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { projectApi } from '../components/project/projectApi';
import LoadMore from '../components/common/LoadMore';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { useLocale } from '../hooks/useLocale';
import { useSessionUser } from '../store/AuthContext';
import { translateEnum, translateStatus } from '../i18n/enums';
import { errorMessage } from '../utils/errorMessage';
import { formatDate, formatNumber, localizedName } from '../utils/formatters';
import { projectCan } from '../utils/projectActions';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;
const STATES = ['pending', 'approved', 'certified', 'rejected'];
const BADGE = { pending: 'badge-warning', approved: 'badge-success', certified: 'badge-info', rejected: 'badge-danger' };
const PAGE = 50;
// The steps the server accepts (REVIEW_STEPS in routes/quantities.js). Those that need a second look ask first.
const STEPS = { pending: ['approved', 'rejected'], approved: ['certified', 'rejected'], rejected: ['pending'], certified: ['approved'] };
const LABEL = { 'pending>approved': 'approve', 'pending>rejected': 'reject', 'approved>certified': 'certify', 'approved>rejected': 'reject', 'rejected>pending': 'reopen', 'certified>approved': 'undoCertify' };
const TONE = { approve: 'btn-success', reject: 'btn-danger', certify: 'btn-primary' };

// Quantities measured on site wait here: only an approved one counts as executed work, only a certified one can be claimed.
export default function QuantityReview() {
  const { id: projectId } = useParams();
  const { t, locale } = useLocale();
  const user = useSessionUser();
  const [state, setState] = useState('pending');
  const [list, setList] = useState({ rows: [], total: null, loading: true, error: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(null);
  const request = useRef(0);
  const L = (key, values) => t(`site.quantities.${key}`, values);
  const mayReview = projectCan(projectId, user)('POST /quantities/measurements/:id/review');

  const load = useCallback(async (offset = 0) => {
    const current = ++request.current;
    if (offset) setLoadingMore(true); else setList((before) => ({ ...before, loading: true, error: null }));
    try {
      const params = new URLSearchParams({ project_id: projectId, limit: String(PAGE), offset: String(offset), ...(state === 'all' ? {} : { state }) });
      const body = await projectApi(`${API_URL}/quantities/measurements?${params}`);
      if (current !== request.current) return;
      setList((before) => ({ rows: offset ? [...before.rows, ...(body.data || [])] : body.data || [], total: body.totalCount ?? null, loading: false, error: null }));
    } catch (e) {
      if (current === request.current) setList((before) => ({ ...before, rows: offset ? before.rows : [], loading: false, error: e }));
    } finally { if (current === request.current) setLoadingMore(false); }
  }, [projectId, state]);
  useEffect(() => { load(); }, [load]);

  const review = async (row, next) => {
    setAsking(null); setBusy(row.id); setError(null);
    try {
      await projectApi(`${API_URL}/quantities/measurements/${row.id}/review`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: next }) });
      await load();
    } catch (e) { setError(e); } finally { setBusy(null); }
  };

  const labelOf = (row, next) => LABEL[`${row.approval_state}>${next}`];
  const actions = (row) => {
    if (row.source_type === 'work_completion' && row.approval_state === 'pending') {
      return row.work_order_id ? <Link className="btn btn-sm" to={`/projects/${projectId}/work-orders?item=${row.work_order_id}`}>{L('onWorkOrder')}</Link> : null;
    }
    if (!mayReview) return null;
    if (row.measured_by != null && Number(row.measured_by) === Number(user?.id)) return <small>{L('own')}</small>;
    return (STEPS[row.approval_state] || []).map((next) => (
      <button key={next} type="button" className={`btn btn-sm ${TONE[labelOf(row, next)] || ''}`} disabled={busy != null}
        onClick={() => (labelOf(row, next) === 'approve' && row.approval_state === 'pending' ? review(row, next) : setAsking({ row, next }))}>{L(labelOf(row, next))}</button>
    ));
  };
  const placeOf = (row) => localizedName(row, locale, ['location_name']) || '—';
  const amount = (row) => `${formatNumber(row.quantity, locale)} ${row.unit || row.boq_unit || ''}`.trim();
  const { rows, total, loading } = list;

  return (
    <div className="page-container">
      <p style={{ color: 'var(--color-text-secondary)' }}>{L('help')}</p>
      <div className="project-page-actions">
        <div className="filter-chips" role="group" aria-label={L('filter')}>
          {[...STATES, 'all'].map((value) => (
            <button key={value} type="button" className={`btn btn-sm${state === value ? ' btn-primary' : ''}`} aria-pressed={state === value} onClick={() => setState(value)}>
              {value === 'all' ? t('common.all') : translateStatus(t, value)}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-outline" onClick={() => load()} aria-label={t('common.buttons.refresh')} title={t('common.buttons.refresh')}><RefreshCw size={14} aria-hidden="true" /></button>
      </div>
      {error && <div className="alert alert-danger" role="alert">{errorMessage(error, t)}</div>}
      {list.error && <ErrorState message={errorMessage(list.error, t)} onRetry={() => load()} />}
      {loading && !rows.length && <LoadingState />}
      {!loading && !list.error && !rows.length && <EmptyState message={L(state === 'pending' ? 'nonePending' : 'none')} />}
      {rows.length > 0 && (
        <div className="table-container" aria-busy={loading || undefined}>
          <table className="table table-cards" role="table">
            <thead><tr>
              <th>{L('item')}</th><th>{L('quantity')}</th><th>{L('place')}</th><th>{L('date')}</th><th>{L('recordedBy')}</th><th>{L('source')}</th><th>{L('state')}</th>
              {mayReview && <th>{t('common.actions')}</th>}
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-item-id={row.id}>
                  <td className="cell-title"><bdi>{row.boq_item_code}</bdi> {row.boq_item_description}</td>
                  <td data-label={L('quantity')}><bdi>{amount(row)}</bdi></td>
                  <td data-label={L('place')}>{placeOf(row)}</td>
                  <td data-label={L('date')}>{formatDate(row.measured_date, locale)}</td>
                  <td data-label={L('recordedBy')}>{row.measured_by_name || '—'}</td>
                  <td data-label={L('source')}>{translateEnum(t, 'measurementSource', row.source_type)}</td>
                  <td data-label={L('state')}>
                    <span className={`badge ${BADGE[row.approval_state] || ''}`}>{translateStatus(t, row.approval_state)}</span>
                    {row.reviewed_by_name && <div><small>{row.reviewed_by_name}</small></div>}
                  </td>
                  {mayReview && <td className="cell-actions"><div style={{ display: 'flex', gap: 8 }}>{actions(row)}</div></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore loadedCount={rows.length} totalCount={total} loading={loadingMore} t={t} onLoadMore={() => load(rows.length)} />
      <ConfirmDialog open={Boolean(asking)} title={asking ? L(labelOf(asking.row, asking.next)) : ''}
        message={asking ? L(`confirm.${labelOf(asking.row, asking.next)}`, { quantity: amount(asking.row), item: asking.row.boq_item_code || asking.row.boq_item_description || '' }) : ''}
        confirmLabel={asking ? L(labelOf(asking.row, asking.next)) : ''} destructive={asking?.next === 'rejected'}
        onConfirm={() => review(asking.row, asking.next)} onCancel={() => setAsking(null)} />
    </div>
  );
}
