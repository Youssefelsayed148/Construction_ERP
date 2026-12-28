// Role access snapshot (read-only): which role may call which API route, taken from the real Express app and the
// seeded policy of the connected database. Nothing is written to the database.
//
//   node src/scripts/access-snapshot.js --out before.json            write a snapshot
//   node src/scripts/access-snapshot.js --compare before.json        print every (route, role) gained or lost, exit 1 if any
//   node src/scripts/access-snapshot.js --matrix                     modules each role can view / act on (Markdown)
//
// A route counts as open to a role when the external-portal cage, the route's coarse role list and the role's grants all
// allow it. Record scoping (which project's record) depends on data and is covered by the scope tests, not here.
// /api/v1 and /api/mcp authenticate tokens with their own scopes and are left out.
'use strict';

const fs = require('fs');
const auth = require('../middleware/auth');
const policy = require('../services/policy');

const mountOf = (layer) => {
  const src = layer.regexp && layer.regexp.source;
  if (!src || layer.regexp.fast_slash) return '';
  const match = src.match(/^\^(.*?)\\\/\?\(\?=\\\/\|\$\)$/);
  return match ? match[1].replace(/\\\//g, '/').replace(/\\(.)/g, '$1') : '';
};

function collectRoutes(app) {
  const routes = [];
  const walk = (stack, base, inherited) => {
    let guards = inherited;
    for (const layer of stack) {
      if (layer.route) {
        const own = layer.route.stack.filter((h) => h.name === 'authorizeMiddleware');
        for (const method of Object.keys(layer.route.methods)) {
          const list = [...guards, ...own.filter((h) => !h.method || h.method === method).map((h) => h.handle)];
          for (const routePath of [].concat(layer.route.path)) {
            routes.push({ method: method.toUpperCase(), base, routePath: String(routePath), guards: list });
          }
        }
      } else if (layer.name === 'router' && layer.handle.stack) {
        walk(layer.handle.stack, base + mountOf(layer), guards);
      } else if (layer.name === 'authorizeMiddleware') {
        guards = [...guards, layer.handle];
      }
    }
  };
  walk(app._router.stack, '', []);
  return routes.filter((r) => r.base.startsWith('/api') && !/^\/api\/(v1|mcp)(\/|$)/.test(r.base) && r.guards.length);
}

function routeOpenTo(route, role, grants) {
  const req = {
    method: route.method, baseUrl: route.base, originalUrl: route.base + route.routePath, path: route.routePath,
    route: { path: route.routePath }, policyRoute: route.routePath, params: {}, query: {}, body: {}, user: { id: 0, role },
  };
  if (!auth.externalPortalAllowed(req)) return false;
  const mount = policy.moduleFromRequest(req);
  const module = policy.effectiveModule(req, mount);
  const action = policy.effectiveAction(req, mount);
  if (!grants.some((g) => policy.grantMatches(g.perm_module, g.perm_action, module, action))) return false;
  const inList = auth.coarseRoleAllowed || ((list, r) => list.length === 0 || list.includes(r));
  return route.guards.every((guard) => inList(guard.authorizeRoles, role));
}

async function buildSnapshot(app, query) {
  const roles = (await query('SELECT key FROM roles ORDER BY key')).rows.map((r) => r.key);
  const routes = collectRoutes(app);
  const snapshot = {};
  for (const route of routes) snapshot[`${route.method} ${route.base}${route.routePath}`] = [];
  for (const role of roles) {
    const grants = await policy.loadRoleGrants(role, query);
    for (const route of routes) {
      const list = snapshot[`${route.method} ${route.base}${route.routePath}`];
      if (!list.includes(role) && routeOpenTo(route, role, grants)) list.push(role);
    }
  }
  return snapshot;
}

function compareSnapshots(before, after) {
  const changes = [];
  for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const was = before[key] || []; const now = after[key] || [];
    const gained = now.filter((r) => !was.includes(r)); const lost = was.filter((r) => !now.includes(r));
    if (gained.length || lost.length) changes.push({ route: key, gained, lost, newRoute: !before[key], removedRoute: !after[key] });
  }
  return changes;
}

async function matrix(query) {
  const rows = (await query(`SELECT r.key, p.module, array_agg(p.action ORDER BY p.action) AS actions FROM roles r
    JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id GROUP BY r.key, p.module ORDER BY r.key, p.module`)).rows;
  const byRole = {};
  for (const row of rows) (byRole[row.key] ??= []).push(`${row.module} (${[].concat(row.actions).join(', ')})`);
  return ['| Role | Modules and actions |', '|---|---|', ...Object.entries(byRole).map(([role, list]) => `| ${role} | ${list.join('; ')} |`)].join('\n');
}

async function main(argv) {
  const { pool, query } = require('../config/database');
  const value = (flag) => { const i = argv.indexOf(flag); return i === -1 ? null : argv[i + 1]; };
  let exitCode = 0;
  try {
    if (argv.includes('--matrix')) { console.log(await matrix(query)); return 0; }
    const snapshot = await buildSnapshot(require('../../server').app, query);
    if (value('--out')) fs.writeFileSync(value('--out'), JSON.stringify(snapshot, null, 1));
    console.log(`access snapshot: ${Object.keys(snapshot).length} guarded routes`);
    if (value('--compare')) {
      const changes = compareSnapshots(JSON.parse(fs.readFileSync(value('--compare'), 'utf8')), snapshot);
      for (const c of changes) {
        console.log(`${c.newRoute ? 'NEW ' : c.removedRoute ? 'REMOVED ' : ''}${c.route}${c.gained.length ? `  +${c.gained.join(',')}` : ''}${c.lost.length ? `  -${c.lost.join(',')}` : ''}`);
      }
      console.log(`changed routes: ${changes.length}`);
      exitCode = changes.length ? 1 : 0;
    }
  } finally { await pool.end().catch(() => {}); }
  return exitCode;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => process.exit(code)).catch((error) => { console.error(error.message); process.exit(1); });
}

module.exports = { collectRoutes, routeOpenTo, buildSnapshot, compareSnapshots };
