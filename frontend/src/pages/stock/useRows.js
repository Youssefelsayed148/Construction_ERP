import { useCallback, useEffect, useRef, useState } from 'react';
import { getJson } from '../mywork/api';

const PAGE_SIZE = 50;

// A list read page by page: { rows, more, loading, error, load(offset) }. `rows` is null until the first answer.
export default function useRows(path, filters = {}) {
  const filter = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const request = useRef(0);

  const load = useCallback(async (offset = 0) => {
    request.current += 1;
    const current = request.current;
    setLoading(true); setError(null);
    if (!offset) setRows(null);
    try {
      const page = (await getJson(`${path}?limit=${PAGE_SIZE}&offset=${offset}${filter && `&${filter}`}`)).data || [];
      if (current !== request.current) return;
      setRows((previous) => (offset ? [...(previous || []), ...page] : page));
      setMore(page.length === PAGE_SIZE);
    } catch (e) { if (current === request.current) setError(e); } finally { if (current === request.current) setLoading(false); }
  }, [path, filter]);
  useEffect(() => { load(); return () => { request.current += 1; }; }, [load]);
  return { rows, more, loading, error, load };
}
