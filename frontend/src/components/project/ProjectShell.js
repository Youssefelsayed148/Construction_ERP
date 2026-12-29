import { apiFetch } from '../../services/apiClient';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { useSessionUser } from '../../store/AuthContext';
import { groupEntries, groupForPath, hasProjectPermission, openSection, pageSections, visibleGroups } from '../../utils/projectNav';
import { localizedName } from '../../utils/formatters';
import PageBoundary from '../layout/PageBoundary';
import TabBar from '../common/TabBar';
import '../../styles/project.css';

const API_URL = `${(process.env.REACT_APP_API_URL || '').replace(/\/$/, '')}/api`;

// The two rows of a project: its groups, then the sections of the open group. Labels come from the catalog; which
// entries exist comes from utils/projectNav.js (presentation only).
export function ProjectTabs({ projectId, projectType }) {
  const { t } = useLocale();
  const { pathname, search } = useLocation();
  const user = useSessionUser();
  const base = `/projects/${projectId}`;
  const page = (pathname.startsWith(base) ? pathname.slice(base.length) : '').replace(/^\/+/, '').split('/')[0];
  const groups = visibleGroups(user, Number(projectId), projectType);
  const active = groups.find((group) => group.key === groupForPath(page)) || groups[0] || null;
  const groupLabel = (group) => t(`projects.nav.groups.${group.key}`);
  const entries = active ? groupEntries(active, user, Number(projectId)) : [];
  const sections = pageSections(user, Number(projectId), page);
  const open = sections.length ? `${page}/${openSection(sections, new URLSearchParams(search).get('tab'))}` : page;
  const current = entries.find((entry) => entry.key === open);

  return (
    <div className="project-nav">
      <nav className="project-nav-groups" aria-label={t('projects.nav.aria.groups')}>
        {groups.map((group) => (
          <Link key={group.key} to={group.key === 'overview' ? base : `${base}/${group.tabs[0].path}`}
            className={`project-nav-group${group.key === active.key ? ' active' : ''}`} aria-current={group.key === active.key ? 'true' : undefined}>
            {groupLabel(group)}
          </Link>
        ))}
      </nav>
      {entries.length > 0 && (
        <TabBar label={t('projects.nav.aria.tabs', { group: groupLabel(active) })} active={open}
          items={entries.map((entry) => ({ key: entry.key, to: `${base}/${entry.address}`, label: t(entry.label), more: entry.more }))} />
      )}
      {active && <h2 className="sr-only">{current ? t(current.label) : groupLabel(active)}</h2>}
    </div>
  );
}

// Layout route for /projects/:id and every page under it: which project this is, where the user is, then the page.
export default function ProjectShell() {
  const { id } = useParams();
  const { t, locale } = useLocale();
  const user = useSessionUser();
  const [loaded, setLoaded] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    // A failure (offline, or no access to the project record) leaves every permitted tab visible and the project's number as its name.
    apiFetch(`${API_URL}/projects/${id}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (!cancelled) { if (body?.data?.id) setLoaded(body.data); else setFailed(true); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [id]);
  // The overview reports the project after an edit, so the header never shows the old name.
  const onProjectLoaded = useCallback((project) => { if (project?.id) setLoaded(project); }, []);
  const project = loaded && Number(loaded.id) === Number(id) ? loaded : null;
  return (
    <>
      <header className="project-header">
        {hasProjectPermission(user, 'projects', 'view', Number(id)) && (
          <Link to="/projects" className="project-header-back" aria-label={t('projects.system.backToProjects')} title={t('projects.system.backToProjects')}>
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
        )}
        <h1>{project ? localizedName(project, locale) : (failed && t('projects.nav.unnamed', { id })) || '\u00a0'}</h1>
        {project?.code && <span className="project-header-code">{project.code}</span>}
      </header>
      <ProjectTabs projectId={id} projectType={project?.project_type || null} />
      <PageBoundary><Outlet context={{ onProjectLoaded }} /></PageBoundary>
    </>
  );
}
