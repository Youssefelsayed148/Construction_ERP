import { apiBody, apiUrl } from '../../services/apiClient';

export const getJson = (path) => apiBody(apiUrl(path));
export const sendJson = (path, method, body) => apiBody(apiUrl(path), { method, body: JSON.stringify(body || {}) });

// Links come with the data; only an address inside the application is followed.
export const inAppPath = (link) => (typeof link === 'string' && /^\/(?![/\\])/.test(link) ? link : null);
