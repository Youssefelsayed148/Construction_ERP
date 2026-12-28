import { apiBody } from '../services/apiClient';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocale } from '../hooks/useLocale';
import ReasonDialog from '../components/common/ReasonDialog';
import LoadMore from '../components/common/LoadMore';
import { mayLoad } from '../utils/access';
import { useSideList } from './company/shared';
import { authService } from '../services/api';
import { errorMessage } from '../utils/errorMessage';
import { ErrorState } from '../components/common/States';
import { Search, Plus, Edit, Eye, Trash2, Truck, X, RotateCcw } from 'lucide-react';
import EGYPT_CITIES from '../constants/egyptCities';
import { localizedName, pickByLocale } from '../utils/formatters';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiBody(url, { headers: headers(), ...options });

const SPECIALTY_LABELS = {
  en: {
    concrete: 'Concrete', steel: 'Steel', electrical: 'Electrical', plumbing: 'Plumbing',
    wood: 'Wood', paint_coating: 'Paint & Coating', aggregate: 'Aggregate',
    equipment: 'Equipment', safety: 'Safety', general: 'General', other: 'Other'
  },
  ar: {
    concrete: 'خرسانة', steel: 'حديد', electrical: 'كهرباء', plumbing: 'سباكة',
    wood: 'خشب', paint_coating: 'دهانات', aggregate: 'ركام',
    equipment: 'معدات', safety: 'سلامة', general: 'عام', other: 'أخرى'
  }
};

const specialties = ['concrete', 'steel', 'electrical', 'plumbing', 'wood', 'paint_coating', 'aggregate', 'equipment', 'safety', 'general', 'other'];

