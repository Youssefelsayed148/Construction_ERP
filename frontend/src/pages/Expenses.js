import { formatDate as sharedDate, localizedName } from '../utils/formatters';
import { apiBody } from '../services/apiClient';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocale } from '../hooks/useLocale';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { errorMessage } from '../utils/errorMessage';
import { useToast } from '../components/common/Toast';
import { can } from '../utils/access';
import { authService } from '../services/api';
import LoadMore from '../components/common/LoadMore';
import { Plus, Send, Edit, Trash2, DollarSign, Filter, X } from 'lucide-react';
import { formatCurrency } from '../utils/formatters';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiBody(url, { headers: headers(), ...options });

const CATEGORY_LABELS = {
  en: {
    materials: 'Materials', labor: 'Labor', equipment: 'Equipment', fuel: 'Fuel',
    maintenance: 'Maintenance', transport: 'Transport', utilities: 'Utilities',
    rent: 'Rent', office: 'Office', legal: 'Legal', insurance: 'Insurance', other: 'Other'
  },
  ar: {
    materials: 'مواد', labor: 'عمالة', equipment: 'معدات', fuel: 'وقود',
    maintenance: 'صيانة', transport: 'نقل', utilities: 'مرافق',
    rent: 'إيجار', office: 'مكتب', legal: 'قانوني', insurance: 'تأمين', other: 'أخرى'
  }
};

const categories = ['materials', 'labor', 'equipment', 'fuel', 'maintenance', 'transport', 'utilities', 'rent', 'office', 'legal', 'insurance', 'other'];

