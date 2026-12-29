const API_BASE_URL = (process.env.REACT_APP_API_URL || '').replace(/\/$/, '');
const API_URL = `${API_BASE_URL}/api`;

export class ApiError extends Error {
  constructor({ status = 0, code, message, params = {}, data, retryAfter, totalCount }) {
    super(message || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || (status === 503 ? 'database_unavailable' : status === 504 ? 'database_timeout' : 'request_failed');
    this.translationKey = errorCodeToTranslationKey(this.code, status);
    this.params = params;
    this.data = data;
    this.retryAfter = retryAfter;
    this.totalCount = totalCount;
  }
}

export function errorCodeToTranslationKey(code, status) {
  const known = {
    database_unavailable: 'errors.databaseUnavailable',
    database_timeout: 'errors.databaseTimeout',
    network_error: 'errors.networkError',
    rate_limit_unavailable: 'errors.rateLimitUnavailable',
    rate_limited: 'errors.rateLimited',
    validation_error: 'errors.validation_error',
    forbidden: 'errors.forbidden',
    unauthorized: 'errors.unauthorized',
    project_id_mismatch: 'errors.projectIdMismatch',
    invalid_project_id: 'errors.invalidProjectId',
  };
  // C2: snake_case backend error codes map by convention to errors.<code> keys
  // (locales/en/errors.json + locales/ar/errors.json). Only codes with a
  // catalog entry resolve specifically; anything else keeps the generic
  // localized status fallback so no raw server English is ever rendered.
  if (!known[code] && typeof code === 'string' && /^[a-z][a-z0-9_]*$/.test(code) && SNAKE_CASE_ERROR_CODES.has(code)) {
    return `errors.${code}`;
  }
  return known[code] || (status === 503 ? 'errors.databaseUnavailable' : status === 504 ? 'errors.databaseTimeout' : status === 401 ? 'errors.unauthorized' : status === 403 ? 'errors.forbidden' : status >= 500 ? 'errors.serverError' : 'errors.requestFailed');
}

// The C2 error contract catalog (locales/*/errors.json). Kept explicit so an
// unknown or misspelled code falls back to the generic localized message
// instead of a missing key.
export const SNAKE_CASE_ERROR_CODES = new Set([
  'lot_exists', 'lot_dates_inverted', 'lot_not_found', 'lot_status_invalid', 'material_not_found', 'unit_conversion_exists', 'unit_conversion_same_unit',
  'unit_conversion_missing', 'unit_conversion_not_found', 'unit_conversion_factor_invalid', 'unit_conversion_units_required',
  'action_already_closed', 'action_not_involved', 'action_delegate_no_access', 'action_delegate_self', 'action_step_not_delegable', 'invalid_action_comment', 'action_comments_internal_only',
  'invoice_not_found', 'invoice_posted', 'void_reason_required', 'invoice_already_terminal',
  'invoice_has_live_payments', 'invoice_not_issued', 'invoice_status_from_payments', 'payment_not_found', 'payment_already_void',
  'approval_in_progress', 'approval_chain_required', 'approval_record_not_open', 'action_needs_decision', 'payroll_finance_only',
  'payroll_transition_invalid', 'payroll_not_paid', 'payroll_already_posted', 'payroll_period_locked',
  'maker_checker_violation', 'retention_source_reserved', 'retention_reference_required',
  'retention_reference_ambiguous', 'retention_reference_not_found', 'retention_release_exceeds_balance',
  'retention_release_amount_invalid', 'retention_release_not_found', 'retention_release_not_pending',
  'retention_release_already_void',
  'purchase_request_not_found', 'purchase_order_not_found', 'invalid_document_id',
  'no_compliant_quotation', 'supplier_return_not_found', 'unknown_document_type',
  'grn_requires_accepted_mir', 'unit_cost_not_accepted', 'stock_movement_not_found',
  'movement_not_quarantined_receipt', 'transfer_not_found', 'transfer_already_processed',
  'warehouse_not_found', 'warehouse_stock_not_found', 'employee_not_found', 'attendance_duplicate',
  'invalid_status', 'leave_request_not_found', 'laborer_not_found', 'labor_payment_not_found',
  'project_not_found', 'project_template_not_found', 'phase_not_found', 'team_member_duplicate',
  'team_member_not_found', 'milestone_not_found', 'project_provisioning_rolled_back',
  'unknown_approval_module', 'approval_not_found', 'agent_request_not_found', 'agent_request_forbidden',
  'permit_self_approval', 'permit_same_approver', 'permit_expired', 'override_reason_required',
  'ncr_self_verification',
  'business_rule_violation', 'ledger_account_not_mapped', 'database_conflict',
  'database_reference_violation', 'database_check_violation', 'invalid_notification_preference',
  'supplier_invoice_duplicate', 'supplier_invoice_not_approvable', 'supplier_invoice_match_exception',
  'supplier_invoice_override_forbidden', 'supplier_invoice_rejected', 'supplier_invoice_not_payable', 'cancel_reason_required',
  'reason_required', 'commitment_not_found', 'commitment_cancelled', 'commitment_unchanged',
  'record_not_found', 'invalid_state', 'insufficient_stock', 'invalid_input', 'amount_exceeds_limit',
  'not_authorized_for_action', 'upload_rejected', 'scheduled_report_not_found', 'scheduled_report_no_output',
  'team_role_privileged', 'team_self_assignment', 'team_project_out_of_scope', 'team_role_account_mismatch',
  'user_own_role_change', 'user_owner_level_required', 'user_last_owner', 'user_self_password_reset', 'user_not_found',
  'password_too_short', 'password_current_incorrect', 'password_unchanged', 'password_change_required',
  'stock_correction_not_authorized', 'adjustment_reason_required', 'movement_belongs_to_document',
  'self_approval_forbidden', 'location_not_found', 'location_parent_invalid', 'location_parent_inactive', 'location_cycle', 'location_code_exists', 'location_has_children',
  'location_in_use', 'location_system', 'location_type_unknown', 'measurement_state_conflict', 'measurement_reviewed_in_work_order', 'measurement_already_claimed',
  'return_exceeds_issue', 'issue_not_posted',
  'warehouse_out_of_scope', 'warehouse_project_in_use', 'transfer_same_warehouse',
  'approval_own_request', 'approval_step_not_yours', 'approval_override_reason_required', 'approval_amount_exceeded',
  'approval_already_processed', 'approval_step_changed', 'approval_step_not_pending', 'workflow_not_found',
  'payment_application_not_submitted', 'payment_application_cannot_withdraw', 'credit_note_already_void',
  'credit_note_exceeds_outstanding', 'payment_batch_cannot_cancel', 'payment_exceeds_payable',
  'guarantee_not_active', 'insurance_not_active', 'contract_project_mismatch',
  'sub_certificate_not_found', 'sub_certificate_invalid_step', 'sub_certificate_not_cancellable', 'sub_certificate_same_person', 'sub_certificate_period_invalid', 'sub_certificate_previous_paid_too_low',
  'certificate_net_non_positive', 'sub_contract_uses_applications', 'sub_contract_uses_certificates',
  'contract_party_name_required', 'contract_party_duplicate', 'contract_party_not_found', 'contract_not_found', 'organization_not_found', 'nothing_to_update',
  'document_cannot_be_submitted', 'document_superseded', 'document_replacement_same', 'document_replacement_not_found',
  'document_replacement_withdrawn', 'document_replacement_not_approved',
  'project_scope_denied',
  'schedule_activity_not_found', 'schedule_link_self', 'schedule_link_activity_invalid', 'schedule_link_exists', 'schedule_link_circle', 'schedule_link_not_found',
  'schedule_calendar_exists', 'schedule_calendar_invalid', 'schedule_import_invalid', 'schedule_import_empty', 'schedule_import_header',
  'schedule_import_unclosed_quote', 'schedule_import_too_many', 'work_package_unmatched', 'wbs_code_exists', 'wbs_node_in_use', 'wbs_node_not_found',
  'leave_dates_inverted', 'leave_already_decided', 'leave_own_request', 'department_not_found', 'department_code_taken', 'department_ref_missing', 'department_parent_self',
  'department_parent_cycle', 'bilingual_pair_required', 'bank_account_not_found', 'bank_account_ident_required', 'bank_account_duplicate', 'bank_account_primary_taken', 'bank_account_wrong_organization',
]);

function withAuthHeaders(options) {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Authorization')) {
    const token = localStorage.getItem('token');
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  const bodyIsForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (options.body != null && !bodyIsForm && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return headers;
}

async function readError(response) {
  try { return await response.clone().json(); } catch { return {}; }
}

// A double click must not save twice: while a write is on its way, the same write (method, address, text body) waits
// for that answer instead of being sent again. Uploads and abortable calls are always sent.
const writesInFlight = new Map();
export function apiFetch(input, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || options.signal || (options.body != null && typeof options.body !== 'string')) {
    return send(input, options);
  }
  const key = `${method} ${input} ${options.body || ''}`;
  const waiting = writesInFlight.get(key);
  if (waiting) return new Promise((resolve, reject) => { waiting.push({ resolve, reject }); });
  const joined = [];
  writesInFlight.set(key, joined);
  return send(input, options).then(
    (response) => {
      writesInFlight.delete(key);
      // Copied now, before the first caller reads the body.
      joined.forEach(({ resolve }) => resolve(response.clone ? response.clone() : response));
      return response;
    },
    (error) => {
      writesInFlight.delete(key);
      joined.forEach(({ reject }) => reject(error));
      throw error;
    },
  );
}

async function send(input, options) {
  const { auth = true, redirectOn401 = true, ...fetchOptions } = options;
  if (!auth) fetchOptions.headers = new Headers(fetchOptions.headers || {});
  else fetchOptions.headers = withAuthHeaders(fetchOptions);
  let response;
  try {
    response = await fetch(input, fetchOptions);
  } catch (error) {
    if (error && error.name === 'AbortError') throw error;
    throw new ApiError({ code: 'network_error', message: error?.message, status: 0 });
  }

  if (response.status === 401 && redirectOn401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('api:unauthorized'));
  }
  // A refusal may mean the user's permissions changed since login: useSessionRefresh re-reads them.
  if (response.status === 403 && auth && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('api:forbidden'));
  if (response.status === 503 || response.status === 504) {
    const data = await readError(response);
    throw new ApiError({
      status: response.status,
      code: data.error_code,
      message: data.error,
      params: data.error_params,
      data,
      retryAfter: response.headers.get('Retry-After'),
      totalCount: parseTotalCount(response.headers),
    });
  }
  return response;
}

