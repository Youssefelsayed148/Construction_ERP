import { apiBody } from '../services/apiClient';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocale } from '../hooks/useLocale';
import { errorMessage } from '../utils/errorMessage';
import LoadMore from '../components/common/LoadMore';
import TabBar from '../components/common/TabBar';
import { useUrlTab } from '../hooks/useUrlTab';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { ErrorState } from '../components/common/States';
import { authService } from '../services/api';
import { mayLoad } from '../utils/access';
import { DEPARTMENT_WRITERS, mayAct, useSideList } from './company/shared';
import { canAccessAdminArea } from './AdminWorkspace';
import Departments from './company/Departments';
import LeavesTab from './hr/LeavesTab';
import { Search, Plus, Edit, Eye, Trash2, Users, Calendar, CalendarOff, Clock, Network, HardHat, DollarSign, X } from 'lucide-react';
import { formatCurrency, formatDate, localizedName } from '../utils/formatters';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const headers = () => {
  const token = localStorage.getItem('token');
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
};

const fetchApi = (url, options) => apiBody(url, { headers: headers(), ...options });

// The roles routes/hr.js names for employees, besides the grant. The other HR routes ask for the grant only.
const EMPLOYEE_WRITERS = ['owner', 'admin', 'hr_manager'];
const EMPLOYEE_REMOVERS = ['owner', 'admin'];

const STATUS_LABELS = {
  en: { active: 'Active', inactive: 'Inactive', on_leave: 'On Leave', terminated: 'Terminated' },
  ar: { active: 'نشط', inactive: 'غير نشط', on_leave: 'إجازة', terminated: 'منتهي' }
};

const ATTENDANCE_STATUS_LABELS = {
  en: { present: 'Present', absent: 'Absent', late: 'Late', on_leave: 'On Leave' },
  ar: { present: 'حاضر', absent: 'غائب', late: 'متأخر', on_leave: 'إجازة' }
};

const SKILL_LABELS = {
  en: { mason: 'Mason', carpenter: 'Carpenter', electrician: 'Electrician', steel_fixer: 'Steel Fixer', plumber: 'Plumber', painter: 'Painter', tiler: 'Tiler', general: 'General' },
  ar: { mason: 'بناء', carpenter: 'نجار', electrician: 'كهربائي', steel_fixer: 'حداد', plumber: 'سباك', painter: 'دهان', tiler: 'مبلط', general: 'عام' }
};

const TABS = [
  { key: 'employees', icon: Users, label_en: 'Employees', label_ar: 'الموظفين' },
  { key: 'attendance', icon: Calendar, label_en: 'Attendance', label_ar: 'الحضور' },
  { key: 'leaves', icon: CalendarOff, labelKey: 'hr.leaves.tab' },
  { key: 'laborers', icon: HardHat, label_en: 'Daily Laborers', label_ar: 'عمال يومية' },
  { key: 'payments', icon: DollarSign, label_en: 'Labor Payments', label_ar: 'مدفوعات العمال' },
];

function HR() {
  const { t, locale } = useLocale();
  const user = authService.getCurrentUser();
  // HR keeps the departments but has no administration area; the others find them there, on the company page.
  const withDepartments = mayAct(user, 'organizations', 'edit', DEPARTMENT_WRITERS) && !canAccessAdminArea(user, 'company');
  const tabs = withDepartments ? [...TABS, { key: 'departments', icon: Network, labelKey: 'hr.departments' }] : TABS;
  const [activeTab, setActiveTab] = useUrlTab(tabs.map((tab) => tab.key), 'employees');

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1>{t('hr.title') || (t('hr.system.humanResources'))}</h1>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('hr.system.manageEmployeesLaborersAttendance')}
          </p>
        </div>
      </div>

      <div className="level-line" />

      <TabBar items={tabs.map((tab) => ({ key: tab.key, icon: tab.icon, label: tab.labelKey ? t(tab.labelKey) : localizedName(tab, locale, ['label']) }))}
        active={activeTab} onSelect={setActiveTab} label={t('hr.title')} />

      {activeTab === 'employees' && <EmployeesTab locale={locale} t={t} />}
      {activeTab === 'attendance' && <AttendanceTab locale={locale} t={t} />}
      {activeTab === 'leaves' && <LeavesTab user={user} />}
      {activeTab === 'departments' && <Departments user={user} />}
      {activeTab === 'laborers' && <LaborersTab locale={locale} t={t} />}
      {activeTab === 'payments' && <LaborPaymentsTab locale={locale} t={t} />}
    </div>
  );
}

