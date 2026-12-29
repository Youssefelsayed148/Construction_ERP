// Which buttons of the project pages a user may press. A button names the API route it calls, and projectActions.json
// says which grant that route needs; the list is compared with backend/src/services/policy.js by
// backend/src/scripts/__tests__/project-button-grants.test.js. A key with a third word is the same route with that body
// field (or that value of it), where the policy asks for another grant. Presentation only: the API still decides every call.
import { authService } from '../services/api';
import GRANTS from './projectActions.json';
import { hasProjectPermission } from './projectNav';

// const can = projectCan(id); {can('POST /qhse/ncrs') && <button …>}
export function projectCan(projectId, user = authService.getCurrentUser()) {
  return (route) => Boolean(GRANTS[route]) && hasProjectPermission(user, ...GRANTS[route].split(':'), Number(projectId));
}
