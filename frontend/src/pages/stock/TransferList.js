import React, { useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { translateStatus } from '../../i18n/enums';
import { errorMessage } from '../../utils/errorMessage';
import { formatDate, localizedName } from '../../utils/formatters';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ReasonDialog from '../../components/common/ReasonDialog';
import { EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { sendJson } from '../mywork/api';
import { itemLabel } from './documents';
import { quantityText } from './ItemPicker';
import { mayDoWarehouse } from './WarehouseList';
import useRows from './useRows';

const STATUSES = ['draft', 'completed', 'cancelled'];
const STATUS_BADGE = { draft: 'badge-warning', completed: 'badge-success', cancelled: 'badge-danger' };

// Completing or cancelling concerns both warehouses, and the server judges it by the source's project first.
const canDecide = (user, row) => row.status === 'draft'
  && [row.from_project_id, row.to_project_id].every((id) => mayDoWarehouse(user, 'manage', id ?? null));

export default function TransferList({ user, notice, onNotice }) {
  const { t, locale } = useLocale();
  const T = (key, values) => t(`inventory.transfers.${key}`, values);
  const [status, setStatus] = useState('');
  const { rows, more, loading, error, load } = useRows('/warehouses/transfers', { status });
  const [asking, setAsking] = useState(null);
  const [busy, setBusy] = useState(null);
  const [refused, setRefused] = useState(null); // { id, message }
  const [cancelling, setCancelling] = useState(null);
  const [cancelError, setCancelError] = useState('');

  const end = (row, side) => localizedName(row, locale, [side]) || '-';
  const refusal = (e, row) => {
    const line = row.items.find((item) => Number(item.item_id) === Number(e?.params?.material_id));
    return e?.code === 'insufficient_stock' && line && e.params.usable != null
      ? T('shortage', { item: itemLabel(line, locale), usable: quantityText(e.params.usable), requested: quantityText(e.params.requested), unit: line.unit || '' })
      : errorMessage(e, t);
  };
  const complete = async (row) => {
    setAsking(null); setBusy(row.id); setRefused(null); onNotice('');
    try {
      await sendJson(`/warehouses/transfers/${row.id}/complete`, 'PUT');
      onNotice(T('completed', { number: row.id }));
      load();
    } catch (e) { setRefused({ id: row.id, message: refusal(e, row) }); } finally { setBusy(null); }
  };
  const cancel = async (reason) => {
    const row = cancelling;
    setBusy(row.id); setCancelError(''); setRefused(null); onNotice('');
    try {
      await sendJson(`/warehouses/transfers/${row.id}/cancel`, 'PUT', { reason });
      setCancelling(null);
      onNotice(T('cancelled', { number: row.id }));
      load();
    } catch (e) { setCancelError(errorMessage(e, t)); } finally { setBusy(null); }
  };

  return (
    <>
      <div className="stock-filters">
        <label><span className="form-label">{t('common.status')}</span>
          <select className="form-select" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">{t('common.all')}</option>
            {STATUSES.map((value) => <option key={value} value={value}>{translateStatus(t, value)}</option>)}
          </select>
        </label>
      </div>
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={() => load(rows?.length || 0)} />}
      {loading && !rows && <LoadingState />}
      {rows?.length === 0 && <EmptyState message={T(status ? 'noMatch' : 'empty')} />}
      {rows?.length > 0 && (
        <ul className="stock-read-lines">
          {rows.map((row) => (
            <li key={row.id} data-item-id={row.id}>
              <div className="stock-read-main">
                <span><strong>{T('number', { number: row.id })}</strong> · {T('route', { from: end(row, 'from_name'), to: end(row, 'to_name') })}</span>
                <span className={`badge ${STATUS_BADGE[row.status] || 'badge-info'}`}>{translateStatus(t, row.status)}</span>
              </div>
              <ul className="stock-transfer-items">
                {(row.items || []).map((item, index) => <li key={index}><bdi>{itemLabel(item, locale)}</bdi>: {quantityText(item.quantity)} {item.unit}</li>)}
              </ul>
              <div className="stock-read-meta"><span>{formatDate(row.cancelled_at || row.transferred_at || row.created_at, locale)}</span>
                {row.cancel_reason && <span>{T('cancelReason', { reason: row.cancel_reason })}</span>}</div>
              {refused?.id === row.id && <p className="form-error" role="alert">{refused.message}</p>}
              {canDecide(user, row) && (
                <div className="stock-actions">
                  <button type="button" className="btn btn-primary" disabled={busy != null} aria-busy={busy === row.id || undefined} onClick={() => setAsking(row)}>{T('complete')}</button>
                  <button type="button" className="btn btn-outline" disabled={busy != null} onClick={() => { setCancelError(''); setCancelling(row); }}>{T('cancel')}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && <div className="load-more"><button type="button" className="btn" disabled={loading} onClick={() => load(rows.length)}>{t(loading ? 'common.loading' : 'common.pagination.loadMore')}</button></div>}
      <ConfirmDialog open={Boolean(asking)} title={asking ? T('completeTitle', { number: asking.id }) : ''} confirmLabel={T('complete')}
        message={asking ? T('completeMessage', { from: end(asking, 'from_name'), to: end(asking, 'to_name') }) : ''} onConfirm={() => complete(asking)} onCancel={() => setAsking(null)} />
      <ReasonDialog open={Boolean(cancelling)} title={cancelling ? T('cancelTitle', { number: cancelling.id }) : ''} message={T('cancelMessage')} confirmLabel={T('cancel')} cancelLabel={t('common.close')}
        reasonRequired busy={busy != null} error={cancelError} onConfirm={cancel} onCancel={() => setCancelling(null)} />
    </>
  );
}
