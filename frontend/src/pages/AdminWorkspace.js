import { translateEnum } from '../i18n/enums';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import FormActions from '../components/common/FormActions';
import FormField from '../components/common/FormField';
import LoadMore from '../components/common/LoadMore';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { ChecklistField, LOOKUPS, LookupField, PolicyTargetField, RecipeLinesField, recipeLinesComplete, recipeLinesFrom, recipeLinesPayload } from './admin/AdminFields';
import { policyOf, replenishmentCell } from './admin/replenishment';
import { useManagedForm } from '../hooks/useManagedForm';
import { useApiClient } from '../hooks/useApiClient';
import { useLocale } from '../hooks/useLocale';
import { ApiError, apiUrl, parseTotalCount } from '../services/apiClient';
import { authService } from '../services/api';
import { can, grantsKnown } from '../utils/access';
import { portalFamilyOf } from '../utils/portalFamily';
import { UserAccessDialog } from '../components/access/ProjectAccess';
import { CANONICAL_ROLES, isProjectStaff, roleMatches, selectableRoles } from '../utils/roles';

const approvalActions = ['issue_purchase_order', 'issue_client_invoice', 'record_payment', 'approve_payment_certificate', 'release_retention', 'void_financial_record', 'approve_supplier_invoice'];
const field = (name, type = 'text', required = false, options) => ({ name, type, required, options });
// The number of another record, chosen by name from its list (see LOOKUPS).
const lookup = (name, source, required = false) => ({ name, type: 'lookup', required, source });
// The write routes refuse unknown fields: createOnly is rejected by the update route, editOnly by the create route.
const createOnly = item => ({ ...item, createOnly: true });
// Fields whose update route accepts an empty value, so emptying them on an edit is saved.
const clearable = (names, fields) => fields.map(item => (names.includes(item.name) ? { ...item, clearable: true } : item));
// Limits the API sets on a value, checked before it is sent; the hint says them (admin.hints.<field>).
const limited = (item, rule) => ({ ...item, rule });
const percent = name => limited(field(name, 'number'), { min: 0, max: 100 });
const editOnly = item => ({ ...item, editOnly: true });

