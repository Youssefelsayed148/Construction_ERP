import { apiBody } from '../services/apiClient';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocale } from '../hooks/useLocale';
import ConfirmDialog from '../components/common/ConfirmDialog';
import LoadMore from '../components/common/LoadMore';
import { mayLoad } from '../utils/access';
import { useSideList } from './company/shared';
import { authService } from '../services/api';
import { errorMessage } from '../utils/errorMessage';
import { ErrorState } from '../components/common/States';
import { Search, Plus, Edit, Eye, Trash2, Wrench, X } from 'lucide-react';
import { localizedName } from '../utils/formatters';
import { translateStatus } from '../i18n/enums';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiBody(url, { headers: headers(), ...options });

const CATEGORY_LABELS = {
  en: {
    earthmoving: 'Earthmoving', lifting: 'Lifting', concrete: 'Concrete',
    compaction: 'Compaction', transport: 'Transport', generator: 'Generator',
    tool: 'Tool', pump: 'Pump', scaffolding: 'Scaffolding', other: 'Other'
  },
  ar: {
    earthmoving: 'حفر وتحميل', lifting: 'رفع', concrete: 'خرسانة',
    compaction: 'دك وضغط', transport: 'نقل', generator: 'مولدات',
    tool: 'أدوات', pump: 'مضخات', scaffolding: 'سقالات', other: 'أخرى'
  }
};

// The states the API keeps (routes/assets.js), each with its badge.
const STATUSES = { active: 'badge-success', maintenance: 'badge-warning', repair: 'badge-warning', out_of_service: 'badge-danger' };
const STATUS_KEYS = { active: 'inService', maintenance: 'maintenance', repair: 'repair', out_of_service: 'outOfService' };

const EQUIPMENT_TYPE_LABELS = {
  en: { owned: 'Owned', rented: 'Rented' },
  ar: { owned: 'مملوكة', rented: 'مستأجرة' }
};

