import { useState } from 'react';
import GlobalSearch from './GlobalSearch';
import ProjectSwitcher from './ProjectSwitcher';
import NotificationBell from './NotificationBell';
import { useSessionUser } from '../../store/AuthContext';
import { can } from '../../utils/access';
import { portalFamilyOf } from '../../utils/portalFamily';
import '../../styles/topbar.css';

// Above every page: find a record, change project, see what is new. Each part shows only when its API answers the user.
export default function TopBar() {
  const user = useSessionUser();
  const [searching, setSearching] = useState(false);
  const internal = Boolean(user) && !portalFamilyOf(user.role);
  const notifications = can(user, 'notifications');
  // The search API is open to every internal role through the notifications grant (backend services/policy.js).
  const search = internal && notifications;
  const projects = internal && can(user, 'projects');
  if (!search && !projects && !notifications) return null;
  return (
    <div className={`topbar${searching ? ' topbar-searching' : ''}`}>
      {search && <GlobalSearch expanded={searching} onExpand={setSearching} />}
      {projects && <ProjectSwitcher user={user} />}
      {notifications && <NotificationBell canMarkRead={can(user, 'notifications', 'edit')} />}
    </div>
  );
}
