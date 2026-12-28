import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Briefcase, ChevronDown } from 'lucide-react';
import { useLocale } from '../../hooks/useLocale';
import { apiJson, apiUrl } from '../../services/apiClient';
import { localizedName } from '../../utils/formatters';
import { canOpenProjectPage } from '../../utils/projectNav';
import { grantsKnown } from '../../utils/access';
import { useDismiss } from './useDismiss';

const SHOWN = 100;

// The same page (and tab) of another project; its overview when the user may not open that page there.
export function projectTarget(user, projectId, { pathname, search }) {
  const page = pathname.match(/^\/projects\/\d+\/([\w-]+)\/?$/)?.[1];
  if (!page || (grantsKnown(user) && !canOpenProjectPage(user, projectId, page))) return `/projects/${projectId}`;
  const tab = new URLSearchParams(search).get('tab');
  return `/projects/${projectId}/${page}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
}

export default function ProjectSwitcher({ user }) {
  const { t, locale } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const box = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [projects, setProjects] = useState(null);
  const [failed, setFailed] = useState(false);
  const currentId = Number(location.pathname.match(/^\/projects\/(\d+)(?:\/|$)/)?.[1]) || null;

  const load = useCallback(async () => {
    setFailed(false);
    try { setProjects((await apiJson(apiUrl('/projects?limit=1000&offset=0'))).data?.data || []); }
    catch { setFailed(true); }
  }, []);
  const close = useCallback((refocus) => { setOpen(false); setFilter(''); if (refocus) trigger.current?.focus(); }, []);
  useDismiss(box, open, close);
  useEffect(() => { if (open) box.current?.querySelector('input')?.focus(); }, [open]);

  const nameOf = (project) => localizedName(project, locale) || project.code;
  const matches = useMemo(() => {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (projects || []).filter((p) => {
      const text = [p.code, p.name, p.name_en, p.name_ar].filter(Boolean).join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [projects, filter]);
  const hasMore = matches.length > SHOWN;
  const current = projects?.find((project) => Number(project.id) === currentId);

  const choose = (project) => { close(true); if (Number(project.id) !== currentId) navigate(projectTarget(user, project.id, location)); };
  const onKeyDown = (event) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && event.target.tagName === 'INPUT' && matches[0]) { event.preventDefault(); choose(matches[0]); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const stops = [...box.current.querySelectorAll('.topbar-panel input, .topbar-panel .topbar-option')];
    const next = stops.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
    stops[(next + stops.length) % stops.length]?.focus();
  };

  return (
    <div ref={box} className="topbar-item">
      <button ref={trigger} type="button" className="topbar-button topbar-project" aria-haspopup="dialog" aria-expanded={open} aria-label={t('navigation.topbar.projects.open')}
        onClick={() => { if (open) { close(false); return; } setOpen(true); if (!projects) load(); }}>
        <Briefcase size={20} aria-hidden="true" />
        <span className="topbar-label"><bdi>{current ? nameOf(current) : t('navigation.topbar.projects.open')}</bdi></span>
        <ChevronDown className="topbar-label" size={16} aria-hidden="true" />
      </button>
      {open && <div className="topbar-panel" role="dialog" aria-label={t('navigation.topbar.projects.open')} onKeyDown={onKeyDown}>
        <input type="text" className="topbar-filter" autoComplete="off" aria-label={t('navigation.topbar.projects.filter')} placeholder={t('navigation.topbar.projects.filter')} value={filter} onChange={(event) => setFilter(event.target.value)} />
        {failed && <div className="topbar-note" role="alert">{t('navigation.topbar.projects.error')} <button type="button" className="btn btn-outline" onClick={load}>{t('navigation.topbar.retry')}</button></div>}
        {!failed && !projects && <div className="topbar-note" role="status">{t('navigation.topbar.projects.loading')}</div>}
        {projects && !matches.length && <div className="topbar-note" role="status">{t(projects.length ? 'navigation.topbar.projects.noMatch' : 'navigation.topbar.projects.empty')}</div>}
        {matches.slice(0, SHOWN).map((project) => (
          <button type="button" key={project.id} className="topbar-option" aria-current={Number(project.id) === currentId ? 'true' : undefined} onClick={() => choose(project)}>
            <bdi>{nameOf(project)}</bdi>{project.code && project.code !== nameOf(project) && <small><bdi>{project.code}</bdi></small>}
          </button>
        ))}
        {hasMore && <div className="topbar-note">{t('navigation.topbar.projects.more')}</div>}
      </div>}
    </div>
  );
}