// `module` is the policy module the area's API is judged under. `roles` are the roles named for the area (either
// generation of keys). `manage` opens an area whose API is limited by grants alone to every other role holding one of
// those actions; `openWith` is an action that opens the area without its 'view'.
// Areas without `manage` have an API that also requires one of the listed roles.
export const ADMIN_AREAS = {
  organizations: {
    title: 'organizations', module: 'organizations', roles: ['owner', 'admin', 'owner_ceo', 'coo'],
    list: '/organizations', create: '/organizations', update: id => `/organizations/${id}`, deactivate: id => `/organizations/${id}/deactivate`, deactivateMethod: 'POST',
    fields: clearable(['contact_person', 'email', 'phone', 'city'], [createOnly(field('code', 'text', true)), createOnly(field('org_type', 'select', true, ['client', 'supplier', 'subcontractor', 'consultant', 'other'])), field('name_en', 'text', true), field('name_ar', 'text', true), field('contact_person'), field('email', 'email'), field('phone'), field('city')]),
    columns: ['code', 'name_en', 'org_type', 'status'],
  },
  company: {
    title: 'company', module: 'organizations', roles: ['owner', 'admin', 'owner_ceo', 'coo', 'finance_manager', 'accountant_ap'],
    openWith: 'view_bank_accounts',
    // Company details, departments and bank accounts have their own screen (pages/CompanyRecords.js).
    link: '/company', fields: [], columns: [],
  },
  users: {
    title: 'users', module: 'users', roles: ['owner', 'admin', 'owner_ceo', 'coo'], list: '/users', create: '/auth/register', createModule: 'auth', update: id => `/users/${id}`, deactivate: id => `/users/${id}`, deactivateMethod: 'DELETE', deactivateAction: 'delete',
    resetPassword: id => `/users/${id}/reset-password`,
    fields: [field('name', 'text', true), createOnly(field('email', 'email', true)), createOnly(field('password', 'password', true)), field('role', 'select', true, CANONICAL_ROLES), field('department'), createOnly(field('all_projects', 'checkbox')), createOnly(field('project_ids', 'checklist')), editOnly(field('is_active', 'checkbox'))],
    projectAccess: true,
    columns: ['name', 'email', 'role', 'is_active'],
  },
  delegations: {
    title: 'delegations', module: 'delegations', roles: ['owner', 'admin', 'owner_ceo', 'coo'], list: '/delegations', create: '/delegations', deactivate: id => `/delegations/${id}/deactivate`, deactivateMethod: 'POST',
    fields: [lookup('delegate_user_id', 'user', true), field('module_scope', 'select', true, ['*', 'approvals']), field('max_amount', 'number'), field('valid_from', 'date'), field('valid_to', 'date', true), field('notes', 'textarea')],
    columns: ['delegate_from_name', 'delegate_name', 'module_scope', 'valid_to', 'is_active'],
  },
  'approval-limits': {
    title: 'approvalLimits', module: 'approval-limits', roles: ['owner', 'admin'], list: '/approval-limits', update: () => '/approval-limits', updateMethod: 'PUT',
    fields: [field('role', 'select', true, CANONICAL_ROLES), field('action', 'select', true, approvalActions), field('max_amount', 'number', true), field('currency', 'text', true), field('enabled', 'checkbox')],
    columns: ['role', 'action', 'max_amount', 'currency', 'enabled'],
  },
  'inventory-documents': {
    title: 'inventoryDocuments', module: 'inventory', roles: ['owner', 'admin', 'storekeeper', 'site_supervisor'], manage: ['create', 'edit', 'approve', 'void'],
    // The documents have their own screen; the area stays for its access rule and its place among the areas.
    link: '/inventory/documents', fields: [], columns: [],
  },
  variations: {
    title: 'variations', module: 'commercial', roles: ['owner', 'admin', 'project_manager', 'engineer'], manage: ['create', 'edit', 'approve'],
    list: params => `/commercial/variations/${encodeURIComponent(params.get('project_id') || '')}`, create: '/commercial/variations', update: id => `/commercial/variations/${id}`,
    fields: clearable(['description', 'time_impact_days', 'recommended_amount'], [createOnly(lookup('project_id', 'project', true)), field('title', 'text', true), field('description', 'textarea'), field('cause', 'select', false, ['client_instruction', 'design_change', 'site_condition', 'regulatory', 'omission', 'contractor_request', 'force_majeure', 'other']), field('responsibility', 'select', false, ['client', 'contractor', 'third_party', 'shared']), field('time_impact_days', 'number'), editOnly(field('recommended_amount', 'number'))]),
    columns: ['variation_number', 'title', 'status', 'recommended_amount', 'created_at'], projectScoped: true,
  },
  sla: {
    title: 'sla', module: 'handover', roles: ['owner', 'admin', 'project_manager', 'consultant', 'client'], manage: ['view'],
    list: '/handover/claims', detail: row => `/handover/claims/${row.id}/sla`, fields: [], columns: ['claim_number', 'title', 'status', 'sla_days', 'due_date'], projectScoped: true,
  },
  webhooks: {
    title: 'webhooks', module: 'v1', roles: ['owner', 'admin'], list: '/v1/webhooks', create: '/v1/webhooks', update: id => `/v1/webhooks/${id}`, deactivate: id => `/v1/webhooks/${id}`, deactivateMethod: 'DELETE', rotate: id => `/v1/webhooks/${id}/rotate-secret`,
    fields: [field('url', 'url', true), field('events', 'checklist', true), field('project_ids', 'checklist'), field('description', 'textarea')], columns: ['id', 'url', 'events', 'is_active'], secretOnce: true,
  },
  'api-tokens': {
    title: 'apiTokens', module: 'agent', roles: ['owner', 'admin'], list: '/agent/tokens', create: '/agent/tokens', deactivate: id => `/agent/tokens/${id}/revoke`, deactivateMethod: 'POST',
    fields: [field('name', 'text', true), field('scopes_text', 'textarea', true), field('expires_in_days', 'number', true)], columns: ['name', 'token_prefix', 'scopes', 'expires_at', 'revoked_at'], secretOnce: true, tokenOnce: true,
  },
  numbering: {
    title: 'numbering', module: 'docs', roles: ['owner', 'admin', 'project_manager'], manage: ['edit'],
    list: params => `/docs/numbering/${encodeURIComponent(params.get('project_id') || '')}`, update: (_id, params) => `/docs/numbering/${encodeURIComponent(params.get('project_id') || '')}`, updateMethod: 'PUT', single: true,
    fields: [limited(field('doc_prefix'), { maxLength: 30 }), field('include_discipline', 'checkbox'), field('include_type', 'checkbox'), limited(field('seq_pad', 'number'), { integer: true, min: 1, max: 10 }), limited(field('rev_prefix'), { maxLength: 5 })], columns: ['doc_prefix', 'include_discipline', 'include_type', 'seq_pad', 'rev_prefix'], projectScoped: true,
  },
  replenishment: {
    title: 'replenishment', module: 'materials', roles: ['owner', 'admin', 'storekeeper', 'purchasing_mgr'], manage: ['edit', 'approve'], list: params => `/materials/replenishment/${params.get('view') === 'alerts' ? 'alerts' : 'policies'}`, create: '/materials/replenishment/policies', createMethod: 'PUT', update: () => '/materials/replenishment/policies', updateMethod: 'PUT', deactivate: () => '/materials/replenishment/policies', deactivateMethod: 'DELETE', sweep: '/materials/replenishment/sweep',
    fields: [field('scope', 'select', true, ['default', 'material', 'category']), field('ref', 'policyTarget'), field('mode', 'select', true, ['alert_only', 'auto_draft_pr', 'auto_draft_po', 'auto_issue_po'])], columns: ['rule_key', 'rule_value', 'is_active', 'updated_at'], alertColumns: ['material_id', 'alert_type', 'status', 'created_at'],
  },
  'materials-recipes': {
    title: 'materialsRecipes', module: 'materials', roles: ['owner', 'admin', 'storekeeper', 'purchasing_mgr', 'project_manager'], manage: ['create', 'edit'],
    list: '/materials/recipes', create: '/materials/recipes', update: id => `/materials/recipes/${id}`,
    fields: clearable(['boq_item_id', 'activity_type', 'code', 'name_en', 'name_ar', 'output_description', 'output_unit', 'notes'], [createOnly(lookup('project_id', 'project')), lookup('boq_item_id', 'boqItem'), field('activity_type', 'select', false, ['concrete_pour', 'blockwork', 'plastering', 'steel_fixing', 'formwork', 'finishing', 'earthworks', 'other']), field('code'), field('name', 'text', true), field('name_en'), field('name_ar'), field('output_description'), field('output_unit'), field('notes', 'textarea'), editOnly(field('is_active', 'checkbox')), field('lines', 'recipeLines')]),
    columns: ['code', 'name', 'activity_type', 'output_unit', 'is_active'], projectScoped: true,
  },
  maintenance: {
    title: 'maintenance', module: 'maintenance', roles: ['owner', 'admin', 'project_manager', 'site_engineer'], manage: ['create', 'edit'],
    list: '/maintenance', create: '/maintenance', update: id => `/maintenance/${id}`,
    fields: clearable(['description', 'maintenance_type', 'next_due_date', 'interval_value', 'interval_unit', 'estimated_hours', 'estimated_cost', 'assigned_tech', 'actual_hours', 'actual_cost', 'completion_date', 'completion_notes'], [createOnly(lookup('project_id', 'project', true)), createOnly(lookup('asset_id', 'asset', true)), field('title', 'text', true), field('description', 'textarea'), field('maintenance_type'), field('priority'), field('scheduled_date', 'date', true), field('next_due_date', 'date'), limited(field('interval_value', 'number'), { integer: true, min: 1 }), field('interval_unit'), field('estimated_hours', 'number'), field('estimated_cost', 'number'), field('assigned_tech'), editOnly(field('status', 'select', false, ['scheduled', 'in_progress', 'completed', 'overdue', 'cancelled'])), editOnly(field('actual_hours', 'number')), editOnly(field('actual_cost', 'number')), editOnly(field('completion_date', 'date')), editOnly(field('completion_notes', 'textarea'))]),
    columns: ['title', 'asset_name', 'status', 'scheduled_date', 'next_due_date'], projectScoped: true,
  },
  'cost-codes': {
    title: 'costCodes', module: 'costing', roles: ['owner', 'admin'],
    list: '/costing/codes', create: '/costing/codes', update: id => `/costing/codes/${id}`,
    fields: clearable(['name_en', 'name_ar', 'parent_id'], [field('code', 'text', true), field('name', 'text', true), field('name_en'), field('name_ar'), lookup('parent_id', 'costCode'), field('level', 'number'), field('type', 'select', false, ['material', 'labour', 'equipment', 'subcontract', 'overhead', 'other'])]),
    columns: ['code', 'name', 'type', 'level'],
  },
  'commercial-contracts': {
    title: 'commercialContracts', module: 'commercial', roles: ['owner', 'admin', 'project_manager', 'engineer'], manage: ['create', 'edit'],
    list: params => `/commercial/contracts/${encodeURIComponent(params.get('project_id') || '')}`,
    create: '/commercial/contracts', update: id => `/commercial/contracts/${id}`,
    fields: clearable(['title', 'advance_amount', 'end_date', 'notes'], [createOnly(lookup('project_id', 'project', true)), createOnly(lookup('client_id', 'client')), field('title', 'text'), createOnly(field('original_value', 'number', true)), { ...percent('retention_percent'), emptyIsZero: true }, { ...percent('advance_percent'), emptyIsZero: true }, field('advance_amount', 'number'), createOnly(field('contract_date', 'date')), createOnly(field('start_date', 'date')), field('end_date', 'date'), editOnly(field('status', 'select', false, ['active', 'closed', 'terminated'])), field('notes', 'textarea')]),
    columns: ['contract_number', 'title', 'original_value', 'retention_percent', 'status'], projectScoped: true,
  },
  'subcontractor-contracts': {
    title: 'subcontractorContracts', module: 'subcontractors', roles: ['owner', 'admin', 'project_manager', 'engineer'], manage: ['create', 'edit'],
    list: params => `/subcontractors/contracts/${encodeURIComponent(params.get('project_id') || '')}`,
    create: '/subcontractors/contracts',
    fields: [lookup('project_id', 'project', true), lookup('subcontractor_id', 'subcontractor', true), lookup('boq_item_id', 'boqItem'), field('scope', 'textarea'), field('contract_value', 'number'), field('start_date', 'date'), field('end_date', 'date'), percent('retention_percent'), percent('advance_percent'), field('advance_amount', 'number')],
    columns: ['contract_number', 'sub_name', 'contract_value', 'status', 'retention_percent'], projectScoped: true,
  },
  'subcontractor-verifications': {
    title: 'subcontractorVerifications', module: 'subcontractors', roles: ['owner', 'admin', 'project_manager', 'engineer'], manage: ['create', 'edit', 'approve'],
    list: '/subcontractors/verifications', create: '/subcontractors/verifications', update: id => `/subcontractors/verifications/${id}`,
    // The update route records the decision only.
    fields: [...[lookup('sub_contract_id', 'subcontract', true), lookup('boq_item_id', 'boqItem', true), field('period_from', 'date', true), field('period_to', 'date', true), field('quantity_claimed', 'number'), field('quantity_verified', 'number'), field('notes', 'textarea')].map(createOnly), editOnly(field('status', 'select', false, ['approved', 'rejected']))],
    columns: ['contract_number', 'period_from', 'period_to', 'quantity_verified', 'status'], projectScoped: true,
  },
  'notification-rules': {
    title: 'notificationRules', module: 'notifications', roles: ['owner', 'admin'],
    list: '/notifications/rules', fields: [], columns: ['rule_type', 'key', 'label', 'roles'], note: true,
  },
  'roles-matrix': {
    title: 'rolesMatrix', module: 'users', roles: ['owner', 'admin'],
    list: '/users/preview/matrix', fields: [], columns: ['role', 'role_name', 'module', 'action'],
  },
  'workflow-templates': {
    title: 'workflowTemplates', module: 'approvals', roles: ['owner', 'admin'],
    list: '/workflow-templates', fields: [], columns: ['key', 'name', 'entity_type_scope', 'step_count', 'is_active'],
    stepsDetail: true, toggleActive: true,
  },
};

