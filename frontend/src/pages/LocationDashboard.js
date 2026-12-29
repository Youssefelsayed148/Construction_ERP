import { projectApi as fetchApi } from '../components/project/projectApi';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useLocale } from '../hooks/useLocale';
import { FORMAT_LOCALE } from '../i18n/config';
import LoadMore from '../components/common/LoadMore';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { errorMessage } from '../utils/errorMessage';
import { projectCan } from '../utils/projectActions';
import { translateEnum } from '../i18n/enums';
import { localizedName } from '../utils/formatters';
import { orderedTree } from '../utils/locationTree';
import LocationForm, { isSystemLocation } from './LocationForm';
import {
  Building2, Layers, MapPin, AlertTriangle, FileText,
  Users, Camera, Wallet, RefreshCw, Plus, Pencil, Trash2, EyeOff, Eye,
} from 'lucide-react';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const TYPE_ICONS = {
  building: Building2,
  floor: Layers,
  site: MapPin,
  zone: MapPin,
  area: MapPin,
  room: Layers,
};

export default function LocationDashboard() {
  const { id: projectId } = useParams();
  const { locale, t } = useLocale();
  const [locations, setLocations] = useState([]);
  const locationsLength = useRef(0); locationsLength.current = locations.length;
  const [selected, setSelected] = useState(null);
  const [progress, setProgress] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // { location } to edit, { parentId } to add
  const [confirming, setConfirming] = useState(null); // 'deactivate' | 'delete' of the selected place
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const can = projectCan(projectId);
  const seesProgress = can('GET /quantities/progress/location/:locationId');

  const L = {
    en: {
      title: 'Locations & Quantities', select: 'Select a location',
      planned: 'Planned', executed: 'Executed', approved: 'Approved',
      certified: 'Certified', remaining: 'Remaining',
      physical: 'Physical Progress', approvedProgress: 'Approved Progress',
      certifiedProgress: 'Certified Progress', measurements: 'Measurements',
      documents: 'Documents', qhse: 'Quality & HSE', cost: 'Cost & Budget',
      labour: 'Labour', ncr: 'NCRs', observations: 'Observations', spent: 'Spent',
      budget: 'Budget', totalPaid: 'Paid', manDays: 'Man-days',
    },
    ar: {
      title: 'المواقع والكميات', select: 'اختر موقعاً',
      planned: 'المخطط', executed: 'المنفذ', approved: 'المعتمد',
      certified: 'المُصادق', remaining: 'المتبقي',
      physical: 'الإنجاز الفعلي', approvedProgress: 'الإنجاز المعتمد', certifiedProgress: 'الإنجاز المصادق',
      measurements: 'القياسات',
      documents: 'المستندات', qhse: 'الجودة والسلامة', cost: 'التكلفة والميزانية',
      labour: 'العمالة', ncr: 'مخالفات', observations: 'ملاحظات', spent: 'المصروف',
      budget: 'الميزانية', totalPaid: 'مدفوع', manDays: 'أيام عمل',
    },
  }[locale === 'en' ? 'en' : 'ar'];

  const loadLocations = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '1000', offset: String(append ? locationsLength.current : 0) });
      const r = await fetchApi(`${API_URL}/locations/project/${projectId}?${params}`);
      setLocations(current => append ? [...current, ...(r.data || [])] : (r.data || []));
      setTotalCount(r.totalCount ?? null);
      // Default selection: the project root.
      setSelected((current) => (r.data || []).find((row) => row.id === current?.id) || (append && current) || orderedTree(r.data || [])[0] || null);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [projectId]);

  const loadProgress = useCallback(async (locationId) => {
    if (!seesProgress) return;
    setProgress(null); setDashboard(null);
    try {
      const [p, d] = await Promise.all([
        fetchApi(`${API_URL}/quantities/progress/location/${locationId}`),
        fetchApi(`${API_URL}/quantities/locations/${locationId}/dashboard`),
      ]);
      setProgress(p.data);
      setDashboard(d.data);
      setError(null);
    } catch (e) {
      if (e.status !== 403) setError(e);
    }
  }, [seesProgress]);

  useEffect(() => { loadLocations(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (selected) loadProgress(selected.id); }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const reload = () => { loadLocations(); if (selected) loadProgress(selected.id); };

  const write = (path, method, body) => fetchApi(`${API_URL}/locations${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const save = async (body) => {
    if (editing.location) await write(`/${editing.location.id}`, 'PUT', body);
    else setSelected((await write('', 'POST', { project_id: Number(projectId), ...body })).data);
    setEditing(null); setActionError(null);
    await loadLocations();
  };
  const change = async (run) => {
    setConfirming(null); setBusy(true); setActionError(null);
    try { await run(); await loadLocations(); } catch (e) { setActionError(e); } finally { setBusy(false); }
  };
  const setActive = (active) => change(() => write(`/${selected.id}`, 'PUT', { is_active: active }));
  const remove = () => change(() => write(`/${selected.id}`, 'DELETE'));
  const active = selected?.is_active !== false;
  const fixed = isSystemLocation(selected);

  const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString(FORMAT_LOCALE[locale], { maximumFractionDigits: 2 }));
  const pct = (n) => (n == null ? '—' : `${Number(n).toFixed(1)}%`);

  const StatRow = ({ label, value, accent }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--color-border, #e5e7eb)' }}>
      <span style={{ color: 'var(--color-text-secondary)' }}>{label}</span>
      <span style={{ fontWeight: 600, color: accent || 'var(--color-text-primary)' }}>{value}</span>
    </div>
  );

  return (
    <div className="page-container">
      <div className="project-page-actions">
        {can('POST /locations') && <button type="button" className="btn btn-primary" onClick={() => setEditing({ parentId: null })}><Plus size={14} aria-hidden="true" /> {t('locations.add')}</button>}
        <button className="btn btn-outline" onClick={reload} aria-label={t('common.buttons.refresh')} title={t('common.buttons.refresh')}><RefreshCw size={14} aria-hidden="true" /></button>
      </div>

      {error && <ErrorState message={errorMessage(error, t)} onRetry={reload} />}

      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}

      <div className="responsive-grid responsive-grid--sidebar" style={{ gap: 20 }}>
        {/* Location tree */}
        <div className="card" style={{ alignSelf: 'start' }}>
          <div className="card-header"><span className="card-title">{L.select}</span></div>
          <div style={{ padding: 8 }}>
            {loading && locations.length === 0 && <LoadingState />}
            {!loading && !error && locations.length === 0 && <EmptyState message={t(can('POST /locations') ? 'locations.emptyAdd' : 'locations.empty')} />}
            {orderedTree(locations).map((loc) => {
              const Icon = TYPE_ICONS[loc.location_type_code] || MapPin;
              const current = selected?.id === loc.id;
              return (
                <button
                  key={loc.id}
                  onClick={() => setSelected(loc)}
                  type="button" aria-pressed={current}
                  className={current ? 'btn btn-primary' : 'btn'}
                  style={{ display: 'flex', flexWrap: 'wrap', whiteSpace: 'normal', alignItems: 'center', gap: '2px 6px', width: '100%', textAlign: 'start', justifyContent: 'flex-start', paddingInlineStart: `${8 + Math.min(loc.depth, 6) * 16}px`, marginBottom: 2, opacity: loc.is_active === false ? 0.65 : 1 }}
                >
                  <Icon size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: 13 }}>{localizedName(loc, locale)}</span>
                  {loc.location_type_code && <span style={{ fontSize: 11 }}>({translateEnum(t, 'locationType', loc.location_type_code)})</span>}
                  {loc.is_active === false && <span style={{ fontSize: 11 }}>· {t('locations.inactive')}</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Progress + dashboard sections */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
          {selected && ['POST /locations', 'PUT /locations/:id', 'DELETE /locations/:id'].some(can) && (
            <div className="card">
              <div className="card-header"><span className="card-title"><bdi>{localizedName(selected, locale)}</bdi>{selected.code && <small> <bdi>({selected.code})</bdi></small>}</span></div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {can('POST /locations') && active && selected.code !== 'UNASSIGNED' && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setEditing({ parentId: selected.id })}><Plus size={14} aria-hidden="true" /> {t('locations.addInside')}</button>}
                {can('PUT /locations/:id') && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setEditing({ location: selected })}><Pencil size={14} aria-hidden="true" /> {t('common.edit')}</button>}
                {can('PUT /locations/:id') && !fixed && (active
                  ? <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setConfirming('deactivate')}><EyeOff size={14} aria-hidden="true" /> {t('locations.deactivate')}</button>
                  : <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setActive(true)}><Eye size={14} aria-hidden="true" /> {t('locations.activate')}</button>)}
                {can('DELETE /locations/:id') && !fixed && <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setConfirming('delete')}><Trash2 size={14} aria-hidden="true" /> {t('common.delete')}</button>}
              </div>
            </div>
          )}
          {seesProgress && !selected && !loading && locations.length > 0 && <div className="card">{L.select}</div>}

          {progress && (
            <div className="card">
              <div className="card-header">
                <span className="card-title">
                  <Building2 size={16} style={{ display: 'inline', marginRight: 6 }} />
                  {localizedName(progress.location, locale)} — {translateEnum(t, 'locationType', selected?.location_type_code)}
                </span>
              </div>
              <div className="stats-grid" style={{ marginBottom: 0 }}>
                <div className="stat-card"><div className="stat-value">{fmt(progress.planned_quantity)}</div><div className="stat-label">{L.planned}</div></div>
                <div className="stat-card"><div className="stat-value">{fmt(progress.executed_quantity)}</div><div className="stat-label">{L.executed}</div></div>
                <div className="stat-card"><div className="stat-value">{fmt(progress.consultant_approved_quantity)}</div><div className="stat-label">{L.approved}</div></div>
                <div className="stat-card"><div className="stat-value">{fmt(progress.certified_quantity)}</div><div className="stat-label">{L.certified}</div></div>
                <div className="stat-card"><div className="stat-value" style={{ color: 'var(--color-warning, #a16207)' }}>{fmt(progress.remaining_quantity)}</div><div className="stat-label">{L.remaining}</div></div>
              </div>
              <div style={{ padding: '12px 16px' }}>
                <StatRow label={L.physical} value={pct(progress.physical_progress)} />
                <StatRow label={L.approvedProgress} value={pct(progress.approved_progress)} />
                <StatRow label={L.certifiedProgress} value={pct(progress.certified_progress)} />
                <StatRow label={L.measurements} value={progress.measurement_count} />
              </div>
            </div>
          )}
      <LoadMore loadedCount={locations.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadLocations({ append: true })} />

          {dashboard && dashboard.documents && (
            <div className="card">
              <div className="card-header"><span className="card-title"><FileText size={16} style={{ display: 'inline', marginRight: 6 }} />{L.documents}</span></div>
              <div style={{ padding: 16 }}>{dashboard.documents.count}</div>
            </div>
          )}

          {dashboard && dashboard.qhse && (
            <div className="card">
              <div className="card-header"><span className="card-title"><AlertTriangle size={16} style={{ display: 'inline', marginRight: 6 }} />{L.qhse}</span></div>
              <div style={{ padding: 16, display: 'flex', gap: 24 }}>
                <div><div style={{ fontWeight: 700 }}>{dashboard.qhse.ncr}</div><div style={{ fontSize: 12, opacity: 0.7 }}>{L.ncr}</div></div>
                <div><div style={{ fontWeight: 700 }}>{dashboard.qhse.observations}</div><div style={{ fontSize: 12, opacity: 0.7 }}>{L.observations}</div></div>
              </div>
            </div>
          )}

          {dashboard && dashboard.cost && (
            <div className="card">
              <div className="card-header"><span className="card-title"><Wallet size={16} style={{ display: 'inline', marginRight: 6 }} />{L.cost}</span></div>
              <div style={{ padding: 16 }}>
                <StatRow label={L.spent} value={fmt(dashboard.cost.spent)} />
                <StatRow label={L.budget} value={fmt(dashboard.cost.budget)} />
              </div>
            </div>
          )}

          {dashboard && dashboard.labour && (
            <div className="card">
              <div className="card-header"><span className="card-title"><Users size={16} style={{ display: 'inline', marginRight: 6 }} />{L.labour}</span></div>
              <div style={{ padding: 16 }}>
                <StatRow label={L.totalPaid} value={fmt(dashboard.labour.total_paid)} />
                <StatRow label={L.manDays} value={fmt(dashboard.labour.man_days)} />
              </div>
            </div>
          )}

          {progress && progress.measurement_count === 0 && (
            <div className="card" style={{ textAlign: 'center', padding: 32, color: 'var(--color-text-secondary)' }}>
              <Camera size={32} style={{ marginBottom: 8 }} />
              <div>{L.measurements}: 0</div>
            </div>
          )}
        </div>
      </div>
      {editing && <LocationForm {...editing} locations={locations} onSubmit={save} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(confirming)} title={confirming === 'delete' ? t('locations.deleteTitle') : t('locations.deactivateTitle')}
        message={confirming ? t(confirming === 'delete' ? 'locations.deleteMessage' : 'locations.deactivateMessage', { name: localizedName(selected, locale) }) : ''}
        confirmLabel={confirming === 'delete' ? t('common.delete') : t('locations.deactivate')} destructive={confirming === 'delete'}
        onConfirm={() => (confirming === 'delete' ? remove() : setActive(false))} onCancel={() => setConfirming(null)} />
    </div>
  );
}
