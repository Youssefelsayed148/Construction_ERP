import fixture from './roleGrants.json';

// The stored session of a role, with the grants of the migrated database; `without` takes some away.
export function signInAs(role = 'owner', { projectId = null, without = [] } = {}) {
  const grants = fixture.roles[role].filter((entry) => !without.includes(entry)).map((entry) => entry.split(':'));
  const user = { id: 1, role, policy_modules: [...new Set(grants.map(([module]) => module))],
    policy_permissions: grants.map(([module, action]) => ({ module, action, project_id: projectId })) };
  window.localStorage.setItem('user', JSON.stringify(user));
  return user;
}
