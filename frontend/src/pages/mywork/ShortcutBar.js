import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLocale } from '../../hooks/useLocale';
import { errorMessage } from '../../utils/errorMessage';
import { localizedName } from '../../utils/formatters';
import LoadMore from '../../components/common/LoadMore';
import { allowedInProject, needsProject, shortcutPath, shortcutsFor } from './shortcuts';
import { getJson } from './api';

const PAGE = 200;
const SEARCH_FROM = 8;
const lastKey = (user) => `myWork.lastProject.${user?.id ?? ''}`;

export default function ShortcutBar({ user }) {
  const { t } = useLocale();
  const navigate = useNavigate();
  const [projects, setProjects] = useState(null); // { rows, total }, loaded with the first shortcut that needs one
  const [choosing, setChoosing] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const shortcuts = shortcutsFor(user);
  if (!shortcuts.length) return null;

  const loadProjects = async (current) => {
    const page = await getJson(`/projects?limit=${PAGE}&offset=${current?.rows.length || 0}`);
    const next = { rows: [...(current?.rows || []), ...(page.data || [])], total: page.totalCount ?? null };
    if (mounted.current) setProjects(next);
    return next;
  };
  const allowed = (shortcut, list) => list.rows.filter((project) => allowedInProject(user, shortcut, project.id));
  const go = (shortcut, projectId) => {
    localStorage.setItem(lastKey(user), String(projectId));
    navigate(shortcutPath(shortcut, projectId));
  };
  const open = async (shortcut) => {
    if (busy) return;
    setBusy(shortcut.key); setMessage('');
    try {
      const list = projects || await loadProjects();
      if (!mounted.current) return;
      const options = allowed(shortcut, list);
      const complete = list.total == null || list.rows.length >= list.total;
      if (options.length === 1 && complete) go(shortcut, options[0].id);
      else if (options.length || !complete) setChoosing(shortcut);
      else setMessage(t('actions.myActions.noProjects'));
    } catch (error) { if (mounted.current) setMessage(errorMessage(error, t)); }
    finally { if (mounted.current) setBusy(''); }
  };
  const loadMore = async () => {
    setBusy('more');
    try { await loadProjects(projects); } catch (error) { if (mounted.current) setMessage(errorMessage(error, t)); }
    finally { if (mounted.current) setBusy(''); }
  };

  return (
    <nav className="work-shortcuts" aria-label={t('actions.myActions.shortcuts')}>
      <ul>
        {shortcuts.map((shortcut) => {
          const content = (<><shortcut.icon size={20} aria-hidden="true" /><span>{t(`actions.myActions.shortcut.${shortcut.key}`)}</span></>);
          return (
            <li key={shortcut.key}>
              {needsProject(shortcut)
                ? <button type="button" className="work-shortcut" data-shortcut={shortcut.key} aria-busy={busy === shortcut.key || undefined} onClick={() => open(shortcut)}>{content}</button>
                : <Link className="work-shortcut" data-shortcut={shortcut.key} to={shortcutPath(shortcut)}>{content}</Link>}
            </li>
          );
        })}
      </ul>
      {message && <div className="alert alert-danger" role="alert">{message}</div>}
      {choosing && (
        <ProjectChooser title={t(`actions.myActions.shortcut.${choosing.key}`)} projects={allowed(choosing, projects)} last={localStorage.getItem(lastKey(user))}
          onChoose={(id) => go(choosing, id)} onClose={() => setChoosing(null)}
          footer={<LoadMore loadedCount={projects.rows.length} totalCount={projects.total} loading={busy === 'more'} t={t} onLoadMore={loadMore} />} />
      )}
    </nav>
  );
}

function ProjectChooser({ title, projects, last, onChoose, onClose, footer }) {
  const { t, locale } = useLocale();
  const [search, setSearch] = useState('');
  const list = useRef(null);
  const close = useRef(onClose); close.current = onClose;

  // The project used last is first and focused, so repeating yesterday's work is one more tap.
  const ordered = [...projects].sort((a, b) => (String(b.id) === last) - (String(a.id) === last));
  const wanted = search.trim().toLowerCase();
  const shown = ordered.filter((project) => !wanted
    || [project.code, project.name_en, project.name_ar, project.name].some((value) => String(value || '').toLowerCase().includes(wanted)));

  useEffect(() => {
    const before = document.activeElement;
    list.current?.querySelector('button')?.focus();
    const onKey = (event) => { if (event.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);

  return (
    <div className="modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="modal work-chooser" role="dialog" aria-modal="true" aria-labelledby="work-chooser-title">
        <div className="modal-header">
          <div>
            <h2 className="modal-title" id="work-chooser-title">{t('actions.myActions.chooseProject')}</h2>
            <p>{title}</p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label={t('common.close')}>&times;</button>
        </div>
        <div className="modal-body">
          {projects.length > SEARCH_FROM && (
            <input type="search" className="form-input" value={search} onChange={(event) => setSearch(event.target.value)}
              aria-label={t('actions.myActions.searchProjects')} placeholder={t('actions.myActions.searchProjects')} />
          )}
          <ul ref={list}>
            {shown.map((project) => (
              <li key={project.id}>
                <button type="button" onClick={() => onChoose(project.id)}>
                  <span><bdi>{localizedName(project, locale) || project.code || `#${project.id}`}</bdi></span>
                  <small>{String(project.id) === last ? t('actions.myActions.lastUsed') : <bdi>{project.code}</bdi>}</small>
                </button>
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p role="status">{t('actions.myActions.noProjectMatch')}</p>}
          {footer}
        </div>
      </div>
    </div>
  );
}
