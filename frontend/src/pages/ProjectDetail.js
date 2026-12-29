import { projectApi as fetchApi } from '../components/project/projectApi';
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useLocale } from '../hooks/useLocale';
import { errorMessage } from '../utils/errorMessage';
import LoadMore from '../components/common/LoadMore';
import { ArrowLeft, Edit, Plus, Users, Calendar, Flag, MapPin, X, Briefcase, TrendingUp, TrendingDown } from 'lucide-react';
import { formatCurrency, formatDate, formatPercent, localizedName } from '../utils/formatters';
import { authService } from '../services/api';
import { projectCan } from '../utils/projectActions';
import { ErrorState } from '../components/common/States';
import { canSeeProjectMoney, mayLoad } from '../utils/access';
import { ProjectAccessCard } from '../components/access/ProjectAccess';
import ProjectCalendars from '../components/project/ProjectCalendars';
import { notifyError } from '../components/common/Toast';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

const STATUS_LABELS = {
  en: { planning: 'Planning', active: 'Active', on_hold: 'On Hold', completed: 'Completed', closed: 'Closed' },
  ar: { planning: 'تخطيط', active: 'نشط', on_hold: 'معلق', completed: 'مكتمل', closed: 'مغلق' }
};

const TYPE_LABELS = {
  en: { residential: 'Residential', commercial: 'Commercial', industrial: 'Industrial', infrastructure: 'Infrastructure', mixed: 'Mixed-Use' },
  ar: { residential: 'سكني', commercial: 'تجاري', industrial: 'صناعي', infrastructure: 'بنية تحتية', mixed: 'متعدد الاستخدامات' }
};

const STATUS_BADGE = {
  planning: 'badge-info', active: 'badge-success', on_hold: 'badge-warning', completed: 'badge-info', closed: 'badge-danger'
};

const PHASE_STATUS_LABELS = {
  en: { planning: 'Planning', active: 'Active', completed: 'Completed', on_hold: 'On Hold' },
  ar: { planning: 'تخطيط', active: 'نشط', completed: 'مكتمل', on_hold: 'معلق' }
};

const PHASE_STATUS_BADGE = {
  planning: 'badge-info', active: 'badge-success', completed: 'badge-success', on_hold: 'badge-warning'
};

const TEAM_ROLES = {
  en: { project_manager: 'Project Manager', site_engineer: 'Site Engineer', qs: 'Quantity Surveyor', safety_officer: 'Safety Officer', supervisor: 'Supervisor', foreman: 'Foreman' },
  ar: { project_manager: 'مدير المشروع', site_engineer: 'مهندس موقع', qs: 'مساح كميات', safety_officer: 'مسؤول سلامة', supervisor: 'مشرف', foreman: 'رئيس عمال' }
};

const ALL_PHASE_STATUSES = ['planning', 'active', 'completed', 'on_hold'];
const ALL_TEAM_ROLES = ['project_manager', 'site_engineer', 'qs', 'safety_officer', 'supervisor', 'foreman'];
const ALL_STATUSES = ['planning', 'active', 'on_hold', 'completed', 'closed'];
const ALL_TYPES = ['residential', 'commercial', 'industrial', 'infrastructure', 'mixed'];

function ProjectDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const onProjectLoaded = useOutletContext()?.onProjectLoaded;
  const { t, locale } = useLocale();
  const [project, setProject] = useState(null);
  const [phases, setPhases] = useState([]);
  const [team, setTeam] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const can = projectCan(id);
  // A role that may not read the client list sees the current client and why it cannot be changed here, never an empty choice.
  const [employees, setEmployees] = useState([]);
  const [managers, setManagers] = useState([]);
  const [clients, setClients] = useState([]);
  const [lookupErrors, setLookupErrors] = useState({});
  const [lookupCounts, setLookupCounts] = useState({ employees: null, managers: null, clients: null });
  const [loadingLookup, setLoadingLookup] = useState({ employees: false, managers: false, clients: false });
  const [finance, setFinance] = useState(null);

  const [phaseModal, setPhaseModal] = useState(null);
  const [teamModal, setTeamModal] = useState(false);
  const [milestoneModal, setMilestoneModal] = useState(null);
  const [editModal, setEditModal] = useState(false);

  const loadProject = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApi(`${API_URL}/projects/${id}`);
      if (res.success) {
        setProject(res.data || res);
        onProjectLoaded?.(res.data || res);
        setPhases(res.data?.phases || res.phases || []);
        setTeam(res.data?.team || res.team || []);
        setMilestones(res.data?.milestones || res.milestones || []);
      } else {
        setError(res.error || 'Failed to load project');
      }
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, [id, onProjectLoaded]);

  const loadEmployees = useCallback(async () => {
    setLookupErrors({});
    try {
      const res = await fetchApi(`${API_URL}/projects/assignable-people?limit=200&offset=0`);
      setEmployees(res.data || []); setLookupCounts(current => ({ ...current, employees: res.totalCount ?? null }));
    } catch (e) { setLookupErrors({ employees: e }); }
  }, []);

  const loadEditLists = useCallback(async () => {
    setLookupErrors({});
    const may = projectCan(id);
    if (may('GET /clients')) {
      try {
        const res = await fetchApi(`${API_URL}/clients?limit=200&offset=0`);
        setClients(res.data || []); setLookupCounts(current => ({ ...current, clients: res.totalCount ?? null }));
      } catch (e) { setLookupErrors(current => ({ ...current, clients: e })); }
    }
    if (may('GET /projects/assignable-people')) {
      try {
        const res = await fetchApi(`${API_URL}/projects/assignable-people?is_manager=true&limit=200&offset=0`);
        setManagers(res.data || []); setLookupCounts(current => ({ ...current, managers: res.totalCount ?? null }));
      } catch (e) { setLookupErrors(current => ({ ...current, managers: e })); }
    }
  }, [id]);

  const loadMoreLookup = async (kind) => {
    setLoadingLookup(current => ({ ...current, [kind]: true }));
    const rows = kind === 'clients' ? clients : kind === 'managers' ? managers : employees;
    const params = new URLSearchParams({ limit: '200', offset: String(rows.length) });
    if (kind === 'managers') params.set('is_manager', 'true');
    try {
      const result = await fetchApi(`${API_URL}${kind === 'clients' ? '/clients' : '/projects/assignable-people'}?${params}`);
      const next = result.data || [];
      if (kind === 'clients') setClients(current => [...current, ...next]);
      if (kind === 'managers') setManagers(current => [...current, ...next]);
      if (kind === 'employees') setEmployees(current => [...current, ...next]);
      setLookupCounts(current => ({ ...current, [kind]: result.totalCount ?? null }));
    } catch (lookupError) { setLookupErrors(current => ({ ...current, [kind]: lookupError })); }
    finally { setLoadingLookup(current => ({ ...current, [kind]: false })); }
  };

  useEffect(() => { loadProject(); }, [loadProject]);
  useEffect(() => {
    const loadFinance = async () => {
      if (!mayLoad(authService.getCurrentUser(), 'finance', 'view', id)) return;
      try {
        const res = await fetchApi(`${API_URL}/finance/project/${id}`);
        if (res.success) setFinance(res.data);
      } catch (e) { /* ignore */ }
    };
    loadFinance();
  }, [id, loadProject]);

  const statusLabel = (s) => STATUS_LABELS[locale]?.[s] || s;
  const typeLabel = (tp) => TYPE_LABELS[locale]?.[tp] || tp;
  const phaseStatusLabel = (s) => PHASE_STATUS_LABELS[locale]?.[s] || s;
  const teamRoleLabel = (r) => TEAM_ROLES[locale]?.[r] || r;
  const clientName = () => {
    if (!project) return '-';
    return localizedName({
      client_name_en: project.client_name_en || project.client?.name_en,
      client_name_ar: project.client_name_ar || project.client?.name_ar,
    }, locale, ['client_name']) || '-';
  };

  if (loading) {
    return (
      <div className="page-container">
        <div style={{ display: 'flex', justifyContent: 'center', padding: '60px' }}>
          <span className="spinner" />
        </div>
      </div>
    );
  }

  if (error && !project) {
    return (
      <div className="page-container">
        <button className="btn" onClick={() => navigate('/projects')} style={{ marginBottom: '20px' }}>
          <ArrowLeft size={16} />
          {t('projects.system.backToProjects')}
        </button>
        <ErrorState message={errorMessage(error, t)} onRetry={loadProject} />
      </div>
    );
  }

  if (!project) return null;

  // Presentation only: the API still decides what each role may read (utils/projectNav.js).
  const showFinancials = canSeeProjectMoney(authService.getCurrentUser());
  const infoCards = [
    { icon: Briefcase, label: t('projects.system.client'), value: clientName() },
    { icon: Users, label: t('projects.system.projectManager'), value: localizedName(project, locale, ['project_manager_name']) || '-' },
    { icon: MapPin, label: t('projects.system.address'), value: project.address || '-' },
    { icon: Flag, label: t('projects.system.contractValue'), value: formatCurrency(project.contract_value), accent: true, financial: true },
    { icon: Flag, label: t('projects.system.budget'), value: formatCurrency(project.budget), accent: true, financial: true },
    { icon: Calendar, label: t('projects.system.startDate'), value: formatDate(project.start_date) },
    { icon: Calendar, label: t('projects.system.expected'), value: project.expected_completion ? formatDate(project.expected_completion) : '-' },
  ].filter((card) => showFinancials || !card.financial);

  if (finance && showFinancials) {
    infoCards.push(
      { icon: TrendingUp, label: t('projects.system.paymentsCollected'), value: formatCurrency(finance.total_paid), accent: true },
      { icon: Flag, label: t('projects.operations.metrics.outstanding'), value: formatCurrency(finance.outstanding_balance), accent: true },
      { icon: TrendingDown, label: t('projects.system.expenses'), value: formatCurrency(finance.total_expenses), accent: true },
      { icon: finance.profit >= 0 ? TrendingUp : TrendingDown, label: t('projects.system.profit'), value: formatCurrency(finance.profit), accent: true,
        color: finance.profit >= 0 ? 'var(--color-success)' : 'var(--color-danger)' }
    );
  }

  return (
    <div className="page-container">
      <div className="project-page-actions">
        <span className={`badge ${STATUS_BADGE[project.status] || 'badge-info'}`}>{statusLabel(project.status)}</span>
        <span className="badge badge-info" style={{ marginInlineEnd: 'auto' }}>{typeLabel(project.project_type)}</span>
        {can('PUT /projects/:id') && <button className="btn btn-primary" onClick={() => { loadEditLists(); setEditModal(true); }}>
          <Edit size={16} />
          {t('projects.system.edit')}
        </button>}
      </div>

      {/* Info cards row */}
      <div className="stats-grid">
        {infoCards.map((card, i) => (
          <div className="stat-card" key={i}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <card.icon size={14} style={{ color: 'var(--color-text-secondary)' }} />
              <div className="stat-label">{card.label}</div>
            </div>
            <div style={{
              fontSize: card.accent ? '16px' : '18px',
              fontWeight: 600,
              color: card.color || (card.accent ? 'var(--color-accent)' : 'var(--color-text-primary)'),
              fontVariantNumeric: 'tabular-nums'
            }}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Overall progress */}
      <div className="card" style={{ marginBottom: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-primary)' }}>
            {t('projects.system.overallCompletion')}
          </span>
          <span style={{ color: 'var(--color-accent)', fontWeight: 600, fontSize: '14px' }}>
            {formatPercent(project.completion_percentage)}
          </span>
        </div>
        <div style={{ height: '6px', background: 'var(--color-surface-raised)', borderRadius: '3px', overflow: 'hidden' }}>
          <div style={{
            height: '100%',
            width: `${Math.min(100, Math.max(0, Number(project.completion_percentage) || 0))}%`,
            background: 'var(--color-accent)',
            borderRadius: '3px',
            transition: 'width 0.5s ease'
          }} />
        </div>
      </div>

      {/* Phase tracker */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{t('projects.system.projectPhases')}</h3>
          {can('POST /projects/:id/phases') && <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: '13px' }} onClick={() => setPhaseModal({})}>
            <Plus size={14} />
            {t('projects.system.addPhase')}
          </button>}
        </div>
        {phases.length === 0 ? (
          <p style={{ color: 'var(--color-text-secondary)', padding: '20px 0', textAlign: 'center' }}>
            {t('projects.system.noPhasesYet')}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {phases.map(ph => {
              const phaseName = localizedName(ph, locale);
              return (
                <div key={ph.id} style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                  <div style={{ minWidth: '140px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--color-text-primary)' }}>{phaseName}</div>
                    <span className={`badge ${PHASE_STATUS_BADGE[ph.status] || 'badge-info'}`} style={{ marginTop: '4px' }}>
                      {phaseStatusLabel(ph.status)}
                    </span>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', fontSize: '11px', color: 'var(--color-text-secondary)' }}>
                      <span>{formatPercent(ph.completion_percentage)}</span>
                    </div>
                    <div style={{ height: '6px', background: 'var(--color-surface-raised)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{
                        height: '100%',
                        width: `${Math.min(100, Math.max(0, Number(ph.completion_percentage) || 0))}%`,
                        background: 'var(--color-accent)',
                        borderRadius: '3px',
                        transition: 'width 0.5s ease'
                      }} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {can('PUT /projects/:projectId/phases/:phaseId') && <button className="btn" style={{ padding: '4px 8px' }} onClick={() => setPhaseModal(ph)}>
                      <Edit size={12} />
                    </button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Team section */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{t('projects.system.projectTeam')}</h3>
          {can('POST /projects/:id/team') && can('GET /projects/assignable-people') && <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: '13px' }} onClick={() => { loadEmployees(); setTeamModal(true); }}>
            <Plus size={14} />
            {t('projects.system.addMember')}
          </button>}
        </div>
        {team.length === 0 ? (
          <p style={{ color: 'var(--color-text-secondary)', padding: '20px 0', textAlign: 'center' }}>
            {t('projects.system.noTeamMembersYet')}
          </p>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('projects.system.name')}</th>
                  <th>{t('projects.system.role')}</th>
                  {can('DELETE /projects/:projectId/team/:teamId') && <th>{t('common.actions')}</th>}
                </tr>
              </thead>
              <tbody>
                {team.map(tm => {
                  const memberName = localizedName(tm, locale, ['employee_name']) || '-';
                  return (
                  <tr key={tm.id}>
                    <td>
                      {memberName}
                      {tm.designation && (
                        <span style={{ color: 'var(--color-text-secondary)', fontSize: '12px', marginInlineStart: '8px' }}>
                          {tm.designation}
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-info">{teamRoleLabel(tm.role)}</span>
                    </td>
                    {can('DELETE /projects/:projectId/team/:teamId') && <td>
                      <button className="btn btn-danger" style={{ padding: '4px 8px' }} onClick={async () => {
                        try {
                          await fetchApi(`${API_URL}/projects/${id}/team/${tm.id}`, { method: 'DELETE' });
                          loadProject();
                        } catch (e) { notifyError(errorMessage(e, t)); }
                      }}>
                        <X size={12} />
                      </button>
                    </td>}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ProjectAccessCard projectId={Number(id)} user={authService.getCurrentUser()} />

      {/* Milestone timeline */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">{t('projects.system.milestones')}</h3>
          {can('POST /projects/:id/milestones') && <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: '13px' }} onClick={() => setMilestoneModal({})}>
            <Plus size={14} />
            {t('projects.system.addMilestone')}
          </button>}
        </div>
        {milestones.length === 0 ? (
          <p style={{ color: 'var(--color-text-secondary)', padding: '20px 0', textAlign: 'center' }}>
            {t('projects.system.noMilestonesYet')}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0' }}>
            {milestones.map((m, idx) => (
              <div key={m.id} data-item-id={m.id} style={{ display: 'flex', gap: '16px', position: 'relative' }}>
                <div style={{
                  display: 'flex', flexDirection: 'column', alignItems: 'center', width: '24px', flexShrink: 0
                }}>
                  <div style={{
                    width: '12px', height: '12px', borderRadius: '50%',
                    background: m.achieved_date ? 'var(--color-success)' : 'var(--color-accent)',
                    marginTop: '4px', flexShrink: 0, border: '2px solid',
                    borderColor: m.achieved_date ? 'var(--color-success)' : 'var(--color-accent)'
                  }} />
                  {idx < milestones.length - 1 && (
                    <div style={{ width: '2px', flex: 1, background: 'var(--color-surface-raised)', minHeight: '32px' }} />
                  )}
                </div>
                <div style={{ paddingBottom: '20px', flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--color-text-primary)' }}>
                        {localizedName(m, locale, ['title'])}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                        <Calendar size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                        {formatDate(m.target_date)}
                        {m.achieved_date && (
                          <span style={{ color: 'var(--color-success)', marginLeft: '12px' }}>
                            <Flag size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                            {formatDate(m.achieved_date)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <span className={`badge ${m.achieved_date ? 'badge-success' : 'badge-warning'}`}>
                        {m.achieved_date ? (t('projects.system.done')) : (t('projects.system.pending'))}
                      </span>
                      {can('PUT /projects/:projectId/milestones/:milestoneId') && <button className="btn" style={{ padding: '4px 8px' }} onClick={() => setMilestoneModal(m)}>
                        <Edit size={12} />
                      </button>}
                    </div>
                  </div>
                  {m.description && (
                    <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)', marginTop: '4px' }}>
                      {m.description}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Calendars (project setup) */}
      <ProjectCalendars projectId={id} locale={locale} t={t} />

      {/* Phase Modal */}
      {phaseModal && (
        <PhaseModal
          phase={phaseModal}
          canSetProgress={can('PUT /projects/:projectId/phases/:phaseId completion_percentage')}
          locale={locale}
          t={t}
          projectId={id}
          onClose={() => setPhaseModal(null)}
          onSave={loadProject}
        />
      )}

      {/* Team Modal */}
      {teamModal && (
        <TeamModal
          locale={locale}
          t={t}
          employees={employees}
          loadError={lookupErrors.employees}
          onRetry={loadEmployees}
          totalCount={lookupCounts.employees}
          loadingMore={loadingLookup.employees}
          onLoadMore={() => loadMoreLookup('employees')}
          projectId={id}
          onClose={() => setTeamModal(false)}
          onSave={loadProject}
        />
      )}

      {/* Milestone Modal */}
      {milestoneModal && (
        <MilestoneModal
          milestone={milestoneModal}
          locale={locale}
          t={t}
          projectId={id}
          onClose={() => setMilestoneModal(null)}
          onSave={loadProject}
        />
      )}

      {/* Edit Project Modal */}
      {editModal && (
        <EditProjectModal
          project={project}
          locale={locale}
          t={t}
          clients={can('GET /clients') ? clients : null}
          managers={managers}
          lookupErrors={lookupErrors}
          onRetryLookups={loadEditLists}
          lookupCounts={lookupCounts}
          loadingLookup={loadingLookup}
          loadMoreLookup={loadMoreLookup}
          onClose={() => setEditModal(false)}
          onSave={loadProject}
        />
      )}
    </div>
  );
}

// B4: the client change only autofills EMPTY address/city fields. A value an
// existing project already carries or one the user typed is never replaced.
export function clientAddressAutofill(current, selectedClient) {
  const next = {};
  if (selectedClient) {
    if (!current.address && selectedClient.address) next.address = selectedClient.address;
    if (!current.city && selectedClient.city) next.city = selectedClient.city;
  }
  return next;
}

// A value the user may not change here, with the reason under it.
function FixedValue({ value, reason }) {
  return <><p style={{ margin: 0 }}>{value}</p><p className="form-hint">{reason}</p></>;
}

function EditProjectModal({ project, locale, t, onClose, onSave, clients, managers, lookupErrors, onRetryLookups, lookupCounts, loadingLookup, loadMoreLookup }) {
  // The API leaves the money out for roles that may not see it; sending it back would overwrite it with zero.
  const hasMoney = project.contract_value !== undefined && project.budget !== undefined;
  const [form, setForm] = useState({
    name_en: project.name_en || '', name_ar: project.name_ar || '',
    address: project.address || '', city: project.city || '',
    project_type: project.project_type || 'residential',
    client_id: project.client_id || '', project_manager_id: project.project_manager_id || '',
    contract_value: project.contract_value || 0, budget: project.budget || 0,
    start_date: project.start_date ? project.start_date.slice(0, 10) : '',
    expected_completion: project.expected_completion ? project.expected_completion.slice(0, 10) : '',
    status: project.status || 'planning',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const currentClient = localizedName(project, locale, ['client_name']) || '—';
  const currentManager = localizedName(project, locale, ['project_manager_name']) || '—';

  const handleChange = (field, value) => {
    setForm(f => {
      const next = { ...f, [field]: value };
      if (field === 'client_id' && value) {
        const selectedClient = (clients || []).find(c => c.id === Number(value));
        Object.assign(next, clientAddressAutofill(next, selectedClient));
      }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = {
        ...form,
        contract_value: hasMoney ? Number(form.contract_value) || 0 : undefined,
        budget: hasMoney ? Number(form.budget) || 0 : undefined,
        client_id: form.client_id ? Number(form.client_id) : null,
        project_manager_id: form.project_manager_id ? Number(form.project_manager_id) : null,
        start_date: form.start_date || null,
        expected_completion: form.expected_completion || null,
      };
      const res = await fetchApi(`${API_URL}/projects/${project.id}`, { method: 'PUT', body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || 'Save failed'); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('projects.system.editProject')}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.englishName')}</label>
                  <input className="form-input" value={form.name_en} onChange={e => handleChange('name_en', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label">الاسم العربي *</label>
                  <input className="form-input" value={form.name_ar} onChange={e => handleChange('name_ar', e.target.value)} required />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.address')}</label>
                  <input className="form-input" value={form.address} onChange={e => handleChange('address', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.city')}</label>
                  <input className="form-input" value={form.city} onChange={e => handleChange('city', e.target.value)} />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.projectType')}</label>
                  <select className="form-select" value={form.project_type} onChange={e => handleChange('project_type', e.target.value)}>
                    {ALL_TYPES.map(tp => (
                      <option key={tp} value={tp}>{TYPE_LABELS[locale]?.[tp] || tp}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('projects.operations.fields.status')}</label>
                  <select className="form-select" value={form.status} onChange={e => handleChange('status', e.target.value)}>
                    {ALL_STATUSES.map(s => (
                      <option key={s} value={s}>{STATUS_LABELS[locale]?.[s] || s}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.client')}</label>
                  {clients ? <select className="form-select" value={form.client_id} onChange={e => handleChange('client_id', e.target.value)}>
                    <option value="">-- {t('projects.system.selectClient')} --</option>
                    {project.client_id && !clients.some(c => c.id === project.client_id) && <option value={project.client_id}>{currentClient}</option>}
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>{localizedName(c, locale)} ({c.code})</option>
                    ))}
                  </select> : <FixedValue value={currentClient} reason={t('projects.system.clientFixed')} />}
                  {clients && <LoadMore loadedCount={clients.length} totalCount={lookupCounts.clients} loading={loadingLookup.clients} onLoadMore={() => loadMoreLookup('clients')} t={t} />}
                  {lookupErrors.clients && <ErrorState message={errorMessage(lookupErrors.clients, t)} onRetry={onRetryLookups} />}
                </div>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.projectManager')}</label>
                  <select className="form-select" value={form.project_manager_id} onChange={e => handleChange('project_manager_id', e.target.value)}>
                    <option value="">-- {t('projects.system.selectPm')} --</option>
                    {project.project_manager_id && !managers.some(m => m.id === project.project_manager_id) && <option value={project.project_manager_id}>{currentManager}</option>}
                    {managers.map(m => (
                      <option key={m.id} value={m.id}>{localizedName(m, locale)}{m.designation ? ` — ${m.designation}` : ''}</option>
                    ))}
                  </select>
                  <LoadMore loadedCount={managers.length} totalCount={lookupCounts.managers} loading={loadingLookup.managers} onLoadMore={() => loadMoreLookup('managers')} t={t} />
                  {lookupErrors.managers && <ErrorState message={errorMessage(lookupErrors.managers, t)} onRetry={onRetryLookups} />}
                </div>
              </div>

              {hasMoney && <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.contractValue')}  {t('projects.system.egp')}</label>
                  <input className="form-input" type="number" min="0" value={form.contract_value} onChange={e => handleChange('contract_value', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.budget')}  {t('projects.system.egp')}</label>
                  <input className="form-input" type="number" min="0" value={form.budget} onChange={e => handleChange('budget', e.target.value)} />
                </div>
              </div>}

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.startDate')}</label>
                  <input className="form-input" type="date" value={form.start_date} onChange={e => handleChange('start_date', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.expectedCompletion')}</label>
                  <input className="form-input" type="date" value={form.expected_completion} onChange={e => handleChange('expected_completion', e.target.value)} />
                </div>
              </div>

              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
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

// Value for <input type="date"> from a stored date (the API may answer with a full timestamp).
const toDateInput = (value) => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  const pad = (part) => String(part).padStart(2, '0');
  return Number.isNaN(date.getTime()) ? '' : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

export function PhaseModal({ phase, canSetProgress = false, locale, t, projectId, onClose, onSave }) {
  const isEdit = !!phase && !!phase.id;
  const [form, setForm] = useState({
    name_en: phase?.name_en || '',
    name_ar: phase?.name_ar || '',
    status: phase?.status || 'planning',
    completion_percentage: phase?.completion_percentage || 0,
    start_date: toDateInput(phase?.start_date),
    end_date: toDateInput(phase?.end_date),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = isEdit
        ? `${API_URL}/projects/${projectId}/phases/${phase.id}`
        : `${API_URL}/projects/${projectId}/phases`;
      const method = isEdit ? 'PUT' : 'POST';
      const body = { name_en: form.name_en, name_ar: form.name_ar, start_date: form.start_date || null, end_date: form.end_date || null };
      if (isEdit) {
        body.status = form.status;
        // Sending progress at all is a manual override (its own permission), so only a changed value goes.
        const completion = Number(form.completion_percentage) || 0;
        if (completion !== (Number(phase.completion_percentage) || 0)) body.completion_percentage = completion;
      }
      const res = await fetchApi(url, { method, body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || 'Save failed'); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit ? (t('projects.system.editPhase')) : (t('projects.system.addPhase'))}
          </h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.englishName')}</label>
                  <input className="form-input" value={form.name_en} onChange={e => handleChange('name_en', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label">الاسم العربي *</label>
                  <input className="form-input" value={form.name_ar} onChange={e => handleChange('name_ar', e.target.value)} required />
                </div>
              </div>

              {isEdit && (
                <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                  <div className="form-group">
                    <label className="form-label">{t('projects.operations.fields.status')}</label>
                    <select className="form-select" value={form.status} onChange={e => handleChange('status', e.target.value)}>
                      {ALL_PHASE_STATUSES.map(s => (
                        <option key={s} value={s}>{PHASE_STATUS_LABELS[locale]?.[s] || s}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{t('projects.system.completion')}</label>
                    <input className="form-input" type="number" min="0" max="100" disabled={!canSetProgress} value={form.completion_percentage} onChange={e => handleChange('completion_percentage', e.target.value)} />
                  </div>
                </div>
              )}

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.startDate')}</label>
                  <input className="form-input" type="date" value={form.start_date} onChange={e => handleChange('start_date', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.expectedCompletion')}</label>
                  <input className="form-input" type="date" value={form.end_date} onChange={e => handleChange('end_date', e.target.value)} />
                </div>
              </div>

              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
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

function TeamModal({ locale, t, employees, loadError, onRetry, totalCount, loadingMore, onLoadMore, projectId, onClose, onSave }) {
  const [form, setForm] = useState({ employee_id: '', role: 'project_manager' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const body = { employee_id: Number(form.employee_id), role: form.role };
      const res = await fetchApi(`${API_URL}/projects/${projectId}/team`, { method: 'POST', body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || 'Failed to add member'); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">{t('projects.system.addTeamMember')}</h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="form-group">
                <label className="form-label">{t('projects.system.employee')}</label>
                <select className="form-select" value={form.employee_id} onChange={e => handleChange('employee_id', e.target.value)} required>
                  <option value="">-- {t('projects.system.selectEmployee')} --</option>
                  {employees.map(emp => {
                    const nm = localizedName(emp, locale);
                    return (
                      <option key={emp.id} value={emp.id}>
                        {nm}{emp.designation ? ` — ${emp.designation}` : ''}
                      </option>
                    );
                  })}
                </select>
                <LoadMore loadedCount={employees.length} totalCount={totalCount} loading={loadingMore} onLoadMore={onLoadMore} t={t} />
                {loadError && <ErrorState message={errorMessage(loadError, t)} onRetry={onRetry} />}
              </div>
              <div className="form-group">
                <label className="form-label">{t('projects.system.role')}</label>
                <select className="form-select" value={form.role} onChange={e => handleChange('role', e.target.value)}>
                  {ALL_TEAM_ROLES.map(r => (
                    <option key={r} value={r}>{TEAM_ROLES[locale]?.[r] || r}</option>
                  ))}
                </select>
              </div>

              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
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

export function MilestoneModal({ milestone, locale, t, projectId, onClose, onSave }) {
  const isEdit = !!milestone && !!milestone.id;
  const [form, setForm] = useState({
    title_en: milestone?.title_en || '',
    title_ar: milestone?.title_ar || '',
    target_date: toDateInput(milestone?.target_date),
    achieved_date: toDateInput(milestone?.achieved_date),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleChange = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = isEdit
        ? `${API_URL}/projects/${projectId}/milestones/${milestone.id}`
        : `${API_URL}/projects/${projectId}/milestones`;
      const method = isEdit ? 'PUT' : 'POST';
      const body = { ...form };
      // Clearing the date of a stored milestone has to say so; a new one simply has none.
      if (!form.achieved_date) { if (isEdit) body.achieved_date = null; else delete body.achieved_date; }
      const res = await fetchApi(url, { method, body: JSON.stringify(body) });
      if (res.success) { onSave(); onClose(); }
      else { setError(res.error || 'Save failed'); }
    } catch (e) { setError(e); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">
            {isEdit ? (t('projects.system.editMilestone')) : (t('projects.system.addMilestone'))}
          </h3>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.englishTitle')}</label>
                  <input className="form-input" value={form.title_en} onChange={e => handleChange('title_en', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label">العنوان العربي *</label>
                  <input className="form-input" value={form.title_ar} onChange={e => handleChange('title_ar', e.target.value)} required />
                </div>
              </div>

              <div className="responsive-grid responsive-grid--two" style={{ gap: '16px' }}>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.targetDate')} *</label>
                  <input className="form-input" type="date" value={form.target_date} onChange={e => handleChange('target_date', e.target.value)} required />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('projects.system.achievedDate')}</label>
                  <input className="form-input" type="date" value={form.achieved_date} onChange={e => handleChange('achieved_date', e.target.value)} />
                </div>
              </div>

              {error && <div className="alert alert-danger">{errorMessage(error, t)}</div>}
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

export default ProjectDetail;