function Assets() {
  const { t, locale } = useLocale();
  const user = authService.getCurrentUser();
  const mayCreate = mayLoad(user, 'assets', 'create');
  const mayEdit = mayLoad(user, 'assets', 'edit');
  const mayDelete = mayLoad(user, 'assets', 'delete');
  const [assets, setAssets] = useState([]);
  const assetsLength = useRef(0);
  assetsLength.current = assets.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingAsset, setEditingAsset] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadAssets = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (selectedCategory) params.append('category', selectedCategory);
      if (searchQuery) params.append('search', searchQuery);
      params.append('limit', '200');
      params.append('offset', String(append ? assetsLength.current : 0));
      const res = await fetchApi(`${API_URL}/assets?${params}`);
      if (res.success) {
        setAssets(current => append ? [...current, ...(res.data || [])] : (res.data || []));
        setTotalCount(res.totalCount ?? null);
      }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [selectedCategory, searchQuery]);

  useEffect(() => { loadAssets(); }, [loadAssets]);

  const handleDelete = (id) => setDeleteTarget(assets.find((item) => item.id === id));

  const confirmDelete = async () => {
    const id = deleteTarget?.id;
    setDeleteTarget(null);
    if (!id) return;
    setActionError(null);
    try {
      await fetchApi(`${API_URL}/assets/${id}`, { method: 'DELETE' });
      loadAssets();
    } catch (e) { setActionError(e); }
  };

  const categoryLabel = (cat) => CATEGORY_LABELS[locale]?.[cat] || cat;
  const typeLabel = (t) => EQUIPMENT_TYPE_LABELS[locale]?.[t] || t;
  const assetName = (asset) => localizedName(asset, locale);

  const categories = ['earthmoving', 'lifting', 'concrete', 'compaction', 'transport', 'generator', 'tool', 'pump', 'scaffolding', 'other'];

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('assets.title') || (t('assets.title'))}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('assets.system.projectEquipmentAssetManagement')}
          </p>
        </div>
        {mayCreate && <button className="btn btn-primary" onClick={() => { setEditingAsset(null); setShowModal(true); }}>
          <Plus size={16} />
          {t('assets.system.addEquipment')}
        </button>}
      </div>

      <div className="level-line" />

      <div className="filter-chips">
        <button
          className={`btn ${!selectedCategory ? 'btn-primary' : ''}`}
          style={{ padding: '6px 16px', fontSize: '13px' }}
          onClick={() => setSelectedCategory('')}
        >
          {t('common.all')}
        </button>
        {categories.map(cat => (
          <button
            key={cat}
            className={`btn ${selectedCategory === cat ? 'btn-primary' : ''}`}
            style={{ padding: '6px 16px', fontSize: '13px' }}
            onClick={() => setSelectedCategory(cat)}
          >
            {categoryLabel(cat)}
          </button>
        ))}
      </div>

      <div style={{ marginBottom: '20px' }}>
        <div className="search-box">
          <Search size={16} style={{ color: 'var(--color-text-secondary)' }} />
          <input
            className="form-input"
            enterKeyHint="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('assets.system.searchEquipment')}
            aria-label={t('assets.system.searchEquipment')}
          />
          {searchQuery && (
            <button type="button" className="search-clear" aria-label={t('navigation.mobile.clearSearch')} onClick={() => setSearchQuery('')}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadAssets()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : assets.length === 0 ? !loadError && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <Wrench size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('assets.system.noEquipmentFoundAddYourFirstEquipment')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table table-cards" role="table">
            <thead>
              <tr role="row">
                <th role="columnheader">{t('common.code')}</th>
                <th role="columnheader">{t('common.name')}</th>
                <th role="columnheader">{t('common.category')}</th>
                <th role="columnheader">{t('assets.system.type')}</th>
                <th role="columnheader">{t('assets.system.hourlyRate')}</th>
                <th role="columnheader">{t('assets.system.dailyRate')}</th>
                <th role="columnheader">{t('common.status')}</th>
                <th role="columnheader">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {assets.map(asset => (
                <tr role="row" key={asset.id} data-item-id={asset.id}>
                  <td role="cell" data-label={t('common.code')} style={{ fontFamily: 'monospace', color: 'var(--color-accent)' }}>{asset.code}</td>
                  <td role="cell" className="cell-title">{assetName(asset)}</td>
                  <td role="cell" data-label={t('common.category')} style={{ color: 'var(--color-text-secondary)', fontSize: '13px' }}>{categoryLabel(asset.category)}</td>
                  <td role="cell" data-label={t('assets.system.type')} style={{ fontSize: '13px' }}>{typeLabel(asset.equipment_type)}</td>
                  <td role="cell" data-label={t('assets.system.hourlyRate')} style={{ fontFamily: 'monospace' }}>{asset.hourly_rate != null ? Number(asset.hourly_rate).toFixed(2) : '-'}</td>
                  <td role="cell" data-label={t('assets.system.dailyRate')} style={{ fontFamily: 'monospace' }}>{asset.daily_rate != null ? Number(asset.daily_rate).toFixed(2) : '-'}</td>
                  <td role="cell" data-label={t('common.status')}>
                    <span className={`badge ${STATUSES[asset.status] || 'badge-info'}`}>
                      {STATUS_KEYS[asset.status] ? t(`assets.system.${STATUS_KEYS[asset.status]}`) : translateStatus(t, asset.status) || '—'}
                    </span>
                  </td>
                  <td role="cell" className="cell-actions">
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button className="btn" style={{ padding: '6px 10px' }} title={t(mayEdit ? 'common.edit' : 'common.view')} aria-label={t(mayEdit ? 'common.edit' : 'common.view')} onClick={() => { setEditingAsset(asset); setShowModal(true); }}>
                        {mayEdit ? <Edit size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      </button>
                      {mayDelete && <button className="btn btn-danger" style={{ padding: '6px 10px' }} title={t('common.delete')} aria-label={t('common.delete')} onClick={() => handleDelete(asset.id)}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore loadedCount={assets.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadAssets({ append: true })} />

      {showModal && <AssetModal
        readOnly={Boolean(editingAsset) && !mayEdit}
        asset={editingAsset}
        locale={locale}
        t={t}
        onClose={() => setShowModal(false)}
        onSave={loadAssets}
      />}
      <ConfirmDialog open={Boolean(deleteTarget)} title={t('common.dialogs.confirmTitle')} message={t('common.dialogs.confirmDelete')} confirmLabel={t('common.delete')} destructive requireText={localizedName(deleteTarget, locale)} onConfirm={confirmDelete} onCancel={() => setDeleteTarget(null)} />
    </div>
  );
}

function AssetModal({ readOnly, asset, locale, t, onClose, onSave }) {
  const isEdit = !!asset;
  const mayChooseProject = mayLoad(authService.getCurrentUser(), 'projects');
  const { rows: projects, error: projectsError, reload } = useSideList('/projects?status=active&limit=1000', !readOnly && mayChooseProject);
  const [form, setForm] = useState({
    name_en: asset?.name_en || '',
    name_ar: asset?.name_ar || '',
    category: asset?.category || '',
    equipment_type: asset?.equipment_type || '',
    manufacturer: asset?.manufacturer || '',
    model: asset?.model || '',
    serial_number: asset?.serial_number || '',
    purchase_date: asset?.purchase_date ? asset.purchase_date.slice(0, 10) : '',
    purchase_cost: asset?.purchase_cost || '',
    hourly_rate: asset?.hourly_rate || '',
    daily_rate: asset?.daily_rate || '',
    operator_required: asset?.operator_required || false,
    current_project_id: asset?.current_project_id || '',
    status: asset?.status || 'active',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = isEdit ? `${API_URL}/assets/${asset.id}` : `${API_URL}/assets`;
      const method = isEdit ? 'PUT' : 'POST';
      // A blank amount is left out of a new asset; on an existing one it clears the stored amount.
      const amount = (value) => (value === '' ? (isEdit ? null : undefined) : Number(value));
      // A new asset starts active; a state the update route does not know is left as it is.
      const { status, ...fields } = form;
      const payload = {
        ...fields,
        ...(isEdit && STATUSES[status] ? { status } : {}),
        purchase_date: form.purchase_date || null,
        purchase_cost: amount(form.purchase_cost),
        hourly_rate: amount(form.hourly_rate),
        daily_rate: amount(form.daily_rate),
        current_project_id: form.current_project_id ? Number(form.current_project_id) : null,
      };
      const res = await fetchApi(url, { method, body: JSON.stringify(payload) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  const CATEGORIES = ['earthmoving', 'lifting', 'concrete', 'compaction', 'transport', 'generator', 'tool', 'pump', 'scaffolding', 'other'];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit
              ? (t('assets.system.edit', { code: asset.code }))
              : (t('assets.system.addNewEquipment'))}
          </h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="asset-form" onSubmit={handleSubmit}><fieldset className="plain-fieldset" disabled={readOnly}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {isEdit && (
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-code">{t('common.code')}</label>
                  <input id="asset-code" className="form-input" value={asset.code} disabled />
                </div>
              )}

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-name-en">{t('assets.system.englishName')}</label>
                  <input id="asset-name-en" className="form-input" value={form.name_en} onChange={e => handleChange('name_en', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-name-ar">الاسم العربي *</label>
                  <input id="asset-name-ar" className="form-input" value={form.name_ar} onChange={e => handleChange('name_ar', e.target.value)} required />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-category">{t('common.category')} *</label>
                  <select id="asset-category" className="form-select" value={form.category} onChange={e => handleChange('category', e.target.value)} required>
                    <option value="">-- {t('assets.system.selectCategory')} --</option>
                    {CATEGORIES.map(c => (
                      <option key={c} value={c}>{CATEGORY_LABELS[locale]?.[c] || c}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-equipment-type">{t('assets.system.equipmentType')} *</label>
                  <select id="asset-equipment-type" className="form-select" value={form.equipment_type} onChange={e => handleChange('equipment_type', e.target.value)} required>
                    <option value="">-- {t('assets.system.selectType')} --</option>
                    <option value="owned">{t('assets.system.owned')}</option>
                    <option value="rented">{t('assets.system.rented')}</option>
                  </select>
                </div>
              </div>

              <div className="responsive-grid responsive-grid--three" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-manufacturer">{t('assets.system.manufacturer')}</label>
                  <input id="asset-manufacturer" className="form-input" value={form.manufacturer} onChange={e => handleChange('manufacturer', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-model">{t('assets.system.model')}</label>
                  <input id="asset-model" className="form-input" value={form.model} onChange={e => handleChange('model', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-serial-number">{t('assets.system.serialNumber')}</label>
                  <input id="asset-serial-number" className="form-input" value={form.serial_number} onChange={e => handleChange('serial_number', e.target.value)} />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-purchase-date">{t('assets.system.purchaseDate')}</label>
                  <input id="asset-purchase-date" className="form-input" type="date" value={form.purchase_date} onChange={e => handleChange('purchase_date', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-purchase-cost">{t('assets.system.purchaseCost')}</label>
                  <input id="asset-purchase-cost" className="form-input" type="number" inputMode="decimal" step="0.01" value={form.purchase_cost} onChange={e => handleChange('purchase_cost', e.target.value)} />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-hourly-rate">{t('assets.system.hourlyRate')}</label>
                  <input id="asset-hourly-rate" className="form-input" type="number" inputMode="decimal" step="0.01" value={form.hourly_rate} onChange={e => handleChange('hourly_rate', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-daily-rate">{t('assets.system.dailyRate')}</label>
                  <input id="asset-daily-rate" className="form-input" type="number" inputMode="decimal" step="0.01" value={form.daily_rate} onChange={e => handleChange('daily_rate', e.target.value)} />
                </div>
              </div>

              {isEdit && (
                <div className="form-group">
                  <label className="form-label" htmlFor="asset-status">{t('common.status')}</label>
                  <select id="asset-status" className="form-select" value={form.status} onChange={e => handleChange('status', e.target.value)}>
                    {!STATUSES[form.status] && <option value={form.status} disabled>{translateStatus(t, form.status)}</option>}
                    {Object.keys(STATUSES).map(s => <option key={s} value={s}>{t(`assets.system.${STATUS_KEYS[s]}`)}</option>)}
                  </select>
                </div>
              )}

              {(mayChooseProject || isEdit) && <div className="form-group">
                <label className="form-label" htmlFor="asset-current-project-id">{t('assets.system.location')}</label>
                <select id="asset-current-project-id" className="form-select" value={form.current_project_id} disabled={!mayChooseProject} onChange={e => handleChange('current_project_id', e.target.value)}>
                  <option value="">{t('assets.system.inYardUnassigned')}</option>
                  {form.current_project_id && !projects.some(p => String(p.id) === String(form.current_project_id)) && (
                    <option value={form.current_project_id} disabled>
                      {localizedName(asset, locale, 'current_project_name') || t('assets.inactiveProject')}
                    </option>
                  )}
                  {projects.map(p => (
                    <option key={p.id} value={p.id}>{localizedName(p, locale)} ({p.code})</option>
                  ))}
                </select>
                {projectsError && <ErrorState message={errorMessage(projectsError, t)} onRetry={reload} />}
              </div>}

              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.operator_required} onChange={e => handleChange('operator_required', e.target.checked)} />
                  <span className="form-label" style={{ margin: 0 }}>{t('assets.system.operatorRequired')}</span>
                </label>
              </div>

              {error && <div className="alert alert-danger">{error}</div>}
            </div>
          </fieldset></form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t(readOnly ? 'common.close' : 'common.cancel')}</button>
          {!readOnly && <button type="submit" form="asset-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>}
        </div>
      </div>
    </div>
  );
}

export default Assets;
