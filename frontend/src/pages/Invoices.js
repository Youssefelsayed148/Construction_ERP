import { apiBody } from '../services/apiClient';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLocale } from '../hooks/useLocale';
import { errorMessage } from '../utils/errorMessage';
import ReasonDialog from '../components/common/ReasonDialog';
import LoadMore from '../components/common/LoadMore';
import { ErrorState } from '../components/common/States';
import { Search, Plus, Edit, Trash2, FileText, Receipt, Eye, X, CreditCard } from 'lucide-react';
import { formatCurrency, formatDate, localizedName } from '../utils/formatters';
import { mayLoad } from '../utils/access';
import { useSideList } from './company/shared';
import { authService } from '../services/api';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiBody(url, { headers: headers(), ...options });

const STATUS_LABELS = {
  en: { all: 'All', draft: 'Draft', sent: 'Sent', partially_paid: 'Partially Paid', paid: 'Paid', overdue: 'Overdue', void: 'Void', issued: 'Sent', approved: 'Approved', credited: 'Credited' },
  ar: { all: 'الكل', draft: 'مسودة', sent: 'مرسلة', partially_paid: 'مدفوعة جزئياً', paid: 'مدفوعة بالكامل', overdue: 'متأخرة', void: 'ملغاة', issued: 'مرسلة', approved: 'معتمدة', credited: 'مسوّاة بإشعار دائن' }
};

const STATUS_BADGE = {
  draft: 'badge-info', sent: 'badge-warning', partially_paid: 'badge-warning', paid: 'badge-success', overdue: 'badge-danger', void: 'badge-danger', issued: 'badge-warning', approved: 'badge-info', credited: 'badge-info'
};

const PAYMENT_METHOD_LABELS = {
  en: { cash: 'Cash', bank_transfer: 'Bank Transfer', check: 'Check', other: 'Other' },
  ar: { cash: 'نقدي', bank_transfer: 'تحويل بنكي', check: 'شيك', other: 'أخرى' }
};

const PAYMENT_METHODS = ['cash', 'bank_transfer', 'check', 'other'];
const ALL_STATUSES = ['draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void'];

