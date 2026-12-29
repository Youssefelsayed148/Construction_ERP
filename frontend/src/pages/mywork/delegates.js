import { mayLoad } from '../../utils/access';
import { portalFamilyOf } from '../../utils/portalFamily';
import { getJson } from './api';

// The people a task may be handed to come from a list the user already reads: the assignable people of the project's
// work orders, else the seats of its team. Null: this user reads neither. The server decides again who can take the task.
export function delegateSource(user, projectId) {
  if (projectId != null && mayLoad(user, 'work-orders', 'edit', projectId)) {
    return (offset) => getJson(`/work-orders/project/${projectId}/assignable-people?limit=200&offset=${offset}`);
  }
  if (!mayLoad(user, 'team', 'view', projectId ?? null)) return null;
  return async () => {
    const people = new Map();
    for (let read = 0; ;) {
      const page = await getJson(`/organizations/team?limit=1000&offset=${read}`);
      const seats = page.data || [];
      read += seats.length;
      seats.filter((seat) => !seat.expired && !portalFamilyOf(seat.legacy_role) && (seat.project_id == null || Number(seat.project_id) === Number(projectId ?? NaN)))
        .forEach((seat) => people.set(seat.user_id, { id: seat.user_id, name: seat.user_name, role: seat.legacy_role }));
      if (!seats.length || page.totalCount == null || read >= page.totalCount) break;
    }
    return { data: [...people.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))) };
  };
}