export async function apiJson(input, options = {}) {
  const response = await apiFetch(input, options);
  let data;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      code: data?.error_code,
      message: data?.error,
      params: data?.error_params,
      data,
      retryAfter: response.headers.get('Retry-After'),
      totalCount: parseTotalCount(response.headers),
    });
  }
  return { data, status: response.status, headers: response.headers, totalCount: parseTotalCount(response.headers) };
}

export function parseTotalCount(headers) {
  const value = headers?.get?.('X-Total-Count');
  if (value == null || value === '') return null;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? count : null;
}

// Preserve the existing JSON response shape while making the pagination
// header available to page-level helpers that still consume a Response.
export async function apiResponseJson(response) {
  const data = await response.json();
  const totalCount = parseTotalCount(response.headers);
  if (data && typeof data === 'object' && totalCount != null) {
    Object.defineProperty(data, 'totalCount', { value: totalCount, configurable: true });
  }
  return data;
}

// The JSON body of a call, or the error it carries: with its code (and so its translation) when the API names one.
export async function apiBody(input, options) {
  const response = await apiFetch(input, options);
  if (response.ok) return apiResponseJson(response);
  const body = await response.json().catch(() => ({}));
  if (body.error_code) throw new ApiError({ status: response.status, code: body.error_code, message: body.error, params: body.error_params, data: body });
  throw new Error(body.error || 'Request failed');
}

export function apiUrl(path) {
  return `${API_URL}${path.startsWith('/') ? path : `/${path}`}`;
}
