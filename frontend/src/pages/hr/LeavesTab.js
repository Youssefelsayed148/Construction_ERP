import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import FormActions from '../../components/common/FormActions';
import FormField from '../../components/common/FormField';
import LoadMore from '../../components/common/LoadMore';
import { EmptyState, ErrorState, LoadingState } from '../../components/common/States';
import { useLocale } from '../../hooks/useLocale';
import { useManagedForm } from '../../hooks/useManagedForm';
import { translateStatus } from '../../i18n/enums';
import { apiBody, apiUrl } from '../../services/apiClient';
import { mayLoad } from '../../utils/access';
import { errorMessage } from '../../utils/errorMessage';
import { formatDate, formatNumber, localizedName } from '../../utils/formatters';
import { mayAct, useSideList } from '../company/shared';
import '../../styles/stock.css';

const TYPES = ['annual', 'casual', 'sick', 'maternity', 'unpaid', 'other']; // LEAVE_TYPES of backend/src/routes/hr.js
const STATUSES = ['pending', 'approved', 'rejected'];
const DECIDERS = ['owner', 'admin', 'hr_manager', 'owner_ceo', 'coo'];
const BADGES = { pending: 'badge-warning', approved: 'badge-success', rejected: 'badge-danger' };
const PAGE = 200;
const EMPTY = { employee_id: '', leave_type: 'annual', start_date: '', end_date: '', reason: '' };

const daysOf = (row) => Math.round((new Date(row.end_date) - new Date(row.start_date)) / 86400000) + 1;
const withCode = (row, locale) => [row.code, localizedName(row, locale)].filter(Boolean).join(' - ');