function Expenses() {
  const { t, locale } = useLocale();
  const { showToast } = useToast();
  const maySubmit = can(authService.getCurrentUser(), 'approvals', 'create');
  const [sending, setSending] = useState(null);
  const sendForApproval = async (id) => {
    setSending(id);
    try {
      await fetchApi(`${API_URL}/approvals/request`, { method: 'POST', body: JSON.stringify({ module_name: 'expenses', request_type: 'expense', request_id: id }) });
      showToast(t('common.actionsMenu.sentForApproval'));
    } catch (error) { showToast(errorMessage(error, t), 'error'); }
    finally { setSending(null); }
  };
  const [expenses, setExpenses] = useState([]);
  const expensesLength = useRef(0);
  expensesLength.current = expenses.length;
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [projects, setProjects] = useState([]);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetchApi(`${API_URL}/projects?limit=200`);
      if (res.success) setProjects(res.data || []);
    } catch (e) { console.error(e); }
  }, []);

  const loadExpenses = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedCategory) params.append('category', selectedCategory);
      if (searchQuery) params.append('search', searchQuery);
      params.append('limit', '200');
      params.append('offset', String(append ? expensesLength.current : 0));
      const res = await fetchApi(`${API_URL}/expenses?${params}`);
      if (res.success) {
        setExpenses(current => append ? [...current, ...(res.data || [])] : (res.data || []));
        setTotalCount(res.totalCount ?? null);
      }
    } catch (e) { console.error(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [selectedCategory, searchQuery]);

  useEffect(() => { loadExpenses(); }, [loadExpenses]);

  const handleDelete = (id) => setDeleteTarget(expenses.find((item) => item.id === id));

  const confirmDelete = async () => {
    const id = deleteTarget?.id;
    setDeleteTarget(null);
    if (!id) return;
    try {
      await fetchApi(`${API_URL}/expenses/${id}`, { method: 'DELETE' });
      loadExpenses();
    } catch (e) { alert(e.message); }
  };

  const categoryLabel = (cat) => CATEGORY_LABELS[locale]?.[cat] || cat;

  const formatDate = sharedDate;

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const thisMonthExpenses = expenses.filter(e => {
    const d = new Date(e.date || e.created_at);
    return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
  });
  const thisMonthTotal = thisMonthExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('expenses.title')}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>{t('expenses.system.expenseLedger')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditingExpense(null); loadProjects(); setShowModal(true); }}>
          <Plus size={16} />
          {t('expenses.system.addExpense')}
        </button>
      </div>

      <div className="level-line" />

      {/* Stats row */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{expenses.length}</div>
          <div className="stat-label">{t('expenses.system.totalExpenses')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{thisMonthExpenses.length}</div>
          <div className="stat-label">{t('expenses.system.thisMonthCount')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-value" style={{ color: 'var(--color-danger)' }}>
            {formatCurrency(thisMonthTotal)}
          </div>
          <div className="stat-label">{t('expenses.system.thisMonthTotal')}</div>
        </div>
      </div>

      {/* Category filter */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', flexWrap: 'wrap' }}>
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

      {/* Search */}
      <div style={{ marginBottom: '20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--color-surface)', padding: '10px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-surface-raised)', maxWidth: '400px' }}>
          <Filter size={16} style={{ color: 'var(--color-text-secondary)' }} />
          <input
            className="form-input"
            style={{ background: 'transparent', border: 'none', padding: '0', flex: 1 }}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('expenses.system.searchExpenses')}
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : expenses.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <DollarSign size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('expenses.system.noExpensesFoundAddYourFirstExpense')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>{t('common.category')}</th>
                <th>{t('common.description')}</th>
                <th>{t('expenses.system.amount')}</th>
                <th>{t('expenses.system.date')}</th>
                <th>{t('common.status')}</th>
                <th>{t('expenses.system.project')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map(e => (
                <tr key={e.id}>
                  <td style={{ color: 'var(--color-text-secondary)', fontSize: '13px' }}>
                    {categoryLabel(e.category)}
                  </td>
                  <td>{e.description}</td>
                  <td style={{ fontFamily: 'monospace', color: 'var(--color-danger)' }}>
                    {formatCurrency(e.amount)}
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                    {formatDate(e.date || e.created_at)}
                  </td>
                  <td>
                    <span className={`badge ${e.status === 'approved' ? 'badge-success' : e.status === 'rejected' ? 'badge-danger' : 'badge-warning'}`}>
                      {e.status === 'approved'
                        ? (t('expenses.system.approved'))
                        : e.status === 'rejected'
                          ? (t('expenses.system.rejected'))
                          : (t('expenses.system.pending'))}
                    </span>
                  </td>
                  <td style={{ fontFamily: 'monospace', fontSize: '13px', color: 'var(--color-accent)' }}>
                    {e.project_id ? `${localizedName(e, locale, 'project_name')} (${e.project_code})` : '-'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {maySubmit && (e.status || 'pending') === 'pending' && (
                        <button className="btn" style={{ padding: '6px 10px' }} disabled={sending === e.id} onClick={() => sendForApproval(e.id)} aria-label={t('common.actionsMenu.sendForApproval')} title={t('common.actionsMenu.sendForApproval')}>
                          <Send size={14} />
                        </button>
                      )}
                      <button className="btn" style={{ padding: '6px 10px' }} onClick={() => { setEditingExpense(e); loadProjects(); setShowModal(true); }}>
                        <Edit size={14} />
                      </button>
                      <button className="btn btn-danger" style={{ padding: '6px 10px' }} onClick={() => handleDelete(e.id)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LoadMore loadedCount={expenses.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadExpenses({ append: true })} />
      {showModal && <ExpenseModal
        expense={editingExpense}
        locale={locale}
        t={t}
        projects={projects}
        onClose={() => setShowModal(false)}
        onSave={loadExpenses}
      />}
      <ConfirmDialog open={Boolean(deleteTarget)} title={t('common.dialogs.confirmTitle')} message={t('common.dialogs.confirmDelete')} confirmLabel={t('common.delete')} destructive requireText={deleteTarget?.description || ''} onConfirm={confirmDelete} onCancel={() => setDeleteTarget(null)} />
    </div>
  );
}

function ExpenseModal({ expense, locale, t, projects, onClose, onSave }) {
  const isEdit = !!expense;
  const [form, setForm] = useState({
    category: expense?.category || 'materials',
    description: expense?.description || '',
    amount: expense?.amount || '',
    date: expense?.date ? expense.date.split('T')[0] : new Date().toISOString().split('T')[0],
    project_id: expense?.project_id || '',
    paid_by: expense?.paid_by || '',
    notes: expense?.notes || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = isEdit ? `${API_URL}/expenses/${expense.id}` : `${API_URL}/expenses`;
      const method = isEdit ? 'PUT' : 'POST';
      const body = { ...form, project_id: form.project_id ? Number(form.project_id) : null };
      const res = await fetchApi(url, { method, body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || 'Save failed'); }
    } catch (e) { setError(errorMessage(e, t)); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit
              ? (t('expenses.system.editExpense'))
              : (t('expenses.system.addNewExpense'))}
          </h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('common.category')} *</label>
                <select className="form-select" value={form.category} onChange={e => handleChange('category', e.target.value)}>
                  {categories.map(c => <option key={c} value={c}>{CATEGORY_LABELS[locale]?.[c] || c}</option>)}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">{t('common.description')} *</label>
                <input className="form-input" value={form.description} onChange={e => handleChange('description', e.target.value)} required />
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('expenses.system.amountEgp')} *</label>
                  <input className="form-input" type="number" step="0.01" min="0" value={form.amount} onChange={e => handleChange('amount', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('expenses.system.date')} *</label>
                  <input className="form-input" type="date" value={form.date} onChange={e => handleChange('date', e.target.value)} required />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('expenses.system.projectOptional')}</label>
                  <select className="form-select" value={form.project_id} onChange={e => handleChange('project_id', e.target.value)}>
                    <option value="">-- {t('expenses.system.noProject')} --</option>
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>{localizedName(p, locale)} ({p.code})</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('expenses.system.paidBy')}</label>
                  <input className="form-input" value={form.paid_by} onChange={e => handleChange('paid_by', e.target.value)} />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">{t('expenses.system.notes')}</label>
                <textarea className="form-textarea" value={form.notes} onChange={e => handleChange('notes', e.target.value)} />
              </div>

              {error && <div className="alert alert-danger">{error}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default Expenses;
