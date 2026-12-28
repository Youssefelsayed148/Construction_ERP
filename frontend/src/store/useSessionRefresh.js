import { useLayoutEffect } from 'react';
import { apiJson, apiUrl } from '../services/apiClient';
import { authService } from '../services/api';
import { useAuth } from './AuthContext';

const FOCUS_INTERVAL_MS = 60 * 1000;
const FORBIDDEN_INTERVAL_MS = 15 * 1000;

const signature = (user) => JSON.stringify([user.name, user.email, user.role, user.department, [...(user.policy_modules || [])].sort(),
  user.policy_permissions.map((grant) => `${grant.module}:${grant.action}:${grant.project_id ?? '*'}`).sort()]);

// The stored user with the server's current role and grants, or null when nothing changed. An answer for another user
// or without grants (an API that predates them in /auth/me) is ignored: a role is never mixed with older grants.
export function mergeFreshUser(current, fresh) {
  if (!current || !fresh || Number(fresh.id) !== Number(current.id) || !Array.isArray(fresh.policy_permissions)) return null;
  const next = { ...current, ...fresh, policy_modules: fresh.policy_modules || [...new Set(fresh.policy_permissions.map((grant) => grant.module))] };
  return Array.isArray(current.policy_permissions) && signature(current) === signature(next) ? null : next;
}

// Re-reads the signed-in user's role and grants on app start, when the window regains focus or the network, and after
// a 403. It never signs anyone out: on any failure (offline included) the stored permissions stay in use.
export function useSessionRefresh() {
  const { setUser, setVerifying } = useAuth();
  // Layout effect: `verifying` is set before the first paint, so a guarded page never flashes "no access".
  useLayoutEffect(() => {
    let stopped = false; let running = false; let lastRun = 0;
    const refresh = async (minInterval) => {
      if (running || Date.now() - lastRun < minInterval || navigator.onLine === false || !authService.isAuthenticated()) return;
      running = true; lastRun = Date.now();
      const token = localStorage.getItem('token');
      try {
        const { data } = await apiJson(apiUrl('/auth/me'), { redirectOn401: false });
        // Signed out, or signed in as someone else, while the request was running.
        if (stopped || localStorage.getItem('token') !== token) return;
        const next = mergeFreshUser(authService.getCurrentUser(), data?.data);
        if (next) { localStorage.setItem('user', JSON.stringify(next)); setUser(next); }
      } catch { /* keep the stored permissions */ } finally { running = false; }
    };
    const onFocus = () => { if (document.visibilityState !== 'hidden') refresh(FOCUS_INTERVAL_MS); };
    const onForbidden = () => refresh(FORBIDDEN_INTERVAL_MS);
    if (authService.isAuthenticated() && navigator.onLine !== false) {
      setVerifying(true);
      refresh(0).finally(() => { if (!stopped) setVerifying(false); });
    }
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('api:forbidden', onForbidden);
    return () => {
      stopped = true;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('api:forbidden', onForbidden);
    };
  }, [setUser, setVerifying]);
}