/* ─────────────────── EMPLOYEES TAB ─────────────────── */
function EmployeesTab({ locale, t }) {
  const user = authService.getCurrentUser();
  const mayCreate = mayAct(user, 'hr', 'create', EMPLOYEE_WRITERS);
  const mayEdit = mayAct(user, 'hr', 'edit', EMPLOYEE_WRITERS);
  const mayDelete = mayAct(user, 'hr', 'delete', EMPLOYEE_REMOVERS);
  const [actionError, setActionError] = useState(null);
  const [employees, setEmployees] = useState([]);
  const listLength = useRef(0); listLength.current = employees.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadEmployees = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.append('search', searchQuery);
      params.append('limit', '200');
      params.append('offset', String(append ? listLength.current : 0));
      const res = await fetchApi(`${API_URL}/hr/employees?${params}`);
      if (res.success) { setEmployees(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [searchQuery]);

  useEffect(() => { loadEmployees(); }, [loadEmployees]);

  const handleDelete = (id) => setDeleteTarget(employees.find((item) => item.id === id));

  const confirmDelete = async () => {
    const id = deleteTarget?.id;
    setDeleteTarget(null);
    if (!id) return;
    setActionError(null);
    try {
      await fetchApi(`${API_URL}/hr/employees/${id}`, { method: 'DELETE' });
      loadEmployees();
    } catch (e) { setActionError(e); }
  };

  const empName = (emp) => localizedName(emp, locale);
  const statusLabel = (s) => STATUS_LABELS[locale]?.[s] || s;

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--color-surface)', padding: '10px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-surface-raised)', maxWidth: '400px', flex: 1 }}>
          <Search size={16} style={{ color: 'var(--color-text-secondary)' }} />
          <input
            className="form-input"
            style={{ background: 'transparent', border: 'none', padding: '0', flex: 1 }}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('hr.system.searchEmployees')}
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          )}
        </div>
        {mayCreate && <button className="btn btn-primary" onClick={() => { setEditingEmployee(null); setShowModal(true); }}>
          <Plus size={16} />
          {t('hr.system.addEmployee')}
        </button>}
      </div>

      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadEmployees()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : employees.length === 0 ? !loadError && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <Users size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('hr.system.noEmployeesFoundAddYourFirstEmployee')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>{t('common.code')}</th>
                <th>{t('common.name')}</th>
                <th>{t('hr.system.department')}</th>
                <th>{t('hr.system.designation')}</th>
                <th>{t('hr.system.salary')}</th>
                <th>{t('common.status')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {employees.map(emp => (
                <tr key={emp.id} data-item-id={emp.id}>
                  <td style={{ fontFamily: 'monospace', color: 'var(--color-accent)' }}>{emp.code}</td>
                  <td>
                    {empName(emp)}
                    {emp.is_manager && (
                      <span className="badge badge-info" style={{ marginInlineStart: '8px' }}>
                        {t('hr.system.deptManager')}
                      </span>
                    )}
                  </td>
                  <td style={{ color: 'var(--color-text-secondary)', fontSize: '13px' }}>{emp.department || '—'}</td>
                  <td>{emp.designation || '—'}</td>
                  <td style={{ fontFamily: 'monospace' }}>{emp.salary ? formatCurrency(emp.salary) : '—'}</td>
                  <td>
                    <span className={`badge ${emp.status === 'active' ? 'badge-success' : emp.status === 'on_leave' ? 'badge-warning' : emp.status === 'inactive' ? 'badge-info' : 'badge-danger'}`}>
                      {statusLabel(emp.status)}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button className="btn" style={{ padding: '6px 10px' }} title={t(mayEdit ? 'common.edit' : 'common.view')} aria-label={t(mayEdit ? 'common.edit' : 'common.view')} onClick={() => { setEditingEmployee(emp); setShowModal(true); }}>
                        {mayEdit ? <Edit size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      </button>
                      {mayDelete && <button className="btn btn-danger" style={{ padding: '6px 10px' }} title={t('common.delete')} aria-label={t('common.delete')} onClick={() => handleDelete(emp.id)}>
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

      <LoadMore loadedCount={employees.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadEmployees({ append: true })} />
      {showModal && <EmployeeModal
        readOnly={Boolean(editingEmployee) && !mayEdit}
        employee={editingEmployee}
        locale={locale}
        t={t}
        onClose={() => setShowModal(false)}
        onSave={loadEmployees}
      />}
      <ConfirmDialog open={Boolean(deleteTarget)} title={t('common.dialogs.confirmTitle')} message={t('common.dialogs.confirmDelete')} confirmLabel={t('common.delete')} destructive requireText={localizedName(deleteTarget, locale)} onConfirm={confirmDelete} onCancel={() => setDeleteTarget(null)} />
    </>
  );
}

function EmployeeModal({ readOnly, employee, locale, t, onClose, onSave }) {
  const isEdit = !!employee;
  const [form, setForm] = useState({
    name_en: employee?.name_en || '',
    name_ar: employee?.name_ar || '',
    department: employee?.department || '',
    designation: employee?.designation || '',
    email: employee?.email || '',
    phone: employee?.phone || '',
    salary: employee?.salary || '',
    hire_date: employee?.hire_date ? employee.hire_date.slice(0, 10) : '',
    status: employee?.status || 'active',
    is_manager: employee?.is_manager || false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = isEdit ? `${API_URL}/hr/employees/${employee.id}` : `${API_URL}/hr/employees`;
      const method = isEdit ? 'PUT' : 'POST';
      const payload = { ...form, salary: form.salary ? Number(form.salary) : null };
      const res = await fetchApi(url, { method, body: JSON.stringify(payload) });
      if (res.success) { onSave(); onClose(); }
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
              ? (t('hr.system.edit', { code: employee.code }))
              : (t('hr.system.addNewEmployee'))}
          </h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="hr-employee-form" onSubmit={handleSubmit}><fieldset className="plain-fieldset" disabled={readOnly}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {isEdit && (
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-code">{t('common.code')}</label>
                  <input id="hr-employee-code" className="form-input" value={employee.code} disabled />
                </div>
              )}
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-name-en">{t('hr.system.englishName')}</label>
                  <input id="hr-employee-name-en" className="form-input" value={form.name_en} onChange={e => handleChange('name_en', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-name-ar">الاسم العربي *</label>
                  <input id="hr-employee-name-ar" className="form-input" value={form.name_ar} onChange={e => handleChange('name_ar', e.target.value)} required />
                </div>
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-department">{t('hr.system.department')}</label>
                  <input id="hr-employee-department" className="form-input" value={form.department} onChange={e => handleChange('department', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-designation">{t('hr.system.designation')}</label>
                  <input id="hr-employee-designation" className="form-input" value={form.designation} onChange={e => handleChange('designation', e.target.value)} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.is_manager} onChange={e => handleChange('is_manager', e.target.checked)} />
                  {t('hr.system.departmentManager')}
                </label>
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-email">{t('hr.system.email')}</label>
                  <input id="hr-employee-email" className="form-input" type="email" value={form.email} onChange={e => handleChange('email', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-phone">{t('hr.system.phone')}</label>
                  <input id="hr-employee-phone" className="form-input" value={form.phone} onChange={e => handleChange('phone', e.target.value)} />
                </div>
              </div>
              <div className="responsive-grid responsive-grid--three" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-salary">{t('hr.system.basicSalary')}</label>
                  <input id="hr-employee-salary" className="form-input" type="number" inputMode="decimal" min="0" step="0.01" value={form.salary} onChange={e => handleChange('salary', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-hire-date">{t('hr.system.hireDate')}</label>
                  <input id="hr-employee-hire-date" className="form-input" type="date" value={form.hire_date} onChange={e => handleChange('hire_date', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-employee-status">{t('common.status')}</label>
                  <select id="hr-employee-status" className="form-select" value={form.status} onChange={e => handleChange('status', e.target.value)}>
                    <option value="active">{STATUS_LABELS[locale]?.active || t('hr.system.active')}</option>
                    <option value="inactive">{STATUS_LABELS[locale]?.inactive || t('hr.system.inactive')}</option>
                    <option value="on_leave">{STATUS_LABELS[locale]?.on_leave || t('hr.system.onLeave')}</option>
                    <option value="terminated">{STATUS_LABELS[locale]?.terminated || t('hr.system.terminated')}</option>
                  </select>
                </div>
              </div>
              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
            </div>
          </fieldset></form>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>{t(readOnly ? 'common.close' : 'common.cancel')}</button>
          {!readOnly && <button type="submit" form="hr-employee-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────── ATTENDANCE TAB ─────────────────── */
function AttendanceTab({ locale, t }) {
  const mayCreate = mayLoad(authService.getCurrentUser(), 'hr', 'create');
  const [records, setRecords] = useState([]);
  const listLength = useRef(0); listLength.current = records.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().slice(0, 10));
  const [showRecordModal, setShowRecordModal] = useState(false);

  const loadAttendance = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (selectedDate) params.append('date', selectedDate);
      params.append('limit', '200');
      params.append('offset', String(append ? listLength.current : 0));
      const res = await fetchApi(`${API_URL}/hr/attendance?${params}`);
      if (res.success) { setRecords(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [selectedDate]);

  useEffect(() => { loadAttendance(); }, [loadAttendance]);

  const attStatus = (s) => ATTENDANCE_STATUS_LABELS[locale]?.[s] || s;

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Calendar size={16} style={{ color: 'var(--color-text-secondary)' }} />
          <input
            className="form-input"
            type="date"
            value={selectedDate}
            onChange={e => setSelectedDate(e.target.value)}
            style={{ maxWidth: '200px' }}
          />
        </div>
        {mayCreate && <button className="btn btn-primary" onClick={() => setShowRecordModal(true)}>
          <Clock size={16} />
          {t('hr.system.recordAttendance')}
        </button>}
      </div>

      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadAttendance()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : records.length === 0 ? !loadError && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <Calendar size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('hr.system.noAttendanceRecordsForThisDate')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>{t('hr.system.employee')}</th>
                <th>{t('hr.system.date')}</th>
                <th>{t('common.status')}</th>
                <th>{t('hr.system.checkIn')}</th>
                <th>{t('hr.system.checkOut')}</th>
              </tr>
            </thead>
            <tbody>
              {records.map(rec => (
                <tr key={rec.id} data-item-id={rec.id}>
                  <td>{localizedName(rec, locale, ['employee_name', 'name'])}</td>
                  <td>{rec.date ? rec.date.slice(0, 10) : '—'}</td>
                  <td>
                    <span className={`badge ${rec.status === 'present' ? 'badge-success' : rec.status === 'absent' ? 'badge-danger' : rec.status === 'late' ? 'badge-warning' : 'badge-info'}`}>
                      {attStatus(rec.status)}
                    </span>
                  </td>
                  <td style={{ fontFamily: 'monospace' }}>{rec.check_in || '—'}</td>
                  <td style={{ fontFamily: 'monospace' }}>{rec.check_out || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <LoadMore loadedCount={records.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadAttendance({ append: true })} />
      {showRecordModal && <AttendanceModal
        locale={locale}
        t={t}
        date={selectedDate}
        onClose={() => setShowRecordModal(false)}
        onSave={loadAttendance}
      />}
    </>
  );
}

function AttendanceModal({ locale, t, date, onClose, onSave }) {
  const [form, setForm] = useState({
    employee_id: '',
    date: date,
    status: 'present',
    check_in: '',
    check_out: '',
    notes: '',
  });
  const { rows: employees, error: employeesError, reload } = useSideList('/hr/employees?status=active&limit=1000');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetchApi(`${API_URL}/hr/attendance`, { method: 'POST', body: JSON.stringify(form) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('hr.system.recordAttendance')}</h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="hr-attendance-form" onSubmit={handleSubmit}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="hr-attendance-employee-id">{t('hr.system.employee')} *</label>
                <select id="hr-attendance-employee-id" className="form-select" value={form.employee_id} onChange={e => handleChange('employee_id', e.target.value)} required>
                  <option value="">{t('hr.system.select')}</option>
                  {employees.map(emp => (
                    <option key={emp.id} value={emp.id}>{localizedName(emp, locale)} ({emp.code})</option>
                  ))}
                </select>
                {employeesError && <ErrorState message={errorMessage(employeesError, t)} onRetry={reload} />}
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-attendance-date">{t('hr.system.date')}</label>
                  <input id="hr-attendance-date" className="form-input" type="date" value={form.date} onChange={e => handleChange('date', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-attendance-status">{t('common.status')}</label>
                  <select id="hr-attendance-status" className="form-select" value={form.status} onChange={e => handleChange('status', e.target.value)}>
                    {Object.entries(ATTENDANCE_STATUS_LABELS[locale] || ATTENDANCE_STATUS_LABELS.en).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-attendance-check-in">{t('hr.system.checkIn')}</label>
                  <input id="hr-attendance-check-in" className="form-input" type="time" value={form.check_in} onChange={e => handleChange('check_in', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-attendance-check-out">{t('hr.system.checkOut')}</label>
                  <input id="hr-attendance-check-out" className="form-input" type="time" value={form.check_out} onChange={e => handleChange('check_out', e.target.value)} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="hr-attendance-notes">{t('hr.system.notes')}</label>
                <textarea id="hr-attendance-notes" className="form-textarea" value={form.notes} onChange={e => handleChange('notes', e.target.value)} />
              </div>
              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" form="hr-attendance-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────── DAILY LABORERS TAB ─────────────────── */
function LaborersTab({ locale, t }) {
  const user = authService.getCurrentUser();
  const mayCreate = mayLoad(user, 'hr', 'create');
  const mayEdit = mayLoad(user, 'hr', 'edit');
  const mayDelete = mayLoad(user, 'hr', 'delete');
  const [actionError, setActionError] = useState(null);
  const [laborers, setLaborers] = useState([]);
  const listLength = useRef(0); listLength.current = laborers.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingLaborer, setEditingLaborer] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadLaborers = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.append('search', searchQuery);
      params.append('limit', '200');
      params.append('offset', String(append ? listLength.current : 0));
      const res = await fetchApi(`${API_URL}/hr/laborers?${params}`);
      if (res.success) { setLaborers(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, [searchQuery]);

  useEffect(() => { loadLaborers(); }, [loadLaborers]);

  const handleDelete = (id) => setDeleteTarget(laborers.find((item) => item.id === id));

  const confirmDelete = async () => {
    const id = deleteTarget?.id;
    setDeleteTarget(null);
    if (!id) return;
    setActionError(null);
    try {
      await fetchApi(`${API_URL}/hr/laborers/${id}`, { method: 'DELETE' });
      loadLaborers();
    } catch (e) { setActionError(e); }
  };

  const skillLabel = (s) => SKILL_LABELS[locale]?.[s] || s;

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--color-surface)', padding: '10px 16px', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-surface-raised)', maxWidth: '400px', flex: 1 }}>
          <Search size={16} style={{ color: 'var(--color-text-secondary)' }} />
          <input
            className="form-input"
            style={{ background: 'transparent', border: 'none', padding: '0', flex: 1 }}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('hr.system.searchLaborers')}
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          )}
        </div>
        {mayCreate && <button className="btn btn-primary" onClick={() => { setEditingLaborer(null); setShowModal(true); }}>
          <Plus size={16} />
          {t('hr.system.addLaborer')}
        </button>}
      </div>

      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadLaborers()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : laborers.length === 0 ? !loadError && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <HardHat size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('hr.system.noLaborersFoundAddYourFirstLaborer')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>{t('common.code')}</th>
                <th>{t('hr.system.fullName')}</th>
                <th>{t('hr.system.skill')}</th>
                <th>{t('hr.system.dailyRate')}</th>
                <th>{t('common.status')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {laborers.map(lab => (
                <tr key={lab.id} data-item-id={lab.id}>
                  <td style={{ fontFamily: 'monospace', color: 'var(--color-accent)' }}>{lab.code}</td>
                  <td>{lab.full_name}</td>
                  <td>{skillLabel(lab.skill_category)}</td>
                  <td style={{ fontFamily: 'monospace' }}>{lab.daily_rate ? formatCurrency(lab.daily_rate) : '—'}</td>
                  <td>
                    <span className={`badge ${lab.is_active !== false ? 'badge-success' : 'badge-danger'}`}>
                      {lab.is_active !== false ? (t('hr.system.active')) : (t('hr.system.inactive'))}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button className="btn" style={{ padding: '6px 10px' }} title={t(mayEdit ? 'common.edit' : 'common.view')} aria-label={t(mayEdit ? 'common.edit' : 'common.view')} onClick={() => { setEditingLaborer(lab); setShowModal(true); }}>
                        {mayEdit ? <Edit size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                      </button>
                      {mayDelete && <button className="btn btn-danger" style={{ padding: '6px 10px' }} title={t('common.delete')} aria-label={t('common.delete')} onClick={() => handleDelete(lab.id)}>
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

      <LoadMore loadedCount={laborers.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadLaborers({ append: true })} />
      {showModal && <LaborerModal
        readOnly={Boolean(editingLaborer) && !mayEdit}
        laborer={editingLaborer}
        locale={locale}
        t={t}
        onClose={() => setShowModal(false)}
        onSave={loadLaborers}
      />}
      <ConfirmDialog open={Boolean(deleteTarget)} title={t('common.dialogs.confirmTitle')} message={t('common.dialogs.confirmDelete')} confirmLabel={t('common.delete')} destructive requireText={deleteTarget?.full_name || ''} onConfirm={confirmDelete} onCancel={() => setDeleteTarget(null)} />
    </>
  );
}

function LaborerModal({ readOnly, laborer, locale, t, onClose, onSave }) {
  const isEdit = !!laborer;
  const [form, setForm] = useState({
    full_name: laborer?.full_name || '',
    skill_category: laborer?.skill_category || 'general',
    daily_rate: laborer?.daily_rate || '',
    phone: laborer?.phone || '',
    is_active: laborer?.is_active !== false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = isEdit ? `${API_URL}/hr/laborers/${laborer.id}` : `${API_URL}/hr/laborers`;
      const method = isEdit ? 'PUT' : 'POST';
      const payload = { ...form, daily_rate: form.daily_rate ? Number(form.daily_rate) : null };
      const res = await fetchApi(url, { method, body: JSON.stringify(payload) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  const SKILLS = ['mason', 'carpenter', 'electrician', 'steel_fixer', 'plumber', 'painter', 'tiler', 'general'];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit
              ? (t('hr.system.edit', { code: laborer.code }))
              : (t('hr.system.addNewLaborer'))}
          </h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="hr-laborer-form" onSubmit={handleSubmit}><fieldset className="plain-fieldset" disabled={readOnly}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {isEdit && (
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-laborer-code">{t('common.code')}</label>
                  <input id="hr-laborer-code" className="form-input" value={laborer.code} disabled />
                </div>
              )}
              <div className="form-group">
                <label className="form-label" htmlFor="hr-laborer-full-name">{t('hr.system.fullName2')} *</label>
                <input id="hr-laborer-full-name" className="form-input" value={form.full_name} onChange={e => handleChange('full_name', e.target.value)} required />
              </div>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-laborer-skill-category">{t('hr.system.skillCategory')}</label>
                  <select id="hr-laborer-skill-category" className="form-select" value={form.skill_category} onChange={e => handleChange('skill_category', e.target.value)}>
                    {SKILLS.map(s => <option key={s} value={s}>{SKILL_LABELS[locale]?.[s] || s}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-laborer-daily-rate">{t('hr.system.dailyRate')}</label>
                  <input id="hr-laborer-daily-rate" className="form-input" type="number" inputMode="decimal" min="0" step="0.01" value={form.daily_rate} onChange={e => handleChange('daily_rate', e.target.value)} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="hr-laborer-phone">{t('hr.system.phone')}</label>
                <input id="hr-laborer-phone" className="form-input" value={form.phone} onChange={e => handleChange('phone', e.target.value)} />
              </div>
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.is_active} onChange={e => handleChange('is_active', e.target.checked)} />
                  <span className="form-label" style={{ margin: 0 }}>{t('hr.system.active')}</span>
                </label>
              </div>
              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
            </div>
          </fieldset></form>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>{t(readOnly ? 'common.close' : 'common.cancel')}</button>
          {!readOnly && <button type="submit" form="hr-laborer-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────── LABOR PAYMENTS TAB ─────────────────── */
function LaborPaymentsTab({ locale, t }) {
  const user = authService.getCurrentUser();
  const readProjects = mayLoad(user, 'projects');
  const mayCreate = mayLoad(user, 'hr', 'create') && readProjects; // a payment needs a project
  // The API sends the project number only; the names are a help, so a failed list falls back to the number.
  const { rows: projects } = useSideList('/projects?limit=1000', readProjects);
  const projectName = (id) => { const project = projects.find((p) => p.id === id); return project ? `${project.code} — ${localizedName(project, locale)}` : id ? `#${id}` : '—'; };
  const [payments, setPayments] = useState([]);
  const listLength = useRef(0); listLength.current = payments.length;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(null);
  const [showModal, setShowModal] = useState(false);

  const loadPayments = useCallback(async ({ append = false } = {}) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setLoadError(null);
    try {
      const res = await fetchApi(`${API_URL}/hr/labor-payments?limit=200&offset=${append ? listLength.current : 0}`);
      if (res.success) { setPayments(current => append ? [...current, ...(res.data || [])] : (res.data || [])); setTotalCount(res.totalCount ?? null); }
    } catch (e) { setLoadError(e); }
    finally { setLoading(false); setLoadingMore(false); }
  }, []);

  useEffect(() => { loadPayments(); }, [loadPayments]);

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '16px' }}>
        {mayCreate && <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <Plus size={16} />
          {t('hr.system.addPayment')}
        </button>}
      </div>

      {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={() => loadPayments()} />}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '40px' }}>
          <span className="spinner" />
        </div>
      ) : payments.length === 0 ? !loadError && (
        <div className="card" style={{ textAlign: 'center', padding: '60px' }}>
          <DollarSign size={48} style={{ color: 'var(--color-text-secondary)', marginBottom: '16px' }} />
          <p style={{ color: 'var(--color-text-secondary)' }}>
            {t('hr.system.noPaymentsFoundAddYourFirstPayment')}
          </p>
        </div>
      ) : (
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>{t('hr.system.laborer')}</th>
                <th>{t('hr.system.project')}</th>
                <th>{t('hr.system.date')}</th>
                <th>{t('hr.system.days')}</th>
                <th>{t('hr.system.dailyRate')}</th>
                <th>{t('hr.system.total')}</th>
              </tr>
            </thead>
            <tbody>
              {payments.map(pay => (
                <tr key={pay.id} data-item-id={pay.id}>
                  <td>{pay.full_name || pay.laborer_name || pay.laborer?.full_name || '—'}</td>
                  <td>{projectName(pay.project_id)}</td>
                  <td>{pay.payment_date ? formatDate(pay.payment_date) : '—'}</td>
                  <td>{Number(pay.days_worked) || 0}</td>
                  <td style={{ fontFamily: 'monospace' }}>{pay.daily_rate ? formatCurrency(pay.daily_rate) : '—'}</td>
                  <td style={{ fontFamily: 'monospace', color: 'var(--color-warning)', fontWeight: 600 }}>{pay.total_amount ? formatCurrency(pay.total_amount) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore loadedCount={payments.length} totalCount={totalCount} loading={loadingMore} t={t} onLoadMore={() => loadPayments({ append: true })} />

      {showModal && <LaborPaymentModal
        locale={locale}
        t={t}
        onClose={() => setShowModal(false)}
        onSave={loadPayments}
      />}
    </>
  );
}

function LaborPaymentModal({ locale, t, onClose, onSave }) {
  const [form, setForm] = useState({
    laborer_id: '',
    project_id: '',
    date: new Date().toISOString().slice(0, 10),
    days: '',
  });
  const { rows: laborers, error: laborersError, reload: reloadLaborers } = useSideList('/hr/laborers?is_active=true&limit=1000');
  const { rows: projects, error: projectsError, reload: reloadProjects } = useSideList('/projects?limit=1000');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const selectedLaborer = laborers.find(l => l.id === Number(form.laborer_id));
  const dailyRate = selectedLaborer?.daily_rate || 0;
  const total = (Number(form.days) || 0) * Number(dailyRate);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (!form.laborer_id || !form.project_id || !form.date || form.days === '') {
        setError(t('common.validation.required'));
        return;
      }
      // The server computes total_amount; only the fields its schema accepts are sent.
      const payload = {
        laborer_id: Number(form.laborer_id),
        project_id: Number(form.project_id),
        payment_date: form.date,
        days_worked: Number(form.days),
        daily_rate: Number(dailyRate),
      };
      const res = await fetchApi(`${API_URL}/hr/labor-payments`, { method: 'POST', body: JSON.stringify(payload) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || t('common.states.error')); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('hr.system.addLaborPayment')}</h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form id="hr-labor-payment-form" onSubmit={handleSubmit}>
            <div className="modal-form" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label" htmlFor="hr-labor-payment-laborer-id">{t('hr.system.laborer')} *</label>
                <select id="hr-labor-payment-laborer-id" className="form-select" value={form.laborer_id} onChange={e => handleChange('laborer_id', e.target.value)} required>
                  <option value="">{t('hr.system.select')}</option>
                  {laborers.map(lab => (
                    <option key={lab.id} value={lab.id}>{lab.full_name} ({lab.code}) — {formatCurrency(lab.daily_rate)}{t('hr.system.day')}</option>
                  ))}
                </select>
              </div>
              <div className="responsive-grid responsive-grid--three" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-labor-payment-project-id">{t('hr.system.project')} *</label>
                  <select id="hr-labor-payment-project-id" className="form-select" value={form.project_id} onChange={e => handleChange('project_id', e.target.value)} required>
                    <option value="">{t('hr.system.select')}</option>
                    {projects.map(p => <option key={p.id} value={p.id}>{p.code} — {localizedName(p, locale)}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-labor-payment-date">{t('hr.system.date')}</label>
                  <input id="hr-labor-payment-date" className="form-input" type="date" value={form.date} onChange={e => handleChange('date', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="hr-labor-payment-days">{t('hr.system.days2')}</label>
                  <input id="hr-labor-payment-days" className="form-input" type="number" inputMode="decimal" step="0.5" min="0.5" value={form.days} onChange={e => handleChange('days', e.target.value)} required />
                </div>
              </div>
              {laborersError && <ErrorState message={errorMessage(laborersError, t)} onRetry={reloadLaborers} />}
              {projectsError && <ErrorState message={errorMessage(projectsError, t)} onRetry={reloadProjects} />}
              <div className="card" style={{ background: 'var(--color-base)', padding: '16px', textAlign: 'center' }}>
                <p style={{ color: 'var(--color-text-secondary)', fontSize: '13px', marginBottom: '4px' }}>
                  {t('hr.system.total')}: {form.days} × {formatCurrency(dailyRate)}
                </p>
                <p style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--color-warning)', fontFamily: 'monospace' }}>
                  {formatCurrency(total)}
                </p>
              </div>
              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
            </div>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" form="hr-labor-payment-form" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="spinner" /> : t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default HR;
