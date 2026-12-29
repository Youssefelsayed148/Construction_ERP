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
