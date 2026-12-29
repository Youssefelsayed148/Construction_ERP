// The buttons of the project pages name the API route they call, and frontend/src/utils/projectActions.json gives the
// grant of that route. This suite fails when the list and the policy disagree, when a project page writes to a route
// without asking for its grant, or when a role would see a button the policy refuses. Skipped where only the backend is
// present (its Docker image).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const policy = require('../../services/policy');

const frontend = path.resolve(__dirname, '../../../../frontend');
const PAGES = /^(components\/project\/|pages\/(QHSE|QHSEExtended|QHSECertificatesTab|HSE|SiteManagement|SiteWorkspace|WorkOrders|Schedule|Handover|BOQ|LocationDashboard|QuantityReview|ProjectDetail|ProjectDocuments|DocControlExtended|ProjectOperations|Reports|UnitsSales)\.js)/;
// A part that asks for the grants of the calls its page hands to it.
const PARTS = {
  'pages/ProjectDetail.js': ['components/project/ProjectCalendars.js'],
  'pages/Schedule.js': ['components/project/WbsTree.js'],
  'components/project/ProjectContracts.js': ['components/project/ContractParties.js'],
};
// The grant depends on one word of the address.
const ALTERNATIVES = {
  'POST /docs/documents/:id/:action': ['POST /docs/documents/:id/approve', 'POST /docs/documents/:id/reject'],
};

// "PUT /projects/:id completion_percentage" is that route with that body field; "… status=paid" with that value of it.
const grantOf = (key) => {
  const [method, route, field] = key.split(' ');
  const [, module, ...rest] = route.split('/');
  const [name, value = 1] = (field || '').split('=');
  const decision = key.match(/^POST \/docs\/documents\/:id\/(approve|reject)$/);
  const req = {
    method, params: decision ? { action: decision[1] } : {}, body: field ? { [name]: value } : {}, user: {},
    policyRoute: decision ? '/documents/:id/:action(approve|reject)' : `/${rest.join('/')}`,
  };
  return `${policy.effectiveModule(req, module)}:${policy.effectiveAction(req, module)}`;
};

// The older roles hold '*' for a module, an action or both.
const holds = (entries, module, action) => [`${module}:${action}`, `${module}:*`, `*:${action}`, '*:*'].some((entry) => entries.includes(entry));

const present = fs.existsSync(path.join(frontend, 'src'));
// A skipped describe still runs its body, and test.each refuses an empty list, so a stand-in is used where the files are missing.
const readJson = (file) => (present ? JSON.parse(fs.readFileSync(path.join(frontend, file), 'utf8')) : { roles: { none: [] } });
(present ? describe : describe.skip)('buttons of the project pages', () => {
  const grants = readJson('src/utils/projectActions.json');
  const { roles } = readJson('src/testUtils/roleGrants.json');

  test('every listed route has the grant the policy asks for', () => {
    expect(Object.fromEntries(Object.keys(grants).map((key) => [key, grantOf(key)]))).toEqual(grants);
  });

  test('every route a project page writes to is listed, and the page asks for its grant', () => {
    const run = spawnSync(process.execPath, [path.join(frontend, 'scripts/api-connections.js'), '--json'],
      { encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, APP_ENV: 'test' } });
    const { calls } = JSON.parse(run.stdout);
    const missing = [];
    let checked = 0;
    for (const call of calls.filter((entry) => PAGES.test(entry.file))) {
      const file = call.file.replace(/:\d+.*$/, '');
      const source = [file, ...(PARTS[file] || [])].map((name) => fs.readFileSync(path.join(frontend, 'src', name), 'utf8')).join('\n');
      for (const route of [].concat(call.route || [])) {
        if (route.startsWith('GET ')) continue;
        const key = route.replace(' /api/', ' /').replace(/\([^)]*\)/g, '');
        checked += 1;
        for (const wanted of ALTERNATIVES[key] || [key]) {
          if (!grants[wanted] || !source.includes(`'${wanted}'`)) missing.push(`${call.file} ${wanted}`);
        }
      }
    }
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(100);
  }, 60000);

  // frontend/src/utils/projectActions.test.js holds the buttons to the same fixture.
  test.each(Object.keys(roles))('%s is allowed exactly the routes its fixture grants name', (role) => {
    const rows = roles[role].map((entry) => {
      const [module, action] = entry.split(':');
      return { role_key: role, perm_module: module, perm_action: action, project_id: 7 };
    });
    for (const [key, grant] of Object.entries(grants)) {
      const [module, action] = grant.split(':');
      expect([key, policy.decide({ rows, module, action, projectId: 7 }).allowed]).toEqual([key, holds(roles[role], module, action)]);
      expect(policy.decide({ rows, module, action, projectId: 8 }).allowed).toBe(false);
    }
  });
});