async function parseResponse(response) {
  let body;
  try { body = await response.json(); } catch { body = {}; }
  if (!response.ok) {
    const error = body.error && typeof body.error === 'object' ? body.error : {};
    throw new ApiError({
      status: response.status,
      code: body.error_code || error.error_code || error.code,
      message: typeof body.error === 'string' ? body.error : error.message,
      params: body.error_params || error.error_params,
      data: body,
    });
  }
  return { body, totalCount: parseTotalCount(response.headers) };
}

// A new record starts in the project the screen is on.
function emptyValues(config, projectId = '') {
  return Object.fromEntries(config.fields.map(item => [item.name, item.type === 'checkbox' ? false : item.name === 'project_id' ? projectId : '']));
}

// These lists live under one project; without one there is nothing to ask for.
const NEEDS_PROJECT = ['variations', 'sla', 'numbering', 'commercial-contracts', 'subcontractor-contracts'];
// Only what was removed for good: a line taken out and entered again keeps its record.
const removedLines = (before = [], after = []) => before.filter(line => !after.some(kept => String(kept.material_id) === String(line.material_id)));

const valuesOf = (config, row) => Object.fromEntries((config?.fields || []).map(item => [item.name, item.type === 'recipeLines' ? recipeLinesFrom(row[item.name]) : row[item.name] ?? '']));