export default function LeavesTab({ user }) {
  const { t, locale } = useLocale();
  const L = (key, values) => t(`hr.leaves.${key}`, values);
  const mayCreate = mayLoad(user, 'hr', 'create');
  const mayDecide = mayAct(user, 'hr', 'decide_leave', DECIDERS);
  const [filters, setFilters] = useState({ employee_id: '', status: '' });
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');
  const { rows: employees, error: employeesError, reload: reloadEmployees } = useSideList('/hr/employees?limit=1000');
  const request = useRef(0);

  const load = useCallback(async (offset = 0) => {
    request.current += 1;
    const current = request.current;
    setLoading(true); setLoadError(null);
    try {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
      const body = await apiBody(apiUrl(`/hr/leaves?${params}`));
      if (current !== request.current) return;
      setRows((previous) => (offset ? [...previous, ...(body.data || [])] : body.data || []));
      setTotal(body.totalCount ?? null);
    } catch (error) { if (current === request.current) setLoadError(error); }
    finally { if (current === request.current) setLoading(false); }
  }, [filters]);
  useEffect(() => { load(); return () => { request.current += 1; }; }, [load]);

  const filter = (key) => (event) => { const { value } = event.target; setRows([]); setFilters((current) => ({ ...current, [key]: value })); };

  const decide = async () => {
    const { row, status } = deciding;
    setDeciding(null); setBusy(true); setActionError(null); setNotice('');
    try {
      await apiBody(apiUrl(`/hr/leaves/${row.id}`), { method: 'PUT', body: JSON.stringify({ status }) });
      setNotice(L(status));
    } catch (error) { setActionError(error); }
    finally { setBusy(false); }
    load(); // after a refusal too: someone else may have decided it
  };
  const ask = (row, status) => () => setDeciding({ row, status });

  return (
    <div className="stock-page">
      <div className="stock-filters">
        <label><span className="form-label">{t('hr.system.employee')}</span>
          <select className="form-select" value={filters.employee_id} onChange={filter('employee_id')}>
            <option value="">{L('allEmployees')}</option>
            {employees.map((row) => <option key={row.id} value={row.id}>{withCode(row, locale)}</option>)}
          </select>
        </label>
        <label><span className="form-label">{t('common.status')}</span>
          <select className="form-select" value={filters.status} onChange={filter('status')}>
            <option value="">{L('allStatuses')}</option>
            {STATUSES.map((status) => <option key={status} value={status}>{translateStatus(t, status)}</option>)}
          </select>
        </label>
        {mayCreate && !adding && <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-end', marginInlineStart: 'auto' }} onClick={() => { setNotice(''); setAdding(true); }}><Plus size={16} aria-hidden="true" /> {L('add')}</button>}
      </div>
      {employeesError && <ErrorState message={errorMessage(employeesError, t)} onRetry={reloadEmployees} />}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {adding && <LeaveForm employees={employees} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); setNotice(L('saved')); load(); }} />}

      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => load()} />}
      {loading && !rows.length ? <LoadingState /> : !rows.length ? !loadError && <EmptyState message={filters.employee_id || filters.status ? undefined : L('empty')} filtered /> : (
        <div className="table-container">
          <table className="table">
            <thead><tr>
              <th>{t('hr.system.employee')}</th><th>{L('type')}</th><th>{L('period')}</th><th>{L('days')}</th><th>{L('reason')}</th><th>{t('common.status')}</th><th>{L('reviewedBy')}</th>{mayDecide && <th>{t('common.actions')}</th>}
            </tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.id}>
                <td>{localizedName(row, locale)}</td>
                <td>{row.leave_type ? L(`types.${row.leave_type}`, { defaultValue: row.leave_type }) : '—'}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{formatDate(row.start_date, locale)} – {formatDate(row.end_date, locale)}</td>
                <td>{row.start_date && row.end_date ? formatNumber(daysOf(row), { locale }) : '—'}</td>
                <td style={{ minWidth: '140px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{row.reason || '—'}</td>
                <td><span className={`badge ${BADGES[row.status] || 'badge-info'}`}>{translateStatus(t, row.status)}</span></td>
                <td>{row.reviewed_by_name || '—'}</td>
                {mayDecide && <td>{row.status === 'pending' && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={ask(row, 'approved')}><Check size={14} aria-hidden="true" /> {L('approve')}</button>
                  <button type="button" className="btn" disabled={busy} onClick={ask(row, 'rejected')}><X size={14} aria-hidden="true" /> {L('reject')}</button>
                </div>}</td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <LoadMore loadedCount={rows.length} totalCount={total} loading={loading} t={t} onLoadMore={() => load(rows.length)} />
      <ConfirmDialog open={Boolean(deciding)} destructive={deciding?.status === 'rejected'} confirmLabel={deciding && L(deciding.status === 'approved' ? 'approve' : 'reject')}
        message={deciding && L(deciding.status === 'approved' ? 'confirmApprove' : 'confirmReject', { name: localizedName(deciding.row, locale), from: formatDate(deciding.row.start_date, locale), to: formatDate(deciding.row.end_date, locale) })}
        onConfirm={decide} onCancel={() => setDeciding(null)} />
    </div>
  );
}

function LeaveForm({ employees, onSaved, onCancel }) {
  const { t, locale } = useLocale();
  const L = (key) => t(`hr.leaves.${key}`);
  const form = useManagedForm({ initialValues: EMPTY, onSubmit: async (values) => {
    await apiBody(apiUrl('/hr/leaves'), { method: 'POST', body: JSON.stringify({ ...values, employee_id: Number(values.employee_id), reason: values.reason.trim() }) });
    onSaved();
  } });
  const { values, saving } = form;
  const inverted = Boolean(values.start_date && values.end_date && values.end_date < values.start_date);
  const bind = (name) => ({ id: `leave-${name}`, value: values[name], disabled: saving, onChange: (event) => form.change(name, event.target.value) });
  const submit = (event) => { event.preventDefault(); if (!inverted) form.submit(event); };

  return (
    <form className="card stock-form" onSubmit={submit}>
      <h2>{L('add')}</h2>
      <div className="stock-fields">
        <FormField {...bind('employee_id')} as="select" label={t('hr.system.employee')} required>
          <>
            <option value="">{t('common.select')}</option>
            {employees.filter((row) => ['active', 'on_leave'].includes(row.status)).map((row) => <option key={row.id} value={row.id}>{withCode(row, locale)}</option>)}
          </>
        </FormField>
        <FormField {...bind('leave_type')} as="select" label={L('type')} required>
          {TYPES.map((type) => <option key={type} value={type}>{L(`types.${type}`)}</option>)}
        </FormField>
        <FormField {...bind('start_date')} type="date" label={L('from')} required />
        <FormField {...bind('end_date')} type="date" min={values.start_date || undefined} label={L('to')} required error={inverted ? <>{L('datesInverted')}</> : undefined} />
        <div className="stock-wide"><FormField {...bind('reason')} as="textarea" rows={3} maxLength={1000} label={L('reason')} hint={L('reasonHint')} /></div>
      </div>
      <FormActions saving={saving} error={form.submitError} onCancel={onCancel} />
    </form>
  );
}
