import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ruler } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { localizedName } from '../../utils/formatters';
import { hasProjectPermission } from '../../utils/projectNav';
import { getJson } from './api';

const LIMIT = 1000;

// Site quantities this user could approve, one line per project. They are not tasks: the list itself is the project's
// Quantities page. A failure hides the block, because that page reports it.
export default function QuantitiesWaiting({ user, onCount }) {
  const { t, locale } = useLocale();
  const [rows, setRows] = useState([]);
  const may = Array.isArray(user?.policy_permissions) && user.policy_permissions.some((grant) => hasProjectPermission(user, 'quantities', 'approve', grant.project_id));
  useEffect(() => {
    if (!may) return undefined;
    let cancelled = false;
    getJson(`/quantities/measurements?reviewable=1&limit=${LIMIT}`).then((body) => {
      if (!cancelled) setRows(body.data || []);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [may]);

  const found = new Map();
  for (const row of rows) {
    if (!hasProjectPermission(user, 'quantities', 'approve', row.project_id)) continue;
    const entry = found.get(row.project_id) || { id: row.project_id, row, count: 0 };
    entry.count += 1;
    found.set(row.project_id, entry);
  }
  const projects = [...found.values()];
  const total = projects.reduce((sum, entry) => sum + entry.count, 0);
  useEffect(() => { onCount?.(total); }, [onCount, total]);

  if (!projects.length) return null;
  return (
    <section className="work-group" aria-labelledby="work-quantities">
      <h2 id="work-quantities"><Ruler size={16} aria-hidden="true" /><span>{t('site.quantities.waiting')}</span><span className="tab-count">{total}</span></h2>
      <ul className="work-list">
        {projects.map(({ id, row, count }) => (
          <li key={id} className="work-row">
            <div className="work-row-text">
              <div className="work-row-title"><Link to={`/projects/${id}/quantities`}><bdi>{localizedName(row, locale, ['project_name']) || row.project_code}</bdi></Link></div>
              <div className="work-row-meta"><span>{t('site.quantities.waitingCount', { count })}</span></div>
            </div>
            <div className="work-row-actions"><Link className="btn btn-outline" to={`/projects/${id}/quantities`}>{t('site.quantities.review')}</Link></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
