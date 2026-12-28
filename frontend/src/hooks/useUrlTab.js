import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

// The open tab lives in the address (?tab=ncrs), so a refresh, the Back button and a shared link keep the place.
// `keys` are the tabs this user may open; anything else in the address falls back to `fallback`.
export function useUrlTab(keys, fallback, param = 'tab') {
  const [params, setParams] = useSearchParams();
  const wanted = params.get(param);
  const tab = keys.includes(wanted) ? wanted : fallback;
  const setTab = useCallback((next) => setParams((current) => {
    const updated = new URLSearchParams(current);
    updated.set(param, next);
    updated.delete('item'); // the linked record belongs to the tab that is being left
    return updated;
  }, { replace: true }), [param, setParams]);
  return [tab, setTab];
}

export default useUrlTab;
