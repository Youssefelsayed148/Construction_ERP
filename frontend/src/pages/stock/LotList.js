import React, { useState } from 'react';
import { useLocale } from '../../hooks/useLocale';
import { translateStatus } from '../../i18n/enums';
import { formatDate, localizedName } from '../../utils/formatters';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { sendJson } from '../mywork/api';
import { itemLabel, materialOf, mayDo, refusalText } from './documents';
import { quantityText } from './ItemPicker';
import useRows from './useRows';

const STATUSES = ['active', 'blocked', 'expired'];
const STATUS_BADGE = { active: 'badge-success', blocked: 'badge-warning', expired: 'badge-danger' };
const PERIODS = [30, 60, 90];

const isPast = (date) => date != null && new Date(date) < new Date().setHours(0, 0, 0, 0);
// The nightly sweep marks expired lots; until it has run, the date already decides.
const statusOf = (lot) => (lot.status === 'active' && isPast(lot.expiry_date) ? 'expired' : lot.status);
const warehouseName = (lot, locale) => localizedName({ name: lot.warehouse_name, name_en: lot.warehouse_name_en, name_ar: lot.warehouse_name_ar }, locale);

export default function LotList({ user, warehouses, includeEmpty, onIncludeEmpty, notice, onNotice }) {
  const { t, locale } = useLocale();
  const L = (key, values) => t(`inventory.lots.${key}`, values);
  const [expiring, setExpiring] = useState(false);
  const [days, setDays] = useState(String(PERIODS[0]));
  const [warehouseId, setWarehouseId] = useState('');
  const [status, setStatus] = useState('');
  const { rows, more, loading, error, load } = useRows(expiring ? '/inventory/lots/expiring' : '/inventory/lots', expiring
    ? { warehouse_id: warehouseId, within_days: days } : { warehouse_id: warehouseId, status, include_empty: includeEmpty ? 'true' : '' });
  const [asking, setAsking] = useState(null); // { lot, block }
  const [busy, setBusy] = useState(null);
  const [refused, setRefused] = useState(null); // { id, error }

  const change = async ({ lot, block }) => {
    setAsking(null); setBusy(lot.lot_id); setRefused(null); onNotice('');
    try {
      const { data } = await sendJson(`/inventory/lots/${lot.lot_id}/status`, 'PUT', { status: block ? 'blocked' : 'active' });
      onNotice(L(block ? 'blocked' : data?.status === 'expired' ? 'releasedExpired' : 'released', { number: lot.lot_number }));
      load();
    } catch (e) { setRefused({ id: lot.lot_id, error: e }); } finally { setBusy(null); }
  };

  const filtered = warehouseId || status;
  return (
    <>
      <div className="stock-filters">
        <label><span className="form-label">{L('show')}</span>
          <select className="form-select" value={expiring ? 'expiring' : ''} onChange={(event) => setExpiring(Boolean(event.target.value))}>
            <option value="">{L('showAll')}</option>
            <option value="expiring">{L('showExpiring')}</option>
          </select>
        </label>
        {expiring ? (
          <label><span className="form-label">{L('within')}</span>
            <select className="form-select" value={days} onChange={(event) => setDays(event.target.value)}>
              {PERIODS.map((count) => <option key={count} value={count}>{L('days', { count })}</option>)}
            </select>
          </label>
        ) : (
          <label><span className="form-label">{t('common.status')}</span>
            <select className="form-select" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">{t('common.all')}</option>
              {STATUSES.map((value) => <option key={value} value={value}>{translateStatus(t, value)}</option>)}
            </select>
          </label>
        )}
        {warehouses.length > 0 && (
          <label><span className="form-label">{t('inventory.documents.warehouse')}</span>
            <select className="form-select" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
              <option value="">{t('common.all')}</option>
              {warehouses.map((item) => <option key={item.id} value={item.id}>{localizedName(item, locale)}</option>)}
            </select>
          </label>
        )}
        {!expiring && (
          <label className="stock-check"><input type="checkbox" checked={includeEmpty} onChange={(event) => onIncludeEmpty(event.target.checked)} /><span>{L('includeEmpty')}</span></label>
        )}
      </div>
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {error && <ErrorState message={refusalText(error, t)} onRetry={() => load(rows?.length || 0)} />}
      {loading && !rows && <LoadingState />}
      {rows?.length === 0 && <EmptyState message={L(expiring ? 'noneExpiring' : filtered ? 'noMatch' : 'empty')} />}
      {rows?.length > 0 && (
        <ul className="stock-read-lines">
          {rows.map((lot) => {
            const shown = statusOf(lot);
            const unit = lot.unit || '';
            return (
              <li key={lot.lot_id} data-item-id={lot.lot_id}>
                <div className="stock-read-main">
                  <span><strong><bdi>{lot.lot_number}</bdi></strong> · <bdi>{itemLabel(materialOf(lot), locale)}</bdi></span>
                  <span className={`badge ${STATUS_BADGE[shown] || 'badge-info'}`}>{translateStatus(t, shown)}</span>
                </div>
                <div className="stock-read-meta">
                  <span>{warehouseName(lot, locale)}</span>
                  <span>{L('inStock', { quantity: quantityText(lot.physical), unit })}</span>
                  {Number(lot.quarantined) > 0 && <span>{L('inspection', { quantity: quantityText(lot.quarantined), unit })}</span>}
                  <span>{lot.expiry_date ? L(isPast(lot.expiry_date) ? 'expiredOn' : 'expiresOn', { date: formatDate(lot.expiry_date, locale) }) : L('noExpiry')}</span>
                  {lot.days_to_expiry >= 0 && <span>{L('daysLeft', { count: lot.days_to_expiry })}</span>}
                  {lot.batch_number && <span>{L('batchValue', { number: lot.batch_number })}</span>}
                  <span>{L('receivedOn', { date: formatDate(lot.received_date, locale) })}</span>
                </div>
                {refused?.id === lot.lot_id && <p className="form-error" role="alert">{refusalText(refused.error, t)}</p>}
                {mayDo(user, 'edit', lot.project_id ?? null) && (
                  <div className="stock-actions">
                    <button type="button" className="btn btn-outline" disabled={busy != null} aria-busy={busy === lot.lot_id || undefined}
                      onClick={() => setAsking({ lot, block: lot.status !== 'blocked' })}>{L(lot.status === 'blocked' ? 'release' : 'block')}</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {more && <div className="load-more"><button type="button" className="btn" disabled={loading} onClick={() => load(rows.length)}>{t(loading ? 'common.loading' : 'common.pagination.loadMore')}</button></div>}
      <ConfirmDialog open={Boolean(asking)} title={asking ? L(asking.block ? 'blockTitle' : 'releaseTitle', { number: asking.lot.lot_number }) : ''}
        message={asking ? L(asking.block ? 'blockMessage' : 'releaseMessage') : ''} confirmLabel={L(asking?.block ? 'block' : 'release')} destructive={Boolean(asking?.block)}
        onConfirm={() => change(asking)} onCancel={() => setAsking(null)} />
    </>
  );
}
