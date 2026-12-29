import { ApiError, apiFetch, apiResponseJson } from '../../services/apiClient';

// The JSON body of a call of the project pages. A refusal, a server failure or an error with a code is an ApiError, so
// errorMessage() translates it; a rejected field keeps the server's words. Every error keeps its status.
export async function projectApi(url, options) {
  const response = await apiFetch(url, options);
  if (response.ok) return apiResponseJson(response);
  const body = await response.json().catch(() => ({}));
  const code = body.error_code || body.code;
  if (code || response.status === 403 || response.status >= 500) {
    throw new ApiError({ status: response.status, code, message: body.error, params: body.error_params, data: body });
  }
  throw Object.assign(new Error(body.error || 'Request failed'), { status: response.status });
}
