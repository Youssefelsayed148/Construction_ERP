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
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    setError(null);
    apiJson(apiUrl(path), { headers: { 'Content-Type': 'application/json' } })
      .then(({ data: body }) => { if (live) setRows(body?.data || []); })
      .catch((e) => { if (live) setError(e); });
    return () => { live = false; };
  }, [path, wanted, attempt]);
  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  return { rows, error, reload };
}

// Search for lists whose API has no search: it looks through the rows already loaded.
export const matchesSearch = (search, values) => {
  const wanted = search.trim().toLowerCase();
  return !wanted || values.some((value) => value != null && String(value).toLowerCase().includes(wanted));
};
