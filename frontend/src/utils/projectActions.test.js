import fixture from '../testUtils/roleGrants.json';
import { signInAs } from '../testUtils/session';
import GRANTS from './projectActions.json';
import { projectCan } from './projectActions';

// The older roles hold '*' for a module, an action or both.
const holds = (entries, module, action) => [`${module}:${action}`, `${module}:*`, `*:${action}`, '*:*'].some((entry) => entries.includes(entry));

afterEach(() => window.localStorage.clear());

// backend/src/scripts/__tests__/project-button-grants.test.js holds the list and the policy to the same fixture.
test.each(Object.keys(fixture.roles))('%s sees the button of a route exactly when it holds the grant', (role) => {
  signInAs(role, { projectId: 7 });
  const can = projectCan('7');
  const other = projectCan('8');
  for (const [route, grant] of Object.entries(GRANTS)) {
    expect([route, can(route)]).toEqual([route, holds(fixture.roles[role], ...grant.split(':'))]);
    expect(other(route)).toBe(false);
  }
});

test('an unlisted route and a missing session show nothing', () => {
  expect(projectCan(7)('POST /qhse/ncrs')).toBe(false);
  signInAs('owner');
  expect(projectCan(7)('POST /nowhere')).toBe(false);
  expect(projectCan(7)('POST /qhse/ncrs')).toBe(true);
});

test('site and construction managers attach photos to site records; roles without the upload grant do not', () => {
  for (const [role, may] of [['site_manager', true], ['construction_manager', true], ['client', false], ['finance_manager', false]]) {
    signInAs(role);
    expect([role, projectCan(7)('POST /documents/upload') && projectCan(7)('POST /projects/:projectId/photos')]).toEqual([role, may]);
  }
});