export function canAccessAdminArea(user, area) {
  const config = ADMIN_AREAS[area];
  if (!config || !user || portalFamilyOf(user.role)) return false;
  // Sessions stored before the API returned module lists or grants keep the role check; the API decides.
  const hasModules = Array.isArray(user.policy_modules) || Array.isArray(user.module_permissions);
  if ((hasModules || grantsKnown(user)) && !can(user, config.module, 'view')
    && !(config.openWith && can(user, config.module, config.openWith))) return false;
  return roleMatches(user.role, config.roles)
    || Boolean(config.manage && grantsKnown(user) && config.manage.some(action => can(user, config.module, action)));
}

// The CEO and COO edit users but hold no users.delete grant: they are not offered a button the API refuses.
function mayDeactivate(user, config) {
  const grants = user?.policy_permissions;
  return !config.deactivateAction || !Array.isArray(grants) || grants.some(grant =>
    (grant.module === '*' || grant.module === config.module) && (grant.action === '*' || grant.action === config.deactivateAction));
}

export const permittedAdminAreas = user => Object.keys(ADMIN_AREAS).filter(area => canAccessAdminArea(user, area));

export default function AdminWorkspace() {
  const { area } = useParams();
  const config = ADMIN_AREAS[area];
  const { t, dir, locale } = useLocale();
  const user = useMemo(() => authService.getCurrentUser(), []);
  const request = useApiClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [totalCount, setTotalCount] = useState(null);
  const paging = useRef({ offset: 0, total: null });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState('');
  const [availableRoles, setAvailableRoles] = useState([]);
  const [oneTimeSecret, setOneTimeSecret] = useState('');
  const [slaDetails, setSlaDetails] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [accessTarget, setAccessTarget] = useState(null);
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [stepTemplate, setStepTemplate] = useState(null);
  const [stepEdits, setStepEdits] = useState({});
  const scopedProjectId = new URLSearchParams(location.search).get('project_id') || '';
  const pageSize = 200;

  const refresh = useCallback(async ({ append = false } = {}) => {
    if (!config || config.link || !canAccessAdminArea(user, area)) return;
    setLoading(true); setLoadError(null);
    const nextOffset = append ? paging.current.offset : 0;
    const params = new URLSearchParams(location.search);
    params.set('limit', String(pageSize)); params.set('offset', String(nextOffset));
    try {
      if (NEEDS_PROJECT.includes(area) && !params.get('project_id')) {
        setRows([]); setTotalCount(0); return;
      }
      const listPath = typeof config.list === 'function' ? config.list(params) : config.list;
      const { body, totalCount: count } = await parseResponse(await request(apiUrl(`${listPath}?${params}`)));
      if (area === 'users' || area === 'approval-limits' || area === 'workflow-templates') {
        const rolesResult = await parseResponse(await request(apiUrl('/users/preview/roles')));
        setAvailableRoles((rolesResult.body.data || []).map(role => role.key));
      }
      const data = body.data ?? body;
      let page = config.single ? (data ? [data] : []) : Array.isArray(data) ? data : data?.rows || [];
      // Limits are stored per role_key/action_key while the update takes role/action.
      if (area === 'approval-limits') page = page.map(row => row.role_key ? { ...row, id: `${row.role_key}:${row.action_key}`, role: row.role_key, action: row.action_key } : row);
      setRows(previous => append ? [...previous, ...page] : page);
      paging.current.offset = nextOffset + page.length;
      paging.current.total = count ?? (append ? paging.current.total : page.length);
      setTotalCount(paging.current.total);
    } catch (error) {
      if (error.name !== 'AbortError') setLoadError(error);
    } finally { setLoading(false); }
  }, [area, config, location.search, request, user]);

  useEffect(() => { paging.current = { offset: 0, total: null }; setRows([]); refresh(); }, [refresh]);
  useEffect(() => { setOneTimeSecret(''); setSlaDetails(null); setStepTemplate(null); setStepEdits({}); setResetTarget(null); setAccessTarget(null); setTemporaryPassword(''); }, [area]);

  const save = useCallback(async values => {
    const payload = { ...values };
    if ('scopes_text' in payload) {
      payload.scopes = payload.scopes_text.split(',').map(item => item.trim()).filter(Boolean);
      delete payload.scopes_text;
    }
    if (area === 'materials-recipes') {
      if (!recipeLinesComplete(payload.lines || [])) throw Object.assign(new Error('incomplete lines'), { translationKey: 'admin.lookup.linesIncomplete' });
      payload.lines = recipeLinesPayload(payload.lines || []);
      if (!payload.lines.length) delete payload.lines;
    }
    if (area === 'replenishment') {
      if (payload.scope === 'default') delete payload.ref;
      // The update replaces the whole rule: what this form does not show goes back as it was.
      const stored = editing ? policyOf(editing).rule : {};
      ['authority_ceiling', 'target_max_stock', 'enabled'].forEach(key => { if (stored[key] !== undefined) payload[key] = stored[key]; });
    }
    // An emptied list lifts the limit to certain projects; an untouched one is not sent.
    if (area === 'webhooks' && !payload.project_ids?.length) {
      if (editing?.project_ids?.length) payload.project_ids = null; else delete payload.project_ids;
    }
    // A portal account gets its project together with its organization, in Project access.
    if (area === 'users' && !editing) {
      const portal = portalFamilyOf(payload.role);
      if (portal || payload.all_projects || !payload.project_ids?.length) delete payload.project_ids;
      if (portal) delete payload.all_projects;
    }
    config.fields.forEach(item => {
      if (['number', 'lookup'].includes(item.type) && payload[item.name] !== '') payload[item.name] = Number(payload[item.name]);
      if (item.type === 'checkbox' && item.name in payload) payload[item.name] = Boolean(payload[item.name]);
      if (payload[item.name] === '') {
        // Emptying a stored value clears it: '' for words, null for everything else.
        const stored = editing?.[item.name];
        if (item.emptyIsZero && editing) { if (stored !== undefined && stored !== null) payload[item.name] = 0; else delete payload[item.name]; }
        else if (item.clearable && stored !== undefined && stored !== null && stored !== '') payload[item.name] = ['text', 'textarea', 'email'].includes(item.type) ? '' : null;
        else if (item.required) payload[item.name] = null;
        else delete payload[item.name];
      }
    });
    config.fields.forEach(item => { if (editing ? item.createOnly : item.editOnly) delete payload[item.name]; });
    // 'overdue' is set by the system; the update route does not accept it back.
    if (area === 'maintenance' && payload.status === 'overdue') delete payload.status;
    const params = new URLSearchParams(location.search);
    const path = editing ? (typeof config.update === 'function' ? config.update(editing.id, params) : config.update) : (typeof config.create === 'function' ? config.create(params) : config.create);
    const method = editing ? (config.updateMethod || 'PUT') : (config.createMethod || 'POST');
    const { body } = await parseResponse(await request(apiUrl(path), { method, body: JSON.stringify(payload) }));
    if (config.secretOnce && (body.data?.secret || body.data?.token)) setOneTimeSecret(body.data.secret || body.data.token);
    // The update adds and changes lines; a line that was removed needs its own delete.
    for (const line of area === 'materials-recipes' && editing ? removedLines(editing.lines, payload.lines) : []) {
      await parseResponse(await request(apiUrl(`/materials/recipes/${editing.id}/lines/${line.id}`), { method: 'DELETE' }));
    }
    const noProject = area === 'users' && !editing && !payload.all_projects && !payload.project_ids;
    setNotice(noProject ? t('admin.users.noProjectYet') : body.message || t('admin.messages.saved'));
    setEditing(null);
    await refresh();
  }, [area, config, editing, location.search, refresh, request, t]);

  const initialFormValues = useMemo(() => editing ? valuesOf(config, editing) : emptyValues(config || { fields: [] }, scopedProjectId), [config, editing, scopedProjectId]);
  const validationRules = useMemo(() => Object.fromEntries(config?.fields?.map(item => [item.name, { ...item.rule, required: item.required && !(editing && item.createOnly) }]) || []), [config, editing]);
  const form = useManagedForm({ initialValues: initialFormValues, rules: validationRules, onSubmit: save });
  const resetForm = form.reset;

  useEffect(() => { resetForm(initialFormValues); }, [initialFormValues, resetForm]);

  const editRow = row => {
    if (area === 'replenishment') {
      const { scope, ref, rule } = policyOf(row);
      row = { ...row, scope, ref, mode: rule.mode || 'alert_only' };
    }
    setEditing(row);
  };

  const deactivate = async row => {
    try {
      const params = new URLSearchParams(location.search);
      const endpoint = typeof config.deactivate === 'function' ? config.deactivate(row.id, params) : config.deactivate;
      let query = '';
      if (config.deactivateMethod === 'DELETE' && area === 'replenishment') {
        const { scope, ref } = policyOf(row);
        query = `?scope=${encodeURIComponent(scope)}&ref=${encodeURIComponent(ref)}`;
      }
      await parseResponse(await request(apiUrl(`${endpoint}${query}`), { method: config.deactivateMethod || 'POST', body: '{}' }));
      setNotice(t('admin.messages.deactivated'));
      refresh();
    } catch (error) { setLoadError(error); }
  };

  const resetPassword = async event => {
    event.preventDefault();
    try {
      await parseResponse(await request(apiUrl(config.resetPassword(resetTarget.id)), { method: 'POST', body: JSON.stringify({ temporary_password: temporaryPassword }) }));
      setLoadError(null); setNotice(t('admin.messages.passwordReset'));
      setResetTarget(null); setTemporaryPassword('');
    } catch (error) { setLoadError(error); }
  };

  const showSla = async row => {
    try { const { body } = await parseResponse(await request(apiUrl(config.detail(row)))); setSlaDetails(body.data || body); }
    catch (error) { setLoadError(error); }
  };

  const showSteps = async row => {
    try {
      const { body } = await parseResponse(await request(apiUrl(`/workflow-templates/${row.id}`)));
      setStepTemplate(body.data || null); setStepEdits({});
    } catch (error) { setLoadError(error); }
  };

  const changeStepEdit = (stepId, key, value) => {
    setStepEdits(previous => ({ ...previous, [stepId]: { ...previous[stepId], [key]: value } }));
  };

  const saveStep = async step => {
    if (!stepTemplate) return;
    const edits = stepEdits[step.id] || {};
    const payload = {
      resolver_value: edits.resolver_value !== undefined ? edits.resolver_value : step.resolver_value,
      sla_hours: edits.sla_hours !== undefined && edits.sla_hours !== '' ? Number(edits.sla_hours) : (edits.sla_hours === '' ? null : step.sla_hours),
    };
    try {
      const { body } = await parseResponse(await request(apiUrl(`/workflow-templates/${stepTemplate.id}/steps/${step.id}`), { method: 'PUT', body: JSON.stringify(payload) }));
      setNotice(body.message || t('admin.messages.saved'));
      setStepTemplate(previous => ({ ...previous, steps: previous.steps.map(item => (item.id === step.id ? body.data || item : item)) }));
      setStepEdits(previous => ({ ...previous, [step.id]: {} }));
      refresh();
    } catch (error) { setLoadError(error); }
  };

  const toggleTemplate = async row => {
    try {
      await parseResponse(await request(apiUrl(`/workflow-templates/${row.id}`), { method: 'PUT', body: JSON.stringify({ is_active: row.is_active === false }) }));
      setNotice(t(row.is_active === false ? 'admin.messages.activated' : 'admin.messages.deactivated'));
      refresh();
    } catch (error) { setLoadError(error); }
  };

  const rotateSecret = async row => {
    try { const { body } = await parseResponse(await request(apiUrl(config.rotate(row.id)), { method: 'POST', body: '{}' })); setOneTimeSecret(body.data.secret); }
    catch (error) { setLoadError(error); }
  };

  const runSweep = async () => {
    try { await parseResponse(await request(apiUrl(config.sweep), { method: 'POST', body: '{}' })); setNotice(t('admin.messages.sweepComplete')); refresh(); }
    catch (error) { setLoadError(error); }
  };

  const paramsForView = new URLSearchParams(location.search);
  const showingAlerts = area === 'replenishment' && paramsForView.get('view') === 'alerts';
  const columns = (showingAlerts ? config?.alertColumns : config?.columns) || [];
  const cell = (row, key) => {
    const readable = area === 'replenishment' ? replenishmentCell(key, row, t, locale) : undefined;
    if (readable !== undefined) return readable;
    if (row[key] == null) return '—';
    if (['status', 'role'].includes(key)) return translateEnum(t, key, row[key]);
    return typeof row[key] === 'object' ? JSON.stringify(row[key]) : String(row[key]);
  };
  const hintOf = item => {
    if (item.type === 'password') return t('admin.users.passwordHint');
    if (item.name === 'scopes_text') return t('admin.apiTokens.scopesHint');
    if (item.name === 'retention_percent') return t(editing ? 'admin.hints.emptyIsZero' : 'admin.hints.emptyIsDefault');
    if (item.name === 'advance_percent') return t('admin.hints.emptyIsZero');
    return ['rev_prefix', 'interval_value'].includes(item.name) ? t(`admin.hints.${item.name}`) : undefined;
  };
  const formTitleKey = editing ? 'admin.actions.edit' : config?.create ? 'admin.actions.create' : 'admin.actions.edit';
  const applyProjectScope = projectId => {
    const params = new URLSearchParams(location.search);
    if (projectId) params.set('project_id', projectId); else params.delete('project_id');
    setEditing(null);
    navigate({ search: params.toString() ? `?${params.toString()}` : '' });
  };
  const changeField = (name, value) => {
    form.change(name, value);
    // What was chosen inside the previous project, or for the previous kind of policy, no longer applies.
    if (name === 'project_id') config.fields.filter(item => LOOKUPS[item.source]?.project).forEach(item => form.change(item.name, ''));
    // Head office opens every project unless the administrator chooses; site and project staff start with none.
    if (name === 'role' && area === 'users' && !editing) form.change('all_projects', Boolean(value) && !isProjectStaff(value) && !portalFamilyOf(value));
    if (name === 'scope' && area === 'replenishment') form.change('ref', '');
  };
  const choiceField = item => {
    const props = { id: `admin-${item.name}`, label: t(`admin.fields.${item.name}`), required: item.required, error: form.errors[item.name], value: form.values[item.name], onChange: value => changeField(item.name, value) };
    if (item.type === 'lookup') return <LookupField key={item.name} {...props} source={item.source} user={user} projectId={form.values.project_id ?? scopedProjectId} disabled={Boolean(editing && item.createOnly)} />;
    if (item.type === 'checklist') return <ChecklistField key={item.name} {...props} source={item.name} user={user} hint={item.name === 'project_ids' ? t(area === 'users' ? 'admin.users.projectsHint' : 'admin.lookup.allProjects') : undefined} />;
    if (item.type === 'policyTarget') return <PolicyTargetField key={item.name} {...props} scope={form.values.scope} user={user} disabled={Boolean(editing)} />;
    if (item.type === 'recipeLines') return <RecipeLinesField key={item.name} {...props} mayRemove={may('delete')} />;
    return null;
  };
  // Read-only holders of an area see its list without a form or an edit button their role cannot submit.
  const may = (action, module = config.module) => !grantsKnown(user) || can(user, module, action);
  const mayWrite = method => (method === 'POST' ? may('create', config.createModule) : may('edit'));
  if (!config) return <ErrorState message={t('admin.messages.unknownArea')} />;
  if (!canAccessAdminArea(user, area)) return <ErrorState message={t('admin.messages.permissionDenied')} />;
  if (config.link) return <Navigate to={config.link} replace />;

  return (
    <main className="page-container admin-workspace" dir={dir}>
      <header className="page-header"><h1>{t(`admin.${config.title}.title`)}</h1>
        <nav aria-label={t('admin.nav.areas')} className="admin-area-nav">
          {permittedAdminAreas(user).map(key => <button key={key} type="button" className="btn" aria-current={key === area ? 'page' : undefined} onClick={() => navigate(ADMIN_AREAS[key].link || `/admin/${key}`)}>{t(`admin.${ADMIN_AREAS[key].title}.title`)}</button>)}
        </nav>
      </header>
      {notice && <div role="status" className="alert alert-success">{notice}</div>}
      {config.note && <p className="admin-note">{t(`admin.${config.title}.note`)}</p>}
      {config.projectScoped && <div className="card admin-project-scope">
        <LookupField id="admin-project-scope-id" label={t('admin.fields.project_id')} source="project" user={user} value={scopedProjectId} onChange={applyProjectScope} />
      </div>}
      {area === 'replenishment' && <div className="admin-area-nav" aria-label={t('admin.replenishment.views')}>
        <button className="btn" type="button" onClick={() => navigate({ search: '?view=policies' })}>{t('admin.actions.policies')}</button>
        <button className="btn" type="button" onClick={() => navigate({ search: '?view=alerts' })}>{t('admin.actions.alerts')}</button>
      </div>}
      {oneTimeSecret && <div role="alert" className="alert alert-warning admin-secret"><strong>{t(config.tokenOnce ? 'admin.messages.tokenShownOnce' : 'admin.messages.secretShownOnce')}</strong><code>{oneTimeSecret}</code><button className="btn" type="button" onClick={() => setOneTimeSecret('')}>{t('common.close')}</button></div>}
      {slaDetails && <section className="card" role="dialog" aria-modal="true" aria-label={t('admin.sla.title')}><dl>{Object.entries(slaDetails).map(([key, value]) => <React.Fragment key={key}><dt>{t(`admin.fields.${key}`, key)}</dt><dd>{String(value ?? '—')}</dd></React.Fragment>)}</dl><button className="btn" type="button" onClick={() => setSlaDetails(null)}>{t('common.close')}</button></section>}
      {stepTemplate && <section className="card" role="dialog" aria-modal="true" aria-label={t('admin.workflowTemplates.stepsTitle')}>
        <h2>{stepTemplate.name || stepTemplate.key}</h2>
        <p className="admin-note">{t('admin.workflowTemplates.newInstancesNote')}</p>
        <div className="table-responsive"><table className="data-table"><thead><tr>
          <th>{t('admin.fields.step_key')}</th><th>{t('admin.fields.sort_order')}</th><th>{t('admin.fields.mode')}</th><th>{t('admin.fields.resolver_type')}</th><th>{t('admin.fields.resolver_value')}</th><th>{t('admin.fields.sla_hours')}</th><th>{t('common.actions')}</th>
        </tr></thead><tbody>
          {stepTemplate.steps.map(step => {
            const edits = stepEdits[step.id] || {};
            const resolverValue = edits.resolver_value !== undefined ? edits.resolver_value : (step.resolver_value ?? '');
            const slaValue = edits.sla_hours !== undefined ? edits.sla_hours : (step.sla_hours ?? '');
            const roleChoices = selectableRoles(availableRoles, [step.resolver_value]);
            return <tr key={step.id}>
              <td>{step.step_key}</td>
              <td>{step.sort_order}</td>
              <td>{step.mode}</td>
              <td>{step.resolver_type}</td>
              <td>{step.resolver_type === 'role'
                ? <select aria-label={t('admin.fields.resolver_value')} value={resolverValue} onChange={event => changeStepEdit(step.id, 'resolver_value', event.target.value)}>
                    <option value="">{t('common.select', 'Select')}</option>
                    {roleChoices.map(option => <option key={option} value={option}>{translateEnum(t, 'role', option)}</option>)}
                  </select>
                : <input aria-label={t('admin.fields.resolver_value')} value={resolverValue} onChange={event => changeStepEdit(step.id, 'resolver_value', event.target.value)} />}
              </td>
              <td><input aria-label={t('admin.fields.sla_hours')} type="number" min="0" value={slaValue} onChange={event => changeStepEdit(step.id, 'sla_hours', event.target.value)} /></td>
              <td>{may('edit') && <button type="button" className="btn btn-sm" onClick={() => saveStep(step)}>{t('common.save')}</button>}</td>
            </tr>;
          })}
        </tbody></table></div>
        <button className="btn" type="button" onClick={() => setStepTemplate(null)}>{t('common.close')}</button>
      </section>}
      {resetTarget && <form className="card" onSubmit={resetPassword}>
        <h2>{t('admin.users.resetTitle', { name: resetTarget.name })}</h2>
        <FormField id="admin-temporary-password" label={t('admin.fields.temporary_password')} hint={t('admin.users.resetHint')} type="text" dir="ltr" autoComplete="off" minLength={12} required value={temporaryPassword} onChange={event => setTemporaryPassword(event.target.value)} />
        <div className="form-actions"><button type="button" className="btn" onClick={() => { setResetTarget(null); setTemporaryPassword(''); }}>{t('common.cancel')}</button><button type="submit" className="btn btn-primary" disabled={temporaryPassword.length < 12}>{t('admin.actions.confirmReset')}</button></div>
      </form>}
      {config.fields.length > 0 && !showingAlerts && (editing ? config.update : config.create && mayWrite(config.createMethod || 'POST')) && <form onSubmit={async event => { if (await form.submit(event) && !editing) resetForm(initialFormValues); }} className="card admin-form">
        <h2>{t(formTitleKey)}</h2>
        {config.fields.filter(item => (editing ? item.type !== 'password' && !(area === 'users' && ['all_projects', 'project_ids'].includes(item.name)) : !item.editOnly))
          .filter(item => area !== 'users' || editing || !['all_projects', 'project_ids'].includes(item.name)
            || (form.values.role && !portalFamilyOf(form.values.role) && !(item.name === 'project_ids' && form.values.all_projects))).map(item => {
          const choice = choiceField(item);
          if (choice) return choice;
          const options = item.name === 'role' ? selectableRoles(availableRoles, area === 'approval-limits' ? rows.map(row => row.role) : [editing?.role]) : (item.options || []);
          return <FormField key={item.name} disabled={Boolean(editing && item.createOnly)} id={`admin-${item.name}`} label={t(`admin.fields.${item.name}`)} hint={hintOf(item)} minLength={item.type === 'password' ? 12 : undefined} autoComplete={item.type === 'password' ? 'new-password' : undefined} required={item.required} as={item.type === 'textarea' ? 'textarea' : item.type === 'select' ? 'select' : 'input'} type={item.type === 'checkbox' ? 'checkbox' : ['textarea', 'select'].includes(item.type) ? undefined : item.type} checked={item.type === 'checkbox' ? !!form.values[item.name] : undefined} value={item.type === 'checkbox' ? undefined : form.values[item.name]} error={form.errors[item.name]} onChange={event => changeField(item.name, item.type === 'checkbox' ? event.target.checked : event.target.value)}>
            {item.type === 'select' && <><option key="empty" value="">{t('common.select', 'Select')}</option>{options.map(option => <option key={option} value={option}>{item.name === 'role' ? translateEnum(t, 'role', option) : option === '*' ? t('admin.lookup.allApprovals') : t(`admin.options.${option}`, option)}</option>)}</>}
          </FormField>;
        })}
        {area === 'users' && !editing && portalFamilyOf(form.values.role) && <p className="form-hint">{t('admin.users.portalHint')}</p>}
        <FormActions saving={form.saving} error={form.submitError} onCancel={editing ? () => setEditing(null) : undefined} submitLabel={t('common.save')} />
      </form>}
      {loadError && <ErrorState message={t(loadError.translationKey || 'common.states.error')} onRetry={() => refresh()} />}
      {config.sweep && may('approve') && <button type="button" className="btn" onClick={runSweep} disabled={loading}>{t('admin.actions.runSweep')}</button>}
      {loading && rows.length === 0 ? <LoadingState /> : rows.length === 0 ? <EmptyState message={NEEDS_PROJECT.includes(area) && !scopedProjectId ? t('admin.lookup.projectFirst') : undefined} /> : <div className="table-responsive"><table className="data-table"><thead><tr>{columns.map(key => <th key={key}>{t(`admin.fields.${key}`)}</th>)}<th>{t('common.actions')}</th></tr></thead><tbody>
        {rows.map((row, index) => <tr key={row.id ?? index}>{columns.map(key => <td key={key}>{cell(row, key)}</td>)}<td className="admin-row-actions">
          {config.detail && <button type="button" className="btn btn-sm" onClick={() => showSla(row)}>{t('admin.actions.viewSla')}</button>}
          {config.update && !showingAlerts && mayWrite(config.updateMethod || 'PUT') && <button type="button" className="btn btn-sm" onClick={() => editRow(row)}>{t('common.edit')}</button>}
          {config.rotate && may('create') && <button type="button" className="btn btn-sm" onClick={() => rotateSecret(row)}>{t('admin.actions.rotateSecret')}</button>}
          {config.projectAccess && row.is_active !== false && can(user, 'team') && <button type="button" className="btn btn-sm" onClick={() => setAccessTarget(row)}>{t('admin.actions.projectAccess')}</button>}
          {config.resetPassword && may('create') && row.id !== user?.id && <button type="button" className="btn btn-sm" onClick={() => { setTemporaryPassword(''); setResetTarget(row); }}>{t('admin.actions.resetPassword')}</button>}
          {config.deactivate && mayDeactivate(user, config) && !showingAlerts && !(area === 'replenishment' && row.rule_key === 'replenishment_policy:default') && row.is_active !== false && row.status !== 'inactive' && !row.revoked_at && <button type="button" className="btn btn-sm" onClick={() => deactivate(row)}>{t('admin.actions.deactivate')}</button>}
          {config.stepsDetail && <button type="button" className="btn btn-sm" onClick={() => showSteps(row)}>{t('admin.actions.viewSteps')}</button>}
          {config.toggleActive && may('edit') && <button type="button" className="btn btn-sm" onClick={() => toggleTemplate(row)}>{t(row.is_active === false ? 'admin.actions.activate' : 'admin.actions.deactivate')}</button>}
        </td></tr>)}
      </tbody></table></div>}
      {accessTarget && <UserAccessDialog user={user} person={accessTarget} onClose={() => setAccessTarget(null)} />}
      <LoadMore loadedCount={rows.length} totalCount={totalCount} loading={loading} t={t} onLoadMore={() => refresh({ append: true })} />
    </main>
  );
}