function Suppliers() {
  const { t, locale } = useLocale();
  const user = authService.getCurrentUser();
  const mayCreate = mayLoad(user, 'suppliers', 'create');
  const mayEdit = mayLoad(user, 'suppliers', 'edit');
  const mayDelete = mayLoad(user, 'suppliers', 'delete');
  const [suppliers, setSuppliers] = useState([]);
  const suppliersLength = useRef(0);
  suppliersLength.current = suppliers.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [selectedSpecialty, setSelectedSpecialty] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [dialogError, setDialogError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSuppliers = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (selectedSpecialty) params.append('specialty', selectedSpecialty);
      if (searchQuery) params.append('search', searchQuery);
      params.append('limit', '200');
      params.append('offset', String(append ? suppliersLength.current : 0));
      if (showDeleted) params.append('include_deleted', 'true');
      const res = await fetchApi(`${API_URL}/suppliers?${params}`);
      if (res.success) {
        setSuppliers(current => append ? [...current, ...(res.data || [])] : (res.data || []));
        setTotalCount(res.totalCount ?? null);
      }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [selectedSpecialty, searchQuery, showDeleted]);

  useEffect(() => { loadSuppliers(); }, [loadSuppliers]);

  // Soft delete: the supplier is hidden, not destroyed; a reason is optional for masters.
  const confirmDelete = async (reason) => {
    setBusy(true); setDialogError('');
    try {
      await fetchApi(`${API_URL}/suppliers/${deleteTarget.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) });
      setDeleteTarget(null);
      loadSuppliers();
    } catch (e) { setDialogError(errorMessage(e, t)); }
    finally { setBusy(false); }
  };

  const restoreSupplier = async (id) => {
    setActionError(null);
    try {
      await fetchApi(`${API_URL}/suppliers/${id}/restore`, { method: 'POST' });
      loadSuppliers();
    } catch (e) { setActionError(e); }
  };

  const specialtyLabel = (s) => SPECIALTY_LABELS[locale]?.[s] || s;
  const supplierName = (s) => localizedName(s, locale);
  const cityDisplay = (city) => {
    if (!city) return '-';
    const match = EGYPT_CITIES.find(c => c.en === city);
    return match ? (pickByLocale(locale, match.en, match.ar)) : city;
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('suppliers.title')}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('suppliers.system.supplierDatabase')}</p>
        </div>
        {mayCreate && <button className="btn btn-primary" onClick={() => { setEditingSupplier(null); setShowModal(true); }}>
          <Plus size={16} />
          {t('suppliers.system.addSupplier')}
        </button>}
      </div>

      <div className="level-line" />

      <div className="filter-chips">
        <button
          className={`btn ${!selectedSpecialty ? 'btn-primary' : ''}`}
          style={{ padding: '6px 16px', fontSize: '13px' }}
          onClick={() => setSelectedSpecialty('')}
        >
          {t('common.all')}
        </button>
        {specialties.map(s => (
          <button
            key={s}
            className={`btn ${selectedSpecialty === s ? 'btn-primary' : ''}`}
            style={{ padding: '6px 16px', fontSize: '13px' }}
            onClick={() => setSelectedSpecialty(s)}
          >
            {specialtyLabel(s)}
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
            placeholder={t('suppliers.system.searchSuppliers')}
            aria-label={t('suppliers.system.searchSuppliers')}
          />
          {searchQuery && (
            <button type="button" className="search-clear" aria-label={t('navigation.mobile.clearSearch')} onClick={() => setSearchQuery('')}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '12px', fontSize: '13px' }}>
        <input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} />
        {t('suppliers.record.showDeleted')}
      </label>

      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadSuppliers()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : suppliers.length === 0 ? !loadError && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <Truck size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('suppliers.system.noSuppliersFoundAddYourFirstSupplier')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table table-cards" role="table">
            <thead>
              <tr role="row">
                <th role="columnheader">{t('common.code')}</th>
                <th role="columnheader">{t('common.name')}</th>
                <th role="columnheader">{t('suppliers.system.contactPerson')}</th>
                <th role="columnheader">{t('suppliers.system.phone')}</th>
                <th role="columnheader">{t('suppliers.system.city')}</th>
                <th role="columnheader">{t('common.category')}</th>
                <th role="columnheader">{t('common.status')}</th>
                <th role="columnheader">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map(s => (
                <tr role="row" key={s.id} data-item-id={s.id}>
                  <td role="cell" data-label={t('common.code')} style={{ fontFamily: 'monospace', color: 'var(--color-accent)' }}>{s.code}</td>
                  <td role="cell" className="cell-title">{supplierName(s)}</td>
                  <td role="cell" data-label={t('suppliers.system.contactPerson')}>{s.contact_person || '-'}</td>
                  <td role="cell" data-label={t('suppliers.system.phone')} style={{ fontFamily: 'monospace' }}>{s.phone || '-'}</td>
                  <td role="cell" data-label={t('suppliers.system.city')}>{cityDisplay(s.city)}</td>
                  <td role="cell" data-label={t('common.category')} style={{ color: 'var(--color-text-secondary)', fontSize: '13px' }}>
                    {specialtyLabel(s.specialty)}
                  </td>
                  <td role="cell" data-label={t('common.status')}>
                    <span className={`badge ${s.is_active ? 'badge-success' : 'badge-danger'}`}>
                      {s.deleted_at ? t('suppliers.record.deletedBadge') : s.is_active ? t('common.statuses.active') : t('common.statuses.inactive')}
                    </span>
                  </td>
                  <td role="cell" className="cell-actions">
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button className="btn" style={{ padding: '6px 10px' }} title={t(mayEdit ? 'common.edit' : 'common.view')} aria-label={t(mayEdit ? 'common.edit' : 'common.view')} onClick={() => { setEditingSupplier(s); setShowModal(true); }}>
                        {mayEdit ? <Edit size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      </button>
                      {!mayDelete ? null : s.deleted_at ? (
                        <button className="btn" style={{ padding: '6px 10px' }} title={t('suppliers.record.restore')} aria-label={t('suppliers.record.restore')} onClick={() => restoreSupplier(s.id)}>
                          <RotateCcw size={14} />
                        </button>
                      ) : (
                        <button className="btn btn-danger" style={{ padding: '6px 10px' }} title={t('common.delete')} aria-label={t('common.delete')} onClick={() => { setDialogError(''); setDeleteTarget(s); }}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LoadMore loadedCount={suppliers.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadSuppliers({ append: true })} />
      <ReasonDialog
        open={Boolean(deleteTarget)}
        title={t('suppliers.record.deleteTitle')}
        message={deleteTarget ? t('suppliers.record.deleteMessage', { name: supplierName(deleteTarget) }) : ''}
        confirmLabel={t('suppliers.record.deleteConfirm')}
        busy={busy}
        error={dialogError}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {showModal && <SupplierModal
        readOnly={Boolean(editingSupplier) && !mayEdit}
        supplier={editingSupplier}
        locale={locale}
        t={t}
        onClose={() => setShowModal(false)}
        onSave={loadSuppliers}
      />}
    </div>
  );
}

function SupplierModal({ readOnly, supplier, locale, t, onClose, onSave }) {
  const isEdit = !!supplier;
  const [form, setForm] = useState({
    name_en: supplier?.name_en || '',
    name_ar: supplier?.name_ar || '',
    contact_person: supplier?.contact_person || '',
    phone: supplier?.phone || '',
    email: supplier?.email || '',
    address: supplier?.address || '',
    city: supplier?.city || '',
    specialty: supplier?.specialty || 'general',
    tax_id: supplier?.tax_id || '',
    payment_terms: supplier?.payment_terms || '',
    is_active: supplier?.is_active !== false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = isEdit ? `${API_URL}/suppliers/${supplier.id}` : `${API_URL}/suppliers`;
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetchApi(url, { method, body: JSON.stringify(form) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit
              ? (t('suppliers.system.edit', { code: supplier.code }))
              : (t('suppliers.system.addNewSupplier'))}
          </h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="supplier-form" onSubmit={handleSubmit}><fieldset className="plain-fieldset" disabled={readOnly}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-name-en">{t('suppliers.system.englishName')}</label>
                  <input id="supplier-name-en" className="form-input" value={form.name_en} onChange={e => handleChange('name_en', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-name-ar">الاسم العربي *</label>
                  <input id="supplier-name-ar" className="form-input" value={form.name_ar} onChange={e => handleChange('name_ar', e.target.value)} required />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-contact-person">{t('suppliers.system.contactPerson')}</label>
                  <input id="supplier-contact-person" className="form-input" value={form.contact_person} onChange={e => handleChange('contact_person', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-phone">{t('suppliers.system.phone')}</label>
                  <input id="supplier-phone" className="form-input" type="tel" value={form.phone} onChange={e => handleChange('phone', e.target.value)} />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-email">{t('suppliers.system.email')}</label>
                  <input id="supplier-email" className="form-input" type="email" value={form.email} onChange={e => handleChange('email', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-specialty">{t('common.category')}</label>
                  <select id="supplier-specialty" className="form-select" value={form.specialty} onChange={e => handleChange('specialty', e.target.value)}>
                    {specialties.map(s => <option key={s} value={s}>{SPECIALTY_LABELS[locale]?.[s] || s}</option>)}
                  </select>
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-address">{t('suppliers.system.address')}</label>
                  <input id="supplier-address" className="form-input" value={form.address} onChange={e => handleChange('address', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-city">{t('suppliers.system.city')}</label>
                  <select id="supplier-city" className="form-select" value={form.city} onChange={e => handleChange('city', e.target.value)}>
                    <option value="">-- {t('suppliers.system.selectCity')} --</option>
                    {!EGYPT_CITIES.some(c => c.en === form.city) && form.city && (
                      <option value={form.city} disabled>{form.city}</option>
                    )}
                    {EGYPT_CITIES.map(c => (
                      <option key={c.en} value={c.en}>
                        {pickByLocale(locale, c.en, c.ar)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-tax-id">{t('suppliers.system.taxId')}</label>
                  <input id="supplier-tax-id" className="form-input" value={form.tax_id} onChange={e => handleChange('tax_id', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="supplier-payment-terms">{t('suppliers.system.paymentTerms')}</label>
                  <input id="supplier-payment-terms" className="form-input" value={form.payment_terms} onChange={e => handleChange('payment_terms', e.target.value)} />
                </div>
              </div>

              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.is_active} onChange={e => handleChange('is_active', e.target.checked)} />
                  <span className="form-label" style={{ margin: 0 }}>{t('suppliers.system.active')}</span>
                </label>
              </div>

              {error && <div className="alert alert-danger">{error}</div>}
            </div>
          </fieldset></form>

          {isEdit && <SuppliedMaterials supplierId={supplier.id} locale={locale} t={t} />}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t(readOnly ? 'common.close' : 'common.cancel')}</button>
          {!readOnly && <button type="submit" form="supplier-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>}
        </div>
      </div>
    </div>
  );
}

function SuppliedMaterials({ supplierId, locale, t }) {
  const user = authService.getCurrentUser();
  // Adding is a POST and removing a DELETE of the suppliers module; the material is chosen from the items.
  const mayAdd = mayLoad(user, 'suppliers', 'create') && mayLoad(user, 'items');
  const mayRemove = mayLoad(user, 'suppliers', 'delete');
  const [links, setLinks] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const { rows: items, error: itemsError, reload: reloadItems } = useSideList('/items?limit=1000&is_active=true', mayAdd);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ material_id: '', unit_price: '', lead_time_days: '', notes: '' });
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchApi(`${API_URL}/suppliers/${supplierId}/materials`);
      if (res.success) setLinks(res.data || []);
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); }
  }, [supplierId]);

  useEffect(() => { load(); }, [load]);

  const itemName = (i) => localizedName(i, locale);
  const linkedIds = new Set(links.map(l => l.material_id));
  const availableItems = items.filter(i => !linkedIds.has(i.id));

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.material_id) return;
    setAdding(true);
    setError('');
    try {
      const res = await fetchApi(`${API_URL}/suppliers/${supplierId}/materials`, {
        method: 'POST',
        body: JSON.stringify({
          material_id: Number(form.material_id),
          unit_price: form.unit_price ? Number(form.unit_price) : null,
          lead_time_days: form.lead_time_days ? Number(form.lead_time_days) : null,
          notes: form.notes || '',
        }),
      });
      if (res.success) {
        setForm({ material_id: '', unit_price: '', lead_time_days: '', notes: '' });
        load();
      } else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setAdding(false); }
  };

  const handleRemove = async (materialId) => {
    setError('');
    try {
      await fetchApi(`${API_URL}/suppliers/${supplierId}/materials/${materialId}`, { method: 'DELETE' });
      load();
    } catch (e) { setError(errorMessage(e, t)); }
  };

  return (
    <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '1px solid var(--color-surface-raised)' }}>
      <h4 style={{ marginBottom: '12px', fontSize: '14px', fontWeight: 600 }}>
        {t('suppliers.system.suppliedMaterials')}
      </h4>

      {loading ? (
        <span className="spinner" />
      ) : loadError ? <ErrorState message={errorMessage(loadError, t)} onRetry={load} /> : (
        <>
          {links.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)', fontSize: '13px', marginBottom: '12px' }}>
              {t('suppliers.system.noMaterialsLinkedYet')}
            </p>
          ) : (
            <div className="table-container" style={{ marginBottom: '12px' }}>
              <table className="table table-cards" role="table">
                <thead>
                  <tr role="row">
                    <th role="columnheader">{t('suppliers.system.material')}</th>
                    <th role="columnheader">{t('suppliers.system.unitPrice')}</th>
                    <th role="columnheader">{t('suppliers.system.leadTimeDays')}</th>
                    <th role="columnheader">{t('suppliers.system.notes')}</th>
                    <th role="columnheader"></th>
                  </tr>
                </thead>
                <tbody>
                  {links.map(l => (
                    <tr role="row" key={l.id}>
                      <td role="cell" className="cell-title">{localizedName(l, locale, 'material_name')} <span style={{ color: 'var(--color-text-secondary)', fontSize: '12px' }}>({l.material_code})</span></td>
                      <td role="cell" data-label={t('suppliers.system.unitPrice')} style={{ fontFamily: 'monospace' }}>{l.unit_price != null ? Number(l.unit_price).toFixed(2) : '-'}</td>
                      <td role="cell" data-label={t('suppliers.system.leadTimeDays')} style={{ fontFamily: 'monospace' }}>{l.lead_time_days != null ? l.lead_time_days : '-'}</td>
                      <td role="cell" data-label={t('suppliers.system.notes')} style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>{l.notes || '-'}</td>
                      <td role="cell" className="cell-actions">
                        {mayRemove && <button type="button" className="btn btn-danger" style={{ padding: '4px 8px' }} title={t('common.delete')} aria-label={t('common.delete')} onClick={() => handleRemove(l.material_id)}>
                          <Trash2 size={12} />
                        </button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {mayAdd && itemsError && <ErrorState message={errorMessage(itemsError, t)} onRetry={reloadItems} />}
          {mayAdd && !itemsError && <div className="responsive-grid responsive-grid--five-mixed" style={{ gap: '8px', alignItems: 'end' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="supplier-material-material-id">{t('suppliers.system.addMaterial')}</label>
              <select id="supplier-material-material-id" className="form-select" value={form.material_id} onChange={e => setForm(f => ({ ...f, material_id: e.target.value }))}>
                <option value="">-- {t('suppliers.system.selectMaterial')} --</option>
                {availableItems.map(i => (
                  <option key={i.id} value={i.id}>{itemName(i)} ({i.code})</option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="supplier-material-unit-price">{t('suppliers.system.price')}</label>
              <input id="supplier-material-unit-price" className="form-input" type="number" inputMode="decimal" step="0.01" min="0" value={form.unit_price} onChange={e => setForm(f => ({ ...f, unit_price: e.target.value }))} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="supplier-material-lead-time-days">{t('suppliers.system.leadTime')}</label>
              <input id="supplier-material-lead-time-days" className="form-input" type="number" inputMode="numeric" min="0" value={form.lead_time_days} onChange={e => setForm(f => ({ ...f, lead_time_days: e.target.value }))} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="supplier-material-notes">{t('suppliers.system.notes')}</label>
              <input id="supplier-material-notes" className="form-input" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
            <button type="button" className="btn btn-primary" title={t('suppliers.system.addMaterial')} aria-label={t('suppliers.system.addMaterial')} disabled={!form.material_id || adding} onClick={handleAdd}>
              <Plus size={14} />
            </button>
          </div>}
          {error && <div className="alert alert-danger" style={{ marginTop: '8px' }}>{error}</div>}
        </>
      )}
    </div>
  );
}

export default Suppliers;
