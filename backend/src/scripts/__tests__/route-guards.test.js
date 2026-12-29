// Tests for route guard coverage — updated for Phase 4.
//
// In Phase 2 this file only asserted TODO(phase-4) markers existed on every
// unguarded route. Phase 4 replaces those markers with real guards: every
// route now carries the authorize() middleware (backed by the scoped policy
// engine), so the marker assertions are replaced with guard assertions.
//
//   - every route in legal.js, assets.js, maintenance.js, hr.js keeps its
//     `authenticate` middleware,
//   - every route in those files now has an authorize() middleware,
//   - no TODO(phase-4) markers remain anywhere in backend/src/routes,
//   - the explicit owner|admin / owner|admin|finance_manager call sites are
//     preserved (they remain a coarse filter on top of the policy decision).

const fs = require('fs');
const path = require('path');

const ROUTES_DIR = path.join(__dirname, '..', '..', 'routes');

describe('QHSE mutation registrations stay unique', () => {
  const source = fs.readFileSync(path.join(ROUTES_DIR, 'qhse.js'), 'utf8');
  const assertSinglePut = (text, routePath) => {
    const paths = [...text.matchAll(/^\s*router\.put\(['"]([^'"]+)['"]/gm)].map(match => match[1]);
    expect(paths.filter(candidate => candidate === routePath)).toHaveLength(1);
  };
  test.each(['/ncrs/:id', '/quality-tests/:id'])('PUT %s cannot gain a shadowed handler', routePath => {
    // Negative control reproduces the old duplicate-registration failure without
    // restoring committed dead code or depending on database fixtures.
    expect(() => assertSinglePut(`${source}\nrouter.put('${routePath}', unreachable);`, routePath)).toThrow();
    assertSinglePut(source, routePath);
  });
});

const ROUTE_FILES = [
  { file: 'legal.js', expectedRouteCount: 5 },
  { file: 'assets.js', expectedRouteCount: 10 },
  { file: 'maintenance.js', expectedRouteCount: 5 },
  { file: 'hr.js', expectedRouteCount: 19 },
];

describe.each(ROUTE_FILES)('route file $file', ({ file, expectedRouteCount }) => {
  let content;

  beforeAll(() => {
    content = fs.readFileSync(path.join(ROUTES_DIR, file), 'utf8');
  });

  test('imports authenticate and authorize from middleware/auth', () => {
    expect(content).toMatch(
      /require\(['"]\.\.\/middleware\/auth['"]\)/,
      `${file} must require the auth middleware`
    );
    expect(content).toMatch(/\bauthenticate\b/);
    expect(content).toMatch(/authorize/);
  });

  test('no TODO(phase-4) markers remain (replaced by real guards in Phase 4)', () => {
    const matches = content.match(/\/\/\s*TODO\(phase-4\)/g) || [];
    expect(matches).toEqual([]);
  });

  test('number of route definitions matches expected count', () => {
    const routerCalls = content.match(/router\.(get|post|put|delete)\s*\(/g) || [];
    expect(routerCalls.length).toBe(expectedRouteCount);
  });
});

describe('every guarded route carries authorize() (static check)', () => {
  const files = fs
    .readdirSync(ROUTES_DIR)
    .filter((f) => f.endsWith('.js'));

  test('route files exist', () => {
    // Keep the route inventory floor current while the loop below checks every
    // discovered module, including newer modules added after the original count.
    expect(files.length).toBeGreaterThanOrEqual(54);
  });

  test.each(files)('%s has no bare authenticate-only route lines', (file) => {
    if (file === 'v1.js') return; // Phase 26: v1 remounts the internal guarded chains verbatim.
    if (file === 'mcp.js') return; // Phase 27: authenticates via the oauth service; every tool call still re-runs the internal guarded chains.
    const content = fs.readFileSync(path.join(ROUTES_DIR, file), 'utf8');
    const lines = content.split('\n');
    for (const line of lines) {
      if (!/router\.(get|post|put|delete)\s*\(/.test(line)) continue;
      // Public routes are the explicit exception: /login (no authenticate).
      if (file === 'auth.js' && /router\.post\('\/login'/.test(line)) continue;
      // Logout-all, change-password and /me concern only req.user.id: authenticated self-service, not a business permission.
      if (file === 'auth.js' && /router\.(post\('\/(logout-all|change-password)'|get\('\/me')/.test(line)) {
        expect(line).toMatch(/\bauthenticate\b/);
        expect(line).toMatch(/\bauthorizeSelfSession\(\)/);
        continue;
      }
      if (file === 'media.js' && /router\.get\('\/:fileName'/.test(line)) continue; // Resource-level access is checked by canAccessMedia.
      expect(line).toMatch(/\bauthenticate\b/);
      expect(line).toMatch(/\bauthorize\b/);
    }
  });
});

describe('existing role guards are untouched (coarse filter preserved)', () => {
  test('hr.js guards: employee create/edit and leave approval carry hr_manager (B2 audit); deletion stays owner|admin', () => {
    const content = fs.readFileSync(path.join(ROUTES_DIR, 'hr.js'), 'utf8');
    // B2: the canonical hr_manager holds hr create/edit (0031), so the coarse lists on
    // POST/PUT /employees and PUT /leaves/:id gained it (leave also owner_ceo and coo, 0105); employee deletion has no
    // canonical hr delete grant and stays a bare owner|admin list.
    expect(content).toMatch(/router\.post\('\/employees',\s*authenticate,\s*authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*,\s*['"]hr_manager['"]\s*\)/);
    expect(content).toMatch(/router\.put\('\/employees\/:id',\s*authenticate,\s*authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*,\s*['"]hr_manager['"]\s*\)/);
    expect(content).toMatch(/router\.put\('\/leaves\/:id',\s*authenticate,\s*authorize\('owner', 'admin', 'hr_manager', 'owner_ceo', 'coo'\)/);
    const bareOwnerAdminCount = (content.match(/authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*\)/g) || []).length;
    expect(bareOwnerAdminCount).toBe(1); // DELETE /employees/:id only
  });

  test('payroll.js: finance and HR prepare (POST), owner|admin delete', () => {
    const content = fs.readFileSync(path.join(ROUTES_DIR, 'payroll.js'), 'utf8');
    expect(content).toMatch(/authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*,\s*['"]finance_manager['"]\s*,\s*['"]hr_manager['"]\s*\)/);
    expect(content).toMatch(/authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*\)/);
  });

  test('auth.js register retains owner|admin', () => {
    const content = fs.readFileSync(path.join(ROUTES_DIR, 'auth.js'), 'utf8');
    expect(content).toMatch(/authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*\)/);
  });

  test('users.js retains owner|admin on management routes and guards the preview demo mode with it', () => {
    const content = fs.readFileSync(path.join(ROUTES_DIR, 'users.js'), 'utf8');
    expect(content).toMatch(/router\.post\('\/preview\/:role',\s*authenticate,\s*authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*\)/);
    const ownerAdminCount = (content.match(/authorize\(\s*['"]owner['"]\s*,\s*['"]admin['"]\s*\)/g) || []).length;
    expect(ownerAdminCount).toBe(7); // GET /, GET /preview/roles, GET /preview/matrix, GET /:id, PUT /:id, DELETE /:id, POST /preview/:role
  });
});
