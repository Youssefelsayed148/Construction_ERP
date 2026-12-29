// What the company pages (HR, expenses, invoices, equipment ...) share.
import { useCallback, useEffect, useState } from 'react';
import { apiJson, apiUrl } from '../../services/apiClient';
import { grantsKnown, mayLoad } from '../../utils/access';
import { roleMatches } from '../../utils/roles';

// For a route that names roles besides its grant (authorize('owner', ...)): both must hold, as on the server.
export const mayAct = (user, module, action, roles) => mayLoad(user, module, action)
  && (!roles || !grantsKnown(user) || roleMatches(user?.role, roles));

// A list that only feeds a form (projects, clients, items). `wanted` false: not needed, or the user may not read it.
export function useSideList(path, wanted = true) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(wanted);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    setError(null); setLoading(true);
    apiJson(apiUrl(path), { headers: { 'Content-Type': 'application/json' } })
      .then(({ data: body }) => { if (live) setRows(body?.data || []); })
      .catch((e) => { if (live) setError(e); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [path, wanted, attempt]);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return { rows, error, loading, reload };
}

// The text of a search box once the person stops typing, so a word is one request and not one per letter.
export function useDebounced(value, wait = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return settled;
}

// The codes whose shown name contains the search text: the API stores the codes, the names are translated here.
export const codesNamed = (search, codes, nameOf) => codes.filter((code) => nameOf(code).toLowerCase().includes(search.toLowerCase()));

// The roles routes/organizations.js names besides the grant, for the company records.
export const PROFILE_WRITERS = ['owner', 'admin'];
export const DEPARTMENT_WRITERS = ['owner', 'admin', 'owner_ceo', 'coo', 'hr_manager'];
export const BANK_WRITERS = ['owner', 'admin', 'owner_ceo', 'coo', 'finance_manager', 'accountant_ap'];
