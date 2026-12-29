import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import ConfirmDialog from '../common/ConfirmDialog';
import LoadMore from '../common/LoadMore';
import { EmptyState, ErrorState, LoadingState } from '../common/States';
import { projectApi } from '../project/projectApi';
import SeatForm from './SeatForm';
import { useLocale } from '../../hooks/useLocale';
import { translateEnum } from '../../i18n/enums';
import { apiUrl } from '../../services/apiClient';
import { can } from '../../utils/access';
import { errorMessage } from '../../utils/errorMessage';
import { formatDate, localizedName } from '../../utils/formatters';
import { portalFamilyOf } from '../../utils/portalFamily';
import { PRIVILEGED_ROLES, isTopRole } from '../../utils/roles';
import { hasProjectPermission } from '../../utils/projectNav';
import '../../styles/access.css';

const PAGE = 200;
const place = (seat, locale) => [seat.project_code, localizedName({ name: seat.project_name, name_en: seat.project_name_en, name_ar: seat.project_name_ar }, locale)].filter(Boolean).join(' - ');

function Modal({ title, wide = false, onClose, children }) {
  const { t } = useLocale();
  return (
    <div className="modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <h3 className="modal-title">{title}</h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>&times;</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// The seats of one project, or of one person across projects (`person`). `onChanged` lets the caller refresh.
function SeatList({ user, projectId = null, person = null, onChanged }) {
  const { t, locale } = useLocale();
  const [seats, setSeats] = useState(null);
  const [total, setTotal] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [actionError, setActionError] = useState(null);
  const count = useRef(0);
  const top = isTopRole(user?.role);
  const allowed = (action) => (projectId ? hasProjectPermission(user, 'team', action, projectId) : can(user, 'team', action));

  const load = useCallback(async (append = false) => {
    setLoading(true);
    try {
      const page = `limit=${PAGE}&offset=${append ? count.current : 0}`;
      const body = await projectApi(apiUrl(projectId ? `/organizations/team?project_id=${Number(projectId)}&${page}` : `/organizations/team?user_id=${Number(person.id)}&${page}`));
      setSeats((previous) => {
        const next = append ? [...previous, ...(body.data || [])] : body.data || [];
        count.current = next.length;
        return next;
      });
      setTotal(body.totalCount ?? null);
      setError(null);
    } catch (e) { setError(e); } finally { setLoading(false); }
  }, [projectId, person]);
  useEffect(() => { load(); }, [load]);

  const act = async (work) => {
    setActionError(null);
    try { await work(); await load(); onChanged?.(); } catch (e) { setActionError(e); }
  };
  const remove = () => {
    const seat = removing;
    setRemoving(null);
    act(() => projectApi(apiUrl(`/organizations/team/${seat.id}`), { method: 'DELETE' }));
  };
  const everywhere = (seats || []).some((seat) => seat.project_id == null && !seat.expired);
  const giveAll = () => act(() => projectApi(apiUrl('/organizations/team'), { method: 'POST', body: JSON.stringify({ all_projects: true, user_id: person.id, role_key: person.role }) }));
  const mayRemove = (seat) => allowed('delete') && (top || (!PRIVILEGED_ROLES.includes(seat.role_key) && Number(seat.user_id) !== Number(user?.id)))
    && !(seat.project_id == null && isTopRole(seat.legacy_role));

  const title = person ? t('projects.access.personTitle', { name: person.name }) : t('projects.access.add');
  if (error && !seats) return <ErrorState message={errorMessage(error, t)} onRetry={() => load()} />;
  if (!seats) return <LoadingState />;
  return (
    <>
      {actionError && <div className="alert alert-danger" role="alert">{errorMessage(actionError, t)}</div>}
      {error && <ErrorState message={errorMessage(error, t)} onRetry={() => load()} />}
      {allowed('create') && !adding && (
        <div className="access-actions">
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" /> {t(person ? 'projects.access.addProject' : 'projects.access.add')}</button>
          {person && top && !everywhere && !portalFamilyOf(person.role) && <button type="button" className="btn" onClick={giveAll}>{t('projects.access.giveAll')}</button>}
        </div>
      )}
      {adding && (person
        ? <SeatForm user={user} person={person} onClose={() => setAdding(false)} onSaved={async () => { setAdding(false); await load(); onChanged?.(); }} />
        : <Modal title={title} onClose={() => setAdding(false)}><SeatForm user={user} projectId={projectId} onClose={() => setAdding(false)} onSaved={async () => { setAdding(false); await load(); onChanged?.(); }} /></Modal>)}
      {seats.length === 0 ? <EmptyState message={t(person ? 'projects.access.personEmpty' : 'projects.access.empty')} /> : (
        <div className="table-container">
          <table className="table table-cards">
            <thead><tr>
              <th>{t(person ? 'projects.access.project' : 'projects.access.person')}</th><th>{t('projects.access.role')}</th>
              <th>{t('projects.access.organization')}</th><th>{t('projects.access.expires')}</th><th>{t('common.actions')}</th>
            </tr></thead>
            <tbody>
              {seats.map((seat) => (
                <tr key={seat.id}>
                  <td className="cell-title">{person ? (seat.project_id == null ? <strong>{t('projects.access.allProjects')}</strong> : <bdi>{place(seat, locale)}</bdi>) : <bdi>{seat.user_name}</bdi>}</td>
                  <td data-label={t('projects.access.role')}><span className="badge badge-info">{translateEnum(t, 'role', seat.role_key)}</span></td>
                  <td data-label={t('projects.access.organization')}>{localizedName({ name_en: seat.organization_name_en, name_ar: seat.organization_name_ar }, locale) || '—'}</td>
                  <td data-label={t('projects.access.expires')}>{seat.expires_at ? formatDate(seat.expires_at, locale) : t('projects.access.noExpiry')}{seat.expired && <> <span className="badge badge-danger">{t('projects.access.expired')}</span></>}</td>
                  <td className="cell-actions">{mayRemove(seat) && <button type="button" className="btn btn-sm" onClick={() => setRemoving(seat)}>{t('projects.access.remove')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LoadMore loadedCount={seats.length} totalCount={total} loading={loading} t={t} onLoadMore={() => load(true)} />
      <ConfirmDialog open={Boolean(removing)} destructive title={t('projects.access.removeTitle')} confirmLabel={t('projects.access.remove')}
        message={removing ? t('projects.access.removeMessage', { name: removing.user_name, place: removing.project_id == null ? t('projects.access.allProjects') : place(removing, locale) }) : ''}
        onConfirm={remove} onCancel={() => setRemoving(null)} />
    </>
  );
}

// Card on the project page: who can open this project. Shown to those who may see the project's team roles.
export function ProjectAccessCard({ projectId, user }) {
  const { t } = useLocale();
  if (!hasProjectPermission(user, 'team', 'view', projectId)) return null;
  return (
    <div className="card">
      <div className="card-header"><h3 className="card-title">{t('projects.access.title')}</h3></div>
      <p className="form-hint">{t('projects.access.intro')}</p>
      <SeatList user={user} projectId={projectId} />
    </div>
  );
}

// Dialog of the user administration: every project one person can open.
export function UserAccessDialog({ user, person, onClose }) {
  const { t } = useLocale();
  return <Modal wide title={t('projects.access.personTitle', { name: person.name })} onClose={onClose}><SeatList user={user} person={person} /></Modal>;
}
