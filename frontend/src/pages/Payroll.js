import { apiBody } from '../services/apiClient';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLocale } from '../hooks/useLocale';
import { errorMessage } from '../utils/errorMessage';
import { Search, Plus, DollarSign, CheckCircle, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { formatCurrency, localizedName } from '../utils/formatters';
import { useToast } from '../components/common/Toast';
import { can } from '../utils/access';
import { mayAct, useDebounced } from './company/shared';
import { isTopRole } from '../utils/roles';
import { authService } from '../services/api';
import LoadMore from '../components/common/LoadMore';
import { EmptyState, ErrorState } from '../components/common/States';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiBody(url, { headers: headers(), ...options });

function Payroll() {
  const { t, locale, dir } = useLocale();
  const ForwardIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;
  const { showToast } = useToast();
  const user = authService.getCurrentUser();
  // The grant and the roles of each route (routes/payroll.js).
  const mayPrepare = can(user, 'payroll', 'create') && mayAct(user, 'payroll', 'create', ['owner', 'admin', 'finance_manager', 'hr_manager']);
  const mayEdit = can(user, 'payroll', 'edit');
  const maySubmit = can(user, 'approvals', 'create');
  const mayPay = can(user, 'payroll', 'edit') && (isTopRole(user?.role) || ['finance_manager', 'accountant'].includes(user?.role));
  const [working, setWorking] = useState(null);
  const act = async (event, period, request, message) => {
    event.stopPropagation();
    setWorking(period.id);
    try { await request(); showToast(message); await loadPeriods(); }
    catch (error) { showToast(errorMessage(error, t), 'error'); }
    finally { setWorking(null); }
  };
  const update = (period, body) => () => fetchApi(`${API_URL}/payroll/${period.id}`, { method: 'PUT', body: JSON.stringify(body) });
  const submit = (period) => () => fetchApi(`${API_URL}/approvals/request`, { method: 'POST', body: JSON.stringify({ module_name: 'payroll', request_type: 'payroll', request_id: period.id }) });
  const [periods, setPeriods] = useState([]);
  const rowsLength = useRef(0); rowsLength.current = periods.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const search = useDebounced(searchQuery.trim());
  const latest = useRef(0);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [expandedRows, setExpandedRows] = useState({});
  const [expandedData, setExpandedData] = useState({});
  const [expandedLoading, setExpandedLoading] = useState({});
  const [expandedError, setExpandedError] = useState({});

  const loadPeriods = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    // An answer to an earlier search must not replace the list of the current one.
    latest.current += 1;
    const request = latest.current;
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      params.append('limit', '200');
      params.append('offset', String(append ? rowsLength.current : 0));
      const res = await fetchApi(`${API_URL}/payroll?${params}`);
      if (res.success && request === latest.current) { setPeriods(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { if (request === latest.current) setLoadError(e); }
    finally { if (request === latest.current) { setLoading(false); setLoadingMore(false); } }
  }, [search]);

  useEffect(() => { loadPeriods(); }, [loadPeriods]);

  const loadDetails = async (periodId) => {
    setExpandedLoading(prev => ({ ...prev, [periodId]: true }));
    setExpandedError(prev => ({ ...prev, [periodId]: null }));
    try {
      const res = await fetchApi(`${API_URL}/payroll/${periodId}`);
      if (res.success) setExpandedData(prev => ({ ...prev, [periodId]: res.data?.details || [] }));
    } catch (e) { setExpandedError(prev => ({ ...prev, [periodId]: e })); }
    finally { setExpandedLoading(prev => ({ ...prev, [periodId]: false })); }
  };

  const toggleExpand = async (periodId) => {
    const currentlyExpanded = !!expandedRows[periodId];
    if (currentlyExpanded) {
      setExpandedRows(prev => ({ ...prev, [periodId]: false }));
      return;
    }
    setExpandedRows(prev => ({ ...prev, [periodId]: true }));
    if (!expandedData[periodId]) await loadDetails(periodId);
  };

  // A link to one period (/hr/payroll?item=4) opens its employees once the list shows it.
  const linkedId = useSearchParams()[0].get('item');
  const openedLink = useRef(null);
  useEffect(() => {
    const period = linkedId !== openedLink.current && periods.find((row) => String(row.id) === linkedId);
    if (!period) return;
    openedLink.current = linkedId;
    if (!expandedRows[period.id]) toggleExpand(period.id);
  });

  const MONTH_LABELS = {
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
  };

  const monthLabel = (num) => {
    const n = Number(num);
    return MONTH_LABELS[locale]?.[n - 1] || num;
  };
  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('payroll.title') || (t('payroll.title'))}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('payroll.system.monthlyPayrollManagement')}
          </p>
        </div>
        {mayPrepare && <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
          <Plus size={16} />
          {t('payroll.system.createPayroll')}
        </button>}
      </div>

      <div className="level-line" />

      <div style={{ marginBottom: '20px' }}>
        <div className="search-box">
          <Search size={16} style={{ color: 'var(--color-text-secondary)' }} />
          <input
            className="form-input"
            enterKeyHint="search"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('payroll.system.searchPayrollPeriod')}
            aria-label={t('payroll.system.searchPayrollPeriod')}
          />
          {searchQuery && (
            <button type="button" className="search-clear" aria-label={t('navigation.mobile.clearSearch')} onClick={() => setSearchQuery('')}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadPeriods()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : periods.length === 0 ? !loadError && (search ? <EmptyState filtered /> :
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <DollarSign size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('payroll.system.noPayrollPeriodsFoundCreateYourFirstPayroll')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table table-cards" role="table">
            <thead>
              <tr role="row">
                <th role="columnheader" style={{ width: '40px' }} />
                <th role="columnheader">{t('payroll.system.period')}</th>
                <th role="columnheader">{t('payroll.system.employees')}</th>
                <th role="columnheader">{t('payroll.system.totalNet')}</th>
                <th role="columnheader">{t('common.status')}</th>
                <th role="columnheader">{t('payroll.system.posted')}</th>
                <th role="columnheader">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {periods.map(period => (
                <React.Fragment key={period.id}>
                  <tr role="row" data-item-id={period.id} onClick={() => toggleExpand(period.id)} style={{ cursor: 'pointer' }}>
                    <td role="cell" className="cell-corner">
                      <button type="button" className="row-toggle" aria-expanded={Boolean(expandedRows[period.id])} aria-label={t('payroll.system.showEmployees')}
                        onClick={(event) => { event.stopPropagation(); toggleExpand(period.id); }}>
                        {expandedRows[period.id] ? <ChevronDown size={16} aria-hidden="true" /> : <ForwardIcon size={16} aria-hidden="true" />}
                      </button>
                    </td>
                    <td role="cell" className="cell-title">
                      <div>
                        <span style={{ fontWeight: 500 }}>{period.period_name || `${monthLabel(period.month)} ${period.year}`}</span>
                        <span style={{ color: 'var(--color-text-secondary)', fontSize: '12px', display: 'block' }}>
                          {monthLabel(period.month)} {period.year}
                        </span>
                      </div>
                    </td>
                    <td role="cell" data-label={t('payroll.system.employees')}>{period.total_employees || 0}</td>
                    <td role="cell" data-label={t('payroll.system.totalNet')} style={{ fontFamily: 'monospace', color: 'var(--color-accent)', fontWeight: 600 }}>
                      {period.total_net_salary != null ? formatCurrency(period.total_net_salary) : '—'}
                    </td>
                    <td role="cell" data-label={t('common.status')}>
                      <span className={`badge ${period.status === 'approved' ? 'badge-success' : period.status === 'draft' ? 'badge-warning' : period.status === 'paid' ? 'badge-info' : 'badge-danger'}`}>
                        {period.status === 'draft' ? (t('payroll.system.draft'))
                          : period.status === 'approved' ? (t('payroll.system.approved'))
                          : period.status === 'paid' ? (t('payroll.system.paid'))
                          : period.status === 'rejected' ? t('payroll.system.rejected')
                          : period.status || '—'}
                      </span>
                    </td>
                    <td role="cell" data-label={t('payroll.system.posted')}>
                      <span className={`badge ${period.posted_to_finance ? 'badge-success' : 'badge-info'}`}>
                        {period.posted_to_finance
                          ? <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><CheckCircle size={12} />{t('payroll.system.yes')}</span>
                          : (t('payroll.system.no'))}
                      </span>
                    </td>
                    <td role="cell" className="cell-actions">
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {period.status === 'draft' && maySubmit && <button className="btn btn-sm" disabled={working === period.id} onClick={(event) => act(event, period, submit(period), t('common.actionsMenu.sentForApproval'))}>{t('common.actionsMenu.sendForApproval')}</button>}
                        {period.status === 'rejected' && mayEdit && <button className="btn btn-sm" disabled={working === period.id} onClick={(event) => act(event, period, update(period, { status: 'draft' }), t('payroll.system.updated'))}>{t('payroll.system.backToDraft')}</button>}
                        {period.status === 'approved' && mayPay && <button className="btn btn-sm" disabled={working === period.id} onClick={(event) => act(event, period, update(period, { status: 'paid' }), t('payroll.system.updated'))}>{t('payroll.system.markPaid')}</button>}
                        {period.status === 'paid' && !period.posted_to_finance && mayPay && <button className="btn btn-sm" disabled={working === period.id} onClick={(event) => act(event, period, update(period, { posted_to_finance: true }), t('payroll.system.updated'))}>{t('payroll.system.postToFinance')}</button>}
                      </div>
                    </td>
                  </tr>
                  {expandedRows[period.id] && (
                    <tr role="row" className="row-details">
                      <td />
                      <td role="cell" className="cell-wide" colSpan="6" style={{ padding: '0 16px 12px 16px' }}>
                        {expandedLoading[period.id] ? (
                          <div style={{ display: 'flex', justifyContent: 'center', padding: '16px' }}>
                            <span className="spinner" />
                          </div>
                        ) : expandedError[period.id] ? <ErrorState message={errorMessage(expandedError[period.id], t)} onRetry={() => loadDetails(period.id)} /> : (
                          <div className="table-container" style={{ background: 'var(--color-base)', borderRadius: 'var(--radius-md)' }}>
                            <table className="table table-cards" role="table" style={{ fontSize: '13px' }}>
                              <thead>
                                <tr role="row">
                                  <th role="columnheader">{t('payroll.system.employee')}</th>
                                  <th role="columnheader">{t('payroll.system.basicSalary')}</th>
                                  <th role="columnheader">{t('payroll.system.netSalary')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(expandedData[period.id] || []).length === 0 ? (
                                  <tr role="row">
                                    <td role="cell" className="cell-wide" colSpan="3" style={{ textAlign: 'center', color: 'var(--color-text-secondary)', padding: '20px' }}>
                                      {t('payroll.system.noDetailsAvailable')}
                                    </td>
                                  </tr>
                                ) : (expandedData[period.id] || []).map((item, idx) => (
                                  <tr role="row" key={`${period.id}-detail-${idx}`}>
                                    <td role="cell" className="cell-title">{localizedName(item, locale, ['name', 'employee_name'])}</td>
                                    <td role="cell" data-label={t('payroll.system.basicSalary')} style={{ fontFamily: 'monospace' }}>{item.basic_salary ? formatCurrency(item.basic_salary) : '—'}</td>
                                    <td role="cell" data-label={t('payroll.system.netSalary')} style={{ fontFamily: 'monospace', color: 'var(--color-accent)', fontWeight: 500 }}>{item.net_salary ? formatCurrency(item.net_salary) : '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LoadMore loadedCount={periods.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadPeriods({ append: true })} />
      {showCreateModal && <CreatePayrollModal
        locale={locale}
        t={t}
        onClose={() => setShowCreateModal(false)}
        onSave={loadPeriods}
      />}
    </div>
  );
}

function CreatePayrollModal({ locale, t, onClose, onSave }) {
  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const [form, setForm] = useState({ month: currentMonth, year: currentYear });
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const MONTH_LABELS = {
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
  };

  const years = [];
  for (let y = currentYear; y >= currentYear - 3; y--) years.push(y);

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: Number(value) }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    setSuccess(false);
    try {
      const res = await fetchApi(`${API_URL}/payroll`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
      if (res.success) {
        setSuccess(true);
        setTimeout(() => { onSave(); onClose(); }, 1200);
      } else {
        setError(res.error || t('common.states.error'));
      }
    } catch (e) { setError(e); }
    finally { setCreating(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('payroll.system.createPayrollPeriod')}</h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="payroll-form" onSubmit={handleSubmit}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <p style={{ color: 'var(--color-text-secondary)', fontSize: '13px', marginBottom: '8px' }}>
                {t('payroll.system.thisWillAutoGeneratePayrollForAllActiveEmployeesFor')}
              </p>

              <div className="form-group">
                <label className="form-label" htmlFor="payroll-month">{t('payroll.system.month')}</label>
                <select id="payroll-month" className="form-select" value={form.month} onChange={e => handleChange('month', e.target.value)} required>
                  {MONTH_LABELS[locale || 'en'].map((label, idx) => (
                    <option key={idx + 1} value={idx + 1}>{label}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="payroll-year">{t('payroll.system.year')}</label>
                <select id="payroll-year" className="form-select" value={form.year} onChange={e => handleChange('year', e.target.value)} required>
                  {years.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>

              {success && (
                <div className="alert alert-success">
                  <CheckCircle size={16} />
                  {t('payroll.system.payrollGeneratedSuccessfully')}
                </div>
              )}
              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose} disabled={creating}>{t('common.cancel')}</button>
          <button type="submit" form="payroll-form" className="btn btn-primary" disabled={creating}>
            {creating ? <span className="spinner" /> : (t('payroll.system.generate'))}
          </button>
        </div>
      </div>
    </div>
  );
}

export default Payroll;
