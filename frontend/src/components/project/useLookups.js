import { useCallback, useRef, useState } from 'react';
import { projectCan } from '../../utils/projectActions';

// The lists that fill the choices of a form: { key: [route, () => request] }. `lists.key` is null when the user may not
// read that list, so the form leaves the field out; `failed` says that a permitted list did not load, `load` tries again.
export default function useLookups(projectId, spec) {
  const [{ rows, failed }, setState] = useState({ rows: {}, failed: false });
  const current = useRef(spec);
  current.current = spec;
  const load = useCallback(async () => {
    const can = projectCan(projectId);
    let anyFailed = false;
    const entries = await Promise.all(Object.entries(current.current).filter(([, [route]]) => can(route)).map(async ([key, [, request]]) => {
      try { return [key, (await request()).data || []]; } catch (error) {
        if (error.status === 403) return [key, null];
        anyFailed = true;
        return [key, []];
      }
    }));
    setState({ rows: Object.fromEntries(entries), failed: anyFailed });
  }, [projectId]);
  const can = projectCan(projectId);
  const lists = Object.fromEntries(Object.entries(spec).map(([key, [route]]) => [key, can(route) ? (key in rows ? rows[key] : []) : null]));
  return { lists, failed, load };
}