function Invoices() {
  const { t, locale } = useLocale();
  const user = authService.getCurrentUser();
  const mayCreate = mayLoad(user, 'invoices', 'create');
  // An invoice needs a client; without that list the form could never be saved. The projects come from the invoice
  // form's own list when the role cannot open projects, so the create grant covers them.
  const mayChoose = mayLoad(user, 'clients');
  const mayEdit = mayLoad(user, 'invoices', 'edit');
  const mayDelete = mayLoad(user, 'invoices', 'void');
  const [invoices, setInvoices] = useState([]);
  const invoicesLength = useRef(0);
  invoicesLength.current = invoices.length;
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  // The filter lives in the address: /invoices?status=overdue opens the overdue list.
  const [params, setParams] = useSearchParams();
  const statusFilter = ALL_STATUSES.includes(params.get('status')) ? params.get('status') : '';
  const setStatusFilter = (status) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (status) next.set('status', status); else next.delete('status');
    next.delete('item');
    return next;
  }, { replace: true });
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(null);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [summaryError, setSummaryError] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [dialogError, setDialogError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!mayLoad(authService.getCurrentUser(), 'finance')) return;
    setSummaryError(null);
    try {
      const res = await fetchApi(`${API_URL}/finance/summary`);
      if (res.success) setSummary(res.data || {});
    } catch (e) { setSummaryError(e); }
  }, []);

  const loadInvoices = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    try {
      const search = new URLSearchParams();
      if (statusFilter) search.append('status', statusFilter);
      if (searchQuery) search.append('search', searchQuery);
      search.append('limit', '200');
      search.append('offset', String(append ? invoicesLength.current : 0));
      const res = await fetchApi(`${API_URL}/invoices?${search}`);
      if (res.success) {
        setInvoices(current => append ? [...current, ...(res.data || [])] : (res.data || []));
        setTotalCount(res.totalCount ?? null);
      }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [statusFilter, searchQuery]);

  useEffect(() => { loadInvoices(); loadSummary(); }, [loadInvoices, loadSummary]);

  // Void with a reason, never delete: the invoice stays in the register with status void.
  const confirmVoid = async (reason) => {
    setBusy(true); setDialogError('');
    try {
      await fetchApi(`${API_URL}/invoices/${voidTarget.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) });
      setVoidTarget(null);
      loadInvoices();
      loadSummary();
    } catch (e) { setDialogError(errorMessage(e, t)); }
    finally { setBusy(false); }
  };

  const openDetail = useCallback(async (id) => {
    try {
      const res = await fetchApi(`${API_URL}/invoices/${id}`);
      if (res.success) setShowDetailModal(res.data || res);
    } catch (e) { setLoadError(e); }
  }, []);
  // A link to one invoice (/invoices?item=9) opens it.
  const linkedId = params.get('item');
  useEffect(() => { if (/^\d+$/.test(linkedId || '')) openDetail(linkedId); }, [linkedId, openDetail]);

  const statusLabel = (s) => STATUS_LABELS[locale]?.[s] || s;

  const totalCollected = summary?.total_revenue_collected || 0;
  const totalOutstanding = summary?.total_outstanding || 0;
  const overdueCount = summary?.overdue_count || 0;

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('finance.system.invoicesPayments')}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('finance.system.invoiceManagementCollections')}
          </p>
        </div>
        {mayCreate && mayChoose && <button className="btn btn-primary" onClick={() => { setEditingInvoice(null); setShowAddModal(true); }}>
          <Plus size={16} />
          {t('finance.system.addInvoice')}
        </button>}
      </div>
      {mayCreate && !mayChoose && <p className="form-hint">{t('finance.system.invoiceNeedsLists')}</p>}

      <div className="level-line" />

      {/* Not loaded, or not allowed: no cards rather than zeros. */}
      {summaryError && !loadError && <ErrorState message={errorMessage(summaryError, t)} onRetry={loadSummary} />}
      {summary && <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value" style={{ color: 'var(--color-success)' }}>
            {formatCurrency(totalCollected)}
          </div>
          <div className="stat-label">{t('finance.system.totalCollected')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-value" style={{ color: 'var(--color-warning)' }}>
            {formatCurrency(totalOutstanding)}
          </div>
          <div className="stat-label">{t('finance.system.totalOutstanding')}</div>
        </div>
        <div className="stat-card">
          <div className="stat-value" style={{ color: overdueCount > 0 ? 'var(--color-danger)' : 'var(--color-text-primary)' }}>
            {overdueCount}
          </div>
          <div className="stat-label">{t('finance.system.overdueCount')}</div>
        </div>
      </div>}

      <div className="filter-chips">
        <button
          className={`btn ${!statusFilter ? 'btn-primary' : ''}`}
          style={{ padding: '6px 16px', fontSize: '13px' }}
          onClick={() => setStatusFilter('')}
        >
          {statusLabel('all')}
        </button>
        {ALL_STATUSES.map(s => (
          <button
            key={s}
            className={`btn ${statusFilter === s ? 'btn-primary' : ''}`}
            style={{ padding: '6px 16px', fontSize: '13px' }}
            onClick={() => setStatusFilter(statusFilter === s ? '' : s)}
          >
            {statusLabel(s)}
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
            placeholder={t('finance.system.searchInvoices')}
            aria-label={t('finance.system.searchInvoices')}
          />
          {searchQuery && (
            <button type="button" className="search-clear" aria-label={t('navigation.mobile.clearSearch')} onClick={() => setSearchQuery('')}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadInvoices()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : invoices.length === 0 ? !loadError && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <FileText size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('finance.system.noInvoicesAddYourFirstInvoice')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table table-cards" role="table">
            <thead>
              <tr role="row">
                <th role="columnheader">{t('finance.system.invoice')}</th>
                <th role="columnheader">{t('finance.system.project')}</th>
                <th role="columnheader">{t('finance.workbench.client')}</th>
                <th role="columnheader">{t('finance.workbench.amount')}</th>
                <th role="columnheader">{t('finance.system.paid')}</th>
                <th role="columnheader">{t('finance.system.remaining')}</th>
                <th role="columnheader">{t('common.status')}</th>
                <th role="columnheader">{t('finance.system.date')}</th>
                <th role="columnheader">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map(inv => {
                const paid = parseFloat(inv.total_paid) || 0;
                const remaining = parseFloat(inv.amount) - paid;
                return (
                  <tr role="row" key={inv.id} data-item-id={inv.id}>
                    <td role="cell" className="cell-title" style={{ fontFamily: 'monospace', color: 'var(--color-accent)', fontWeight: 600 }}>
                      {inv.invoice_number}
                    </td>
                    <td role="cell" data-label={t('finance.system.project')} style={{ fontSize: '13px' }}>
                      {localizedName(inv, locale, ['project_name']) || inv.project_code}
                    </td>
                    <td role="cell" data-label={t('finance.workbench.client')} style={{ fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                      {localizedName(inv, locale, ['client_name']) || inv.client_code}
                    </td>
                    <td role="cell" data-label={t('finance.workbench.amount')} style={{ fontFamily: 'monospace', fontWeight: 500 }}>
                      {formatCurrency(inv.amount)}
                    </td>
                    <td role="cell" data-label={t('finance.system.paid')} style={{ fontFamily: 'monospace', color: 'var(--color-success)' }}>
                      {formatCurrency(paid)}
                    </td>
                    <td role="cell" data-label={t('finance.system.remaining')} style={{ fontFamily: 'monospace', color: remaining > 0 ? 'var(--color-warning)' : 'var(--color-success)' }}>
                      {formatCurrency(remaining)}
                    </td>
                    <td role="cell" data-label={t('common.status')}>
                      <span className={`badge ${STATUS_BADGE[inv.status] || 'badge-info'}`}>
                        {statusLabel(inv.status)}
                      </span>
                    </td>
                    <td role="cell" data-label={t('finance.system.date')} style={{ fontFamily: 'monospace', fontSize: '13px', color: 'var(--color-text-secondary)' }}>
                      {formatDate(inv.issue_date)}
                    </td>
                    <td role="cell" className="cell-actions">
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button className="btn" style={{ padding: '6px 10px' }} title={t('finance.system.viewDetails')} aria-label={t('finance.system.viewDetails')} onClick={() => openDetail(inv.id)}>
                          <Eye size={14} />
                        </button>
                        {mayEdit && <button className="btn" style={{ padding: '6px 10px' }} title={t('common.edit')} aria-label={t('common.edit')} onClick={() => { setEditingInvoice(inv); setShowAddModal(true); }}>
                          <Edit size={14} />
                        </button>}
                        {mayDelete && paid === 0 && inv.status !== 'void' && (
                          <button className="btn btn-danger" style={{ padding: '6px 10px' }} title={t('finance.void.action')} aria-label={t('finance.void.action')} onClick={() => { setDialogError(''); setVoidTarget(inv); }}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <LoadMore loadedCount={invoices.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadInvoices({ append: true })} />
      {showAddModal && (
        <InvoiceModal
          invoice={editingInvoice}
          locale={locale}
          t={t}
          onClose={() => { setShowAddModal(false); setEditingInvoice(null); }}
          onSave={() => { loadInvoices(); loadSummary(); setShowAddModal(false); setEditingInvoice(null); }}
        />
      )}

      <ReasonDialog
        open={Boolean(voidTarget)}
        title={t('finance.void.invoiceTitle')}
        message={voidTarget ? t('finance.void.invoiceMessage', { number: voidTarget.invoice_number }) : ''}
        confirmLabel={t('finance.void.confirm')}
        reasonRequired
        busy={busy}
        error={dialogError}
        onConfirm={confirmVoid}
        onCancel={() => setVoidTarget(null)}
      />

      {showDetailModal && (
        <InvoiceDetailModal
          invoice={showDetailModal}
          locale={locale}
          t={t}
          onClose={() => { setShowDetailModal(null); loadInvoices(); loadSummary(); }}
          onPaymentSaved={() => { loadInvoices(); loadSummary(); }}
        />
      )}
    </div>
  );
}

function InvoiceModal({ invoice, locale, t, onClose, onSave }) {
  const isEdit = !!invoice;
  // The ledger holds the amount of a posted invoice; the API refuses a change.
  const posted = Boolean(invoice?.is_posted);
  const user = authService.getCurrentUser();
  // The project of an existing invoice is fixed, so only a new one needs the projects.
  // Without projects:view (accounts receivable) the list has code and name only, so the client is chosen by hand.
  const projectList = mayLoad(user, 'projects') ? '/projects?limit=1000' : '/invoices/projects?limit=1000';
  const { rows: projects, error: projectsError, reload: reloadProjects } = useSideList(projectList, !isEdit);
  const { rows: clients, error: clientsError, reload: reloadClients } = useSideList('/clients?limit=1000', mayLoad(user, 'clients'));
  const [form, setForm] = useState({
    project_id: invoice?.project_id || '',
    client_id: invoice?.client_id || '',
    amount: invoice?.amount || '',
    issue_date: invoice?.issue_date ? invoice.issue_date.split('T')[0] : new Date().toISOString().split('T')[0],
    due_date: invoice?.due_date ? invoice.due_date.split('T')[0] : '',
    description: invoice?.description || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => {
    setForm(f => {
      const next = { ...f, [field]: value };
      if (field === 'project_id' && value) {
        const selectedProject = projects.find(p => p.id === Number(value));
        if (selectedProject && selectedProject.client_id) {
          next.client_id = selectedProject.client_id;
        }
      }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.project_id) { setError(t('finance.system.projectIsRequired')); return; }
    if (!form.client_id) { setError(t('finance.system.clientIsRequired')); return; }
    setSaving(true);
    setError('');
    try {
      const body = {
        // An invoice cannot be moved to another project; the update route refuses the field.
        ...(isEdit ? {} : { project_id: Number(form.project_id) }),
        client_id: Number(form.client_id),
        amount: Number(form.amount),
        issue_date: form.issue_date,
        due_date: form.due_date || null,
        description: form.description,
      };
      const url = isEdit ? `${API_URL}/invoices/${invoice.id}` : `${API_URL}/invoices`;
      const method = isEdit ? 'PUT' : 'POST';
      const res = await fetchApi(url, { method, body: JSON.stringify(body) });
      if (res.success) { onSave(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit
              ? (t('finance.system.editInvoice'))
              : (t('finance.system.addNewInvoice'))}
          </h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="invoice-form" onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="invoice-project-id">{t('finance.system.project')} *</label>
                <select id="invoice-project-id" className="form-select" value={form.project_id} onChange={e => handleChange('project_id', e.target.value)} required disabled={isEdit}>
                  <option value="">-- {t('finance.system.selectProject')} --</option>
                  {isEdit && <option value={invoice.project_id}>{localizedName(invoice, locale, ['project_name']) || invoice.project_code || `#${invoice.project_id}`}</option>}
                  {projects.map(p => (
                    <option key={p.id} value={p.id}>{localizedName(p, locale)} ({p.code})</option>
                  ))}
                </select>
                {projectsError && <ErrorState message={errorMessage(projectsError, t)} onRetry={reloadProjects} />}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="invoice-client-id">{t('finance.workbench.client')} *</label>
                <select id="invoice-client-id" className="form-select" value={form.client_id} onChange={e => handleChange('client_id', e.target.value)} required>
                  <option value="">-- {t('finance.system.selectClient')} --</option>
                  {isEdit && !clients.some(c => c.id === invoice.client_id) && <option value={invoice.client_id}>{localizedName(invoice, locale, ['client_name']) || invoice.client_code || `#${invoice.client_id}`}</option>}
                  {clients.map(c => (
                    <option key={c.id} value={c.id}>{localizedName(c, locale)} ({c.code})</option>
                  ))}
                </select>
                {clientsError && <ErrorState message={errorMessage(clientsError, t)} onRetry={reloadClients} />}
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="invoice-amount">{t('finance.system.amountEgp')} *</label>
                  <input id="invoice-amount" className="form-input" type="number" inputMode="decimal" step="0.01" min="0.01" value={form.amount} onChange={e => handleChange('amount', e.target.value)} required disabled={posted} aria-describedby={posted ? 'invoice-amount-hint' : undefined} />
                  {posted && <p id="invoice-amount-hint" className="form-hint">{t('finance.system.amountPosted')}</p>}
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="invoice-issue-date">{t('finance.system.issueDate')} *</label>
                  <input id="invoice-issue-date" className="form-input" type="date" value={form.issue_date} onChange={e => handleChange('issue_date', e.target.value)} required />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="invoice-due-date">{t('finance.system.dueDate')}</label>
                <input id="invoice-due-date" className="form-input" type="date" value={form.due_date} onChange={e => handleChange('due_date', e.target.value)} />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="invoice-description">{t('common.description')}</label>
                <textarea id="invoice-description" className="form-textarea" value={form.description} onChange={e => handleChange('description', e.target.value)} rows={3} />
              </div>

              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" form="invoice-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

function InvoiceDetailModal({ invoice, locale, t, onClose, onPaymentSaved }) {
  const [payments, setPayments] = useState(invoice.payments || []);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [recalcInvoice, setRecalcInvoice] = useState(invoice);
  const [voidPayment, setVoidPayment] = useState(null);
  const [voidError, setVoidError] = useState('');
  const [voidBusy, setVoidBusy] = useState(false);

  const user = authService.getCurrentUser();
  const mayRecord = mayLoad(user, 'payments', 'create');
  const mayVoid = mayLoad(user, 'payments', 'void');

  const methodLabel = (m) => PAYMENT_METHOD_LABELS[locale]?.[m] || m;

  const totalPaid = payments.filter((p) => !p.voided_at).reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);
  const remaining = (parseFloat(invoice.amount) || 0) - totalPaid;

  const [refreshError, setRefreshError] = useState(null);
  const refreshInvoice = async () => {
    setRefreshError(null);
    try {
      const res = await fetchApi(`${API_URL}/invoices/${invoice.id}`);
      if (res.success) {
        const data = res.data || res;
        setPayments(data.payments || []);
        setRecalcInvoice(data);
      }
    } catch (e) { setRefreshError(e); }
  };

  const confirmVoidPayment = async (reason) => {
    setVoidBusy(true); setVoidError('');
    try {
      await fetchApi(`${API_URL}/payments/${voidPayment.id}`, { method: 'DELETE', body: JSON.stringify({ reason }) });
      setVoidPayment(null);
      await refreshInvoice();
      onPaymentSaved();
    } catch (e) { setVoidError(errorMessage(e, t)); }
    finally { setVoidBusy(false); }
  };

  const statusLabel = (s) => STATUS_LABELS[locale]?.[s] || s;
  const currentStatus = recalcInvoice.status || invoice.status;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={e => e.stopPropagation()} style={{ maxWidth: '800px' }}>
        <div className="modal-header">
          <h3 className="modal-title">
            {t('finance.system.invoiceDetail')} — {invoice.invoice_number}
          </h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <div className="stats-grid" style={{ marginBottom: '20px' }}>
            <div className="stat-card">
              <div className="stat-label">{t('finance.system.invoiceAmount')}</div>
              <div className="stat-value" style={{ fontSize: '18px' }}>{formatCurrency(invoice.amount)}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">{t('finance.system.paid')}</div>
              <div className="stat-value" style={{ fontSize: '18px', color: 'var(--color-success)' }}>
                {formatCurrency(totalPaid)}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">{t('finance.system.remaining')}</div>
              <div className="stat-value" style={{ fontSize: '18px', color: remaining > 0 ? 'var(--color-warning)' : 'var(--color-success)' }}>
                {formatCurrency(remaining)}
              </div>
            </div>
          </div>

          <div className="responsive-grid responsive-grid--two" style={{ gap: '12px', marginBottom: '20px', fontSize: '13px' }}>
            <div>
              <span style={{ color: 'var(--color-text-secondary)' }}>{t('finance.system.project2')}</span>{' '}
              <strong>{localizedName(invoice, locale, ['project_name']) || invoice.project_code}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-secondary)' }}>{t('finance.system.client')}</span>{' '}
              <strong>{localizedName(invoice, locale, ['client_name']) || invoice.client_code}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-secondary)' }}>{t('finance.system.issueDate2')}</span>{' '}
              <strong>{formatDate(invoice.issue_date)}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-secondary)' }}>{t('finance.system.dueDate2')}</span>{' '}
              <strong>{invoice.due_date ? formatDate(invoice.due_date) : '-'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-secondary)' }}>{t('common.status')}:</span>{' '}
              <span className={`badge ${STATUS_BADGE[currentStatus] || 'badge-info'}`}>{statusLabel(currentStatus)}</span>
            </div>
            {invoice.description && (
              <div style={{ gridColumn: '1 / -1' }}>
                <span style={{ color: 'var(--color-text-secondary)' }}>{t('common.description')}:</span>{' '}
                <span>{invoice.description}</span>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
              {t('finance.system.paymentRecords')}
            </h4>
            {mayRecord && currentStatus !== 'paid' && (
              <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: '13px' }} onClick={() => setShowPaymentForm(true)}>
                <CreditCard size={14} />
                {t('finance.system.recordPayment')}
              </button>
            )}
          </div>

          {refreshError && <ErrorState message={errorMessage(refreshError, t)} onRetry={refreshInvoice} />}
          {payments.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px', color: 'var(--color-text-secondary)', fontSize: '13px' }}>
              <Receipt size={32} style={{ marginBottom: '8px', opacity: 0.5 }} />
              <p>{t('finance.system.noPaymentsRecordedYet')}</p>
            </div>
          ) : (
            <div className="table-container">
              <table className="table table-cards" role="table">
                <thead>
                  <tr role="row">
                    <th role="columnheader">{t('finance.workbench.amount')}</th>
                    <th role="columnheader">{t('finance.system.date')}</th>
                    <th role="columnheader">{t('finance.system.method')}</th>
                    <th role="columnheader">{t('finance.system.reference')}</th>
                    <th role="columnheader">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map(pm => (
                    <tr role="row" key={pm.id} style={pm.voided_at ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>
                      <td role="cell" className="cell-title" style={{ fontFamily: 'monospace', color: 'var(--color-success)', fontWeight: 500 }}>
                        {formatCurrency(pm.amount)}
                      </td>
                      <td role="cell" data-label={t('finance.system.date')} style={{ fontFamily: 'monospace', fontSize: '13px' }}>
                        {formatDate(pm.payment_date)}
                      </td>
                      <td role="cell" data-label={t('finance.system.method')}>
                        {methodLabel(pm.payment_method)}
                      </td>
                      <td role="cell" data-label={t('finance.system.reference')} style={{ fontSize: '13px', color: 'var(--color-text-secondary)', fontFamily: 'monospace' }}>
                        {pm.reference_number || '-'}
                      </td>
                      <td role="cell" className="cell-actions">
                        {pm.voided_at ? (
                          <span className="badge badge-danger" title={pm.void_reason || ''}>{t('finance.void.voidedBadge')}</span>
                        ) : mayVoid && (
                          <button className="btn btn-danger" style={{ padding: '4px 8px' }} title={t('finance.void.action')} aria-label={t('finance.void.action')} onClick={() => { setVoidError(''); setVoidPayment(pm); }}>
                            <Trash2 size={12} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <ReasonDialog
            open={Boolean(voidPayment)}
            title={t('finance.void.paymentTitle')}
            message={t('finance.void.paymentMessage')}
            confirmLabel={t('finance.void.confirm')}
            reasonRequired
            busy={voidBusy}
            error={voidError}
            onConfirm={confirmVoidPayment}
            onCancel={() => setVoidPayment(null)}
          />

          {showPaymentForm && (
            <PaymentForm
              invoice={invoice}
              locale={locale}
              t={t}
              onClose={() => setShowPaymentForm(false)}
              onSaved={async () => {
                setShowPaymentForm(false);
                await refreshInvoice();
                onPaymentSaved();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function PaymentForm({ invoice, locale, t, onClose, onSaved }) {
  const [form, setForm] = useState({
    amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'bank_transfer',
    reference_number: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const methodLabel = (m) => PAYMENT_METHOD_LABELS[locale]?.[m] || m;

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.amount || Number(form.amount) <= 0) {
      setError(t('finance.system.amountIsRequired'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      const body = {
        invoice_id: Number(invoice.id),
        project_id: Number(invoice.project_id),
        client_id: Number(invoice.client_id),
        amount: Number(form.amount),
        payment_date: form.payment_date,
        payment_method: form.payment_method,
        reference_number: form.reference_number,
        notes: form.notes,
      };
      const res = await fetchApi(`${API_URL}/payments`, { method: 'POST', body: JSON.stringify(body) });
      if (res.success) { onSaved(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  // It opens under the payments list, below the fold on a phone.
  const formRef = useRef(null);
  useEffect(() => { formRef.current?.scrollIntoView?.({ block: 'start' }); }, []);

  return (
    <div ref={formRef} style={{ marginTop: '20px', padding: '16px', background: 'var(--color-surface)', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-surface-raised)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>
          {t('finance.system.recordNewPayment')}
        </h4>
        <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: '12px' }} aria-label={t('common.close')} onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      <form onSubmit={handleSubmit}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="responsive-grid responsive-grid--two" style={{ gap: '12px' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="invoice-payment-amount">{t('finance.workbench.amount')} *</label>
              <input id="invoice-payment-amount" className="form-input" type="number" inputMode="decimal" step="0.01" min="0.01" value={form.amount} onChange={e => handleChange('amount', e.target.value)} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="invoice-payment-payment-date">{t('finance.system.paymentDate')} *</label>
              <input id="invoice-payment-payment-date" className="form-input" type="date" value={form.payment_date} onChange={e => handleChange('payment_date', e.target.value)} required />
            </div>
          </div>
          <div className="responsive-grid responsive-grid--two" style={{ gap: '12px' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="invoice-payment-payment-method">{t('finance.system.paymentMethod')}</label>
              <select id="invoice-payment-payment-method" className="form-select" value={form.payment_method} onChange={e => handleChange('payment_method', e.target.value)}>
                {PAYMENT_METHODS.map(m => (
                  <option key={m} value={m}>{methodLabel(m)}</option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" htmlFor="invoice-payment-reference-number">{t('finance.system.referenceNumber')}</label>
              <input id="invoice-payment-reference-number" className="form-input" value={form.reference_number} onChange={e => handleChange('reference_number', e.target.value)} />
            </div>
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="invoice-payment-notes">{t('common.notes')}</label>
            <input id="invoice-payment-notes" className="form-input" value={form.notes} onChange={e => handleChange('notes', e.target.value)} />
          </div>
          {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <span className="spinner" /> : (t('finance.system.recordPayment2'))}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export default Invoices;
