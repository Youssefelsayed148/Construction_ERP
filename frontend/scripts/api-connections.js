#!/usr/bin/env node
// Every API call of the frontend must reach a route the backend really mounts, with the right method.
//
//   node scripts/api-connections.js            report; exit 1 on a call with no route
//   node scripts/api-connections.js --json     every resolved call and every route (for further analysis)
//   node scripts/api-connections.js --src DIR  check another source folder (used by the test)
//
// Calls: each source file is parsed and the URL and method of every apiFetch/apiJson/apiBody/fetch/useApiClient call are
// worked out by following variables, conditions, wrapper functions, component props and configuration objects back to
// the literals they come from. Routes: the Express application itself is loaded (no database connection is opened) and
// its routers are walked, so mount order, aliases and /api/v1 are the real ones.
// A call that cannot be worked out is an error too, unless CHECKED_BY_HAND explains it.
'use strict';

const fs = require('fs');
const path = require('path');

const FRONTEND = path.resolve(__dirname, '..');
const BACKEND = path.resolve(FRONTEND, '../backend');
// The parser comes with react-scripts here and with jest in the backend, whichever is installed.
const load = (name) => require(require.resolve(name, { paths: [FRONTEND, BACKEND] }));
const { parse } = load('@babel/parser');
const traverseModule = load('@babel/traverse');
const traverse = traverseModule.default || traverseModule;

// Calls whose address only exists at run time, with the routes they reach. Every route named here must still exist.
// Key: '<file> <METHOD> <address as reported>', with the file that makes the call or the shared one it goes through.
const inventoryDocuments = (method, rest = '') => ['issues', 'returns', 'adjustments'].map((type) => `${method} /api/inventory/${type}${rest}`);
const DECISIONS = ['procurement/pr/:id/decide', 'procurement/po/:id/decide', 'procurement/award-recommendations/:id/decide', 'procurement/invoices/:id/workflow/decide', 'commercial/variations/:id/decide', 'commercial/payment-certificates/:id/decide'].map((route) => `POST /api/${route}`);
const APPROVALS = ['PUT /api/approvals/:id/approve', 'PUT /api/approvals/:id/reject'];
const ADMIN_LISTS = ['projects', 'users', 'clients', 'subcontractors', 'assets', 'costing/codes', 'boq/items/:projectId', 'subcontractors/contracts/:projectId', 'v1/openapi.json'].map((route) => `GET /api/${route}`);
const CHECKED_BY_HAND = {
  // Stored files: the API returns their /uploads/<name> address with the record.
  'components/ProtectedMedia.js GET `${API_BASE_URL}${fileUrl}`': ['GET /uploads/:fileName'],
  // The type comes from TYPES of the page, which knows these three only.
  'pages/StockDocuments.js GET /api/inventory/{…}': inventoryDocuments('GET'),
  'pages/StockDocuments.js POST /api/inventory/{…}': inventoryDocuments('POST'),
  'pages/StockDocuments.js GET /api/inventory/{…}/{…}': inventoryDocuments('GET', '/:id'),
  'pages/StockDocuments.js PUT /api/inventory/{…}/{…}': inventoryDocuments('PUT', '/:id'),
  'pages/StockDocuments.js POST /api/inventory/{…}/{…}/post': inventoryDocuments('POST', '/:id/post'),
  'pages/StockDocuments.js POST /api/inventory/{…}/{…}/void': inventoryDocuments('POST', '/:id/void'),
  // The API sends the address with each task: DECISION_ROUTES in backend/src/services/actionService.js.
  'pages/mywork/TodoTab.js PUT `${path}/${decision}`': APPROVALS,
  'pages/mywork/TodoTab.js PUT /api/{…}/approve': APPROVALS.slice(0, 1),
  'pages/mywork/TodoTab.js PUT /api/{…}/reject': APPROVALS.slice(1),
  'pages/mywork/TodoTab.js POST apiUrl(path)': DECISIONS,
  'pages/mywork/TodoTab.js POST /api/{…}': DECISIONS,
  'pages/mywork/ShortcutBar.js GET `/projects?limit=${PAGE}&offset=${current?.rows.length || 0}`': ['GET /api/projects'],
  // The lists of LOOKUPS and CHECKLISTS in the same file.
  'pages/admin/AdminFields.js GET `${path}?limit=${PAGE}&offset=${offset}`': ADMIN_LISTS,
  'pages/admin/AdminFields.js GET /api/{…}': ADMIN_LISTS,
};

const ANY = '\u0000'; // a part of an address known only at run time
const UNKNOWN = { k: 'unknown' };
const UNDEFINED = { k: 'lit', v: undefined };
const LIMIT = 200; // alternatives kept for one expression

// ---------------------------------------------------------------- routes

function loadRoutes() {
  process.env.APP_ENV = 'test'; // server.js then does not read .env
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'route-listing-only-never-signs-anything';
  const { app } = require(path.join(BACKEND, 'server.js'));
  const routes = [];
  const mountOf = (layer) => {
    const source = layer.regexp.source.replace('\\/?(?=\\/|$)', '').replace(/^\^/, '').replace(/\\\//g, '/').replace(/\\([-.])/g, '$1');
    if (/[()[\]*+?|^$]/.test(source.replace(/^\/\?$/, ''))) throw new Error(`Mount path not understood: ${layer.regexp}`);
    return source === '/' ? '' : source;
  };
  const walk = (stack, prefix) => stack.forEach((layer) => {
    if (layer.route) {
      for (const one of [].concat(layer.route.path)) for (const method of Object.keys(layer.route.methods)) {
        routes.push({ method: method.toUpperCase(), path: `${prefix}${one}`.replace(/(.)\/$/, '$1'), mount: prefix, routePath: one, handlers: layer.route.stack.map((entry) => entry.handle) });
      }
    } else if (layer.handle && layer.handle.stack) walk(layer.handle.stack, prefix + mountOf(layer));
  });
  walk(app._router.stack, '');
  return routes;
}

// 'exact' when the address reaches the route whatever its run-time parts are; 'maybe' when a run-time part would have
// to equal a fixed word of the route.
function matchRoute(address, route) {
  const parts = address.split('/').slice(1);
  const pattern = route.path.split('/').slice(1);
  if (parts.length !== pattern.length) return null;
  let kind = 'exact';
  for (let i = 0; i < parts.length; i += 1) {
    if (pattern[i].startsWith(':')) {
      const rule = /\((.+)\)$/.exec(pattern[i]);
      if (!parts[i] || (rule && !parts[i].includes(ANY) && !new RegExp(`^(?:${rule[1]})$`).test(parts[i]))) return null;
    } else if (parts[i] !== pattern[i]) {
      if (!parts[i].includes(ANY)) return null;
      const like = new RegExp(`^${parts[i].split(ANY).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      if (!like.test(pattern[i])) return null;
      kind = 'maybe';
    }
  }
  return kind;
}

// ---------------------------------------------------------------- source files

function sourceFiles(root) {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.jsx?$/.test(entry.name) && !/\.(test|spec)\.jsx?$/.test(entry.name) && entry.name !== 'setupTests.js' ? [full] : [];
  });
}

class NeedsCaller extends Error {
  constructor(fn) { super('needs caller'); this.fn = fn; }
}

function createProgram(root) {
  const files = new Map();
  for (const file of sourceFiles(root)) {
    const code = fs.readFileSync(file, 'utf8');
    const ast = parse(code, { sourceType: 'module', plugins: ['jsx'] });
    const info = { file, code, name: path.relative(root, file).replace(/\\/g, '/'), exports: {}, calls: [], jsx: [] };
    traverse(ast, {
      Program(p) { info.program = p; p.setData('info', info); },
      ExportNamedDeclaration(p) {
        const d = p.get('declaration');
        if (d.isFunctionDeclaration()) info.exports[d.node.id.name] = d;
        else if (d.isVariableDeclaration()) d.get('declarations').forEach((one) => { if (one.node.id.type === 'Identifier') info.exports[one.node.id.name] = one.get('init'); });
        p.get('specifiers').forEach((one) => {
          if (p.node.source) info.exports[one.node.exported.name] = { from: p.node.source.value, name: one.node.local ? one.node.local.name : 'default' };
          else info.exports[one.node.exported.name] = one.get('local');
        });
      },
      ExportDefaultDeclaration(p) { info.exports.default = p.get('declaration'); },
      CallExpression(p) { info.calls.push(p); },
      JSXOpeningElement(p) { info.jsx.push(p); },
    });
    files.set(file, info);
  }
  const resolveFile = (from, source) => {
    if (!source.startsWith('.')) return null;
    const base = path.resolve(path.dirname(from), source);
    return [base, `${base}.js`, `${base}.jsx`, path.join(base, 'index.js')].map((one) => files.get(one)).find(Boolean) || null;
  };
  const exported = (info, name, seen = 0) => {
    const found = info && info.exports[name];
    if (!found) return null;
    if (found.from) return seen < 5 ? exported(resolveFile(info.file, found.from), found.name, seen + 1) : null;
    return found;
  };
  return { files, resolveFile, exported };
}

const infoOf = (p) => p.scope.getProgramParent().path.getData('info');
const textOf = (p) => infoOf(p).code.slice(p.node.start, p.node.end).replace(/\s+/g, ' ');
const isFunction = (p) => p.isFunctionDeclaration() || p.isArrowFunctionExpression() || p.isFunctionExpression() || p.isObjectMethod();

// ---------------------------------------------------------------- working out values

function createEvaluator(program) {
  const seenLiterals = new Set();
  let outer = new Map(); // parameters bound to the caller being examined

  const withConditions = (values, conditions) => values.map((value) => join(value, conditions)).filter(Boolean);
  function join(value, conditions) {
    if (!conditions || !Object.keys(conditions).length) return value;
    const merged = { ...value.c };
    for (const [key, wanted] of Object.entries(conditions)) {
      if (key in merged && merged[key] !== wanted) return null;
      merged[key] = wanted;
    }
    return { ...value, c: merged };
  }
  const unique = (values) => {
    const seen = new Set();
    return values.filter((value) => {
      if (value.k !== 'str' && value.k !== 'lit') return true;
      const key = JSON.stringify([value.k, value.s, String(value.v), value.c]);
      return seen.has(key) ? false : seen.add(key);
    }).slice(0, LIMIT);
  };
  const asText = (value) => (value.k === 'str' ? value.s : value.k === 'lit' && ['number', 'boolean'].includes(typeof value.v) ? String(value.v) : ANY);
  const truth = (value) => {
    if (value.k === 'str') return value.s === '' ? false : value.s.replace(new RegExp(ANY, 'g'), '') ? true : null;
    if (value.k === 'lit') return Boolean(value.v);
    return ['obj', 'fn', 'arr'].includes(value.k) ? true : null;
  };
  const concat = (lists) => lists.map(present).reduce((all, list) => unique(all.flatMap((left) => list.flatMap((right) => {
    const both = join({ k: 'str', s: left.s + asText(right), c: left.c }, right.c);
    return both ? [both] : [];
  }))), [{ k: 'str', s: '', c: {} }]);
  const present = (values) => values.filter((value) => !value.absent);

  // The outcome of a condition: known, or remembered under its text so that two uses of it stay consistent.
  function branches(test, env) {
    if (test.isUnaryExpression({ operator: '!' })) return branches(test.get('argument'), env).map(({ is, c }) => ({ is: !is, c }));
    if (test.isBinaryExpression() && ['===', '==', '!==', '!='].includes(test.node.operator)) {
      const out = [];
      for (const left of evaluate(test.get('left'), env)) for (const right of evaluate(test.get('right'), env)) {
        const a = left.k === 'str' && !left.s.includes(ANY) ? left.s : left.k === 'lit' ? left.v : UNKNOWN;
        const b = right.k === 'str' && !right.s.includes(ANY) ? right.s : right.k === 'lit' ? right.v : UNKNOWN;
        const c = join(join({ c: {} }, left.c) || { c: {} }, right.c);
        if (!c) continue;
        if (a !== UNKNOWN && b !== UNKNOWN) out.push({ is: (a === b) === test.node.operator.startsWith('='), c: c.c });
        else return undecided(test);
      }
      if (out.length) return out;
    }
    if (test.isLogicalExpression({ operator: '&&' })) {
      return branches(test.get('left'), env).flatMap((left) => (left.is ? branches(test.get('right'), env).flatMap((right) => {
        const c = join({ c: left.c }, right.c);
        return c ? [{ is: right.is, c: c.c || {} }] : [];
      }) : [left]));
    }
    if (test.isCallExpression() && test.get('callee').isIdentifier({ name: 'Boolean' })) return branches(test.get('arguments')[0], env);
    if (test.isIdentifier()) { // const isEdit = Boolean(item)
      const binding = test.scope.getBinding(test.node.name);
      const init = binding && binding.constant && binding.path.isVariableDeclarator() && binding.path.get('id').isIdentifier() && binding.path.get('init');
      if (init && (init.isUnaryExpression({ operator: '!' }) || init.isBinaryExpression() || init.isLogicalExpression({ operator: '&&' }) || (init.isCallExpression() && init.get('callee').isIdentifier({ name: 'Boolean' })))) return branches(init, env);
    }
    const decided = (values, decide) => {
      const outcomes = values.map((value) => ({ value, is: decide(value) }));
      const mixed = new Set(outcomes.map(({ is }) => is)).size > 1;
      return outcomes.flatMap(({ value, is }) => undecided(test).filter((one) => is === null || one.is === is).flatMap((one) => {
        const c = mixed || is === null ? join({ c: value.c || {} }, one.c) : { c: value.c };
        return c ? [{ is: one.is, c: c.c || {} }] : [];
      }));
    };
    if (test.isIdentifier() || test.isMemberExpression()) return decided(evaluate(test, env), truth);
    if (test.isCallExpression() && test.get('callee').isMemberExpression() && test.node.callee.property.name === 'startsWith') {
      const wanted = evaluate(test.get('arguments')[0], env)[0];
      return decided(present(evaluate(test.get('callee.object'), env)), (value) => (value.k === 'str' && !value.s.startsWith(ANY) ? value.s.startsWith(wanted.s) : null));
    }
    return undecided(test);
  }
  const undecided = (test) => {
    const key = `${infoOf(test).name}:${textOf(test)}`;
    return [{ is: true, c: { [key]: true } }, { is: false, c: { [key]: false } }];
  };

  // The conditions of the if statements around a node, up to its function.
  function conditionsAround(p, until) {
    const c = {};
    for (let at = p; at && at !== until && !isFunction(at); at = at.parentPath) {
      if (at.parentPath && at.parentPath.isIfStatement() && at.key !== 'test') {
        let test = at.parentPath.get('test'); let wanted = at.key === 'consequent';
        while (test.isUnaryExpression({ operator: '!' })) { test = test.get('argument'); wanted = !wanted; }
        c[`${infoOf(test).name}:${textOf(test)}`] = wanted;
      }
    }
    return c;
  }

  // The same for a call, with the conditions worked out: [] when it can never run for the caller being examined.
  function reached(p) {
    let states = [{ c: {} }];
    for (let at = p; at && !isFunction(at) && !at.isProgram(); at = at.parentPath) {
      const up = at.parentPath;
      if (!up || !(((up.isIfStatement() || up.isConditionalExpression()) && at.key !== 'test') || (up.isLogicalExpression({ operator: '&&' }) && at.key === 'right'))) continue;
      const wanted = at.key !== 'alternate';
      const outcomes = branches(up.get(up.isLogicalExpression() ? 'left' : 'test'), null).filter(({ is }) => is === wanted);
      states = states.flatMap((state) => outcomes.map(({ c }) => join(state, c)).filter(Boolean)).slice(0, LIMIT);
    }
    return states;
  }

  let property = function property(values, key) {
    return values.flatMap((value) => {
      if (value.k === 'obj') {
        const found = withConditions(objectProperty(value, key), value.c);
        // One entry of a configuration object that simply does not have this setting.
        return value.entry ? found.map((one) => (one.k === 'lit' && one.v === undefined ? { ...one, absent: true } : one)) : found;
      }
      if (value.k === 'fixed') return value.known[key] ? value.known[key]() : [UNKNOWN];
      if (value.k === 'list') return withConditions(key === null ? value.items.flatMap((one) => one()) : /^\d+$/.test(key) ? (value.items[key] ? value.items[key]() : [UNDEFINED]) : [UNKNOWN], value.c);
      if (value.k === 'lit' && value.v == null) return []; // reading a property of nothing: this never runs
      if (value.k === 'arr' && value.path) {
        if (key !== null && !/^\d+$/.test(key)) return [{ ...UNKNOWN, c: value.c }]; // length, find, map...
        const elements = value.path.get('elements').filter((one) => one.node);
        const wanted = key !== null ? [elements[Number(key)]].filter(Boolean) : elements;
        const found = wanted.flatMap((one) => evaluate(one, value.env));
        return withConditions(found.length || key !== null ? found : [UNKNOWN], value.c); // a list that starts empty
      }
      return [{ ...UNKNOWN, c: value.c }];
    });
  };
  // key null: any property, each remembered so that config.update and config.updateMethod come from the same entry.
  const spreading = new Set();
  function objectProperty({ path: object, env }, key, label) {
    if (!object) return [UNKNOWN];
    const members = [...object.get('properties')].reverse();
    if (key === null) {
      return members.flatMap((member) => (member.isSpreadElement() ? [UNKNOWN] : withConditions(memberValue(member, env).map((one) => (one.k === 'obj' ? { ...one, entry: true } : one)), { [label]: textOf(member.get('key')) })));
    }
    for (const member of members) {
      if (member.isSpreadElement()) {
        if (spreading.has(member.node)) return [UNKNOWN]; // body = { ...body, more }
        spreading.add(member.node);
        let spread;
        try { spread = evaluate(member.get('argument'), env).map((one) => (one.k === 'obj' ? { ...one, found: objectProperty(one, key) } : one)); } finally { spreading.delete(member.node); }
        const found = spread.flatMap((one) => {
          if (one.k === 'obj') return withConditions(one.found, one.c);
          return one.k === 'lit' ? [{ ...UNDEFINED, c: one.c }] : [{ ...UNKNOWN, c: one.c }];
        });
        const missing = found.filter((one) => one.k === 'lit' && one.v === undefined);
        if (!missing.length && found.length) return found;
        const rest = objectProperty({ path: { get: () => members.slice(members.indexOf(member) + 1).reverse() }, env }, key);
        return [...found.filter((one) => !missing.includes(one)), ...missing.flatMap((one) => withConditions(rest, one.c))];
      }
      const name = member.node.key.name ?? member.node.key.value;
      if (!member.node.computed && String(name) === key) return memberValue(member, env);
    }
    return [UNDEFINED];
  }
  const memberValue = (member, env) => (member.isObjectMethod() ? [{ k: 'fn', path: member, env }] : evaluate(member.get('value'), env));

  function lookup(binding, env) {
    for (let at = env; at; at = at.up) if (at.has.has(binding)) return at.has.get(binding);
    return outer.get(binding);
  }

  // Gives each parameter of a function the matching argument.
  function bindPattern(target, pattern, source) {
    if (pattern.isAssignmentPattern()) {
      const fallback = pattern.get('right');
      return bindPattern(target, pattern.get('left'), () => source().flatMap((value) => (value.k === 'lit' && value.v === undefined ? withConditions(evaluate(fallback, null), value.c) : [value])));
    }
    if (pattern.isIdentifier()) target.set(pattern.scope.getBinding(pattern.node.name), source);
    else if (pattern.isObjectPattern()) pattern.get('properties').forEach((one) => {
      if (one.isRestElement()) bindPattern(target, one.get('argument'), () => [UNKNOWN]);
      else bindPattern(target, one.get('value'), () => property(source(), one.node.key.name ?? one.node.key.value));
    });
    else if (pattern.isArrayPattern()) pattern.get('elements').forEach((one, index) => { if (one.node) bindPattern(target, one, () => property(source(), String(index))); });
    else if (pattern.isRestElement()) bindPattern(target, pattern.get('argument'), () => [UNKNOWN]);
    return undefined;
  }

  function callFunction(fn, args) {
    if (depth > 25) return [UNKNOWN];
    depth += 1;
    try {
      const has = new Map();
      fn.path.get('params').forEach((param, index) => bindPattern(has, param, args[index] || (() => [UNDEFINED])));
      const env = { has, up: fn.env };
      const body = fn.path.get('body');
      if (!body.isBlockStatement()) return evaluate(body, env);
      const results = [];
      body.traverse({
        Function(p) { p.skip(); },
        ReturnStatement(p) { results.push(...(p.node.argument ? withConditions(evaluate(p.get('argument'), env), conditionsAround(p, body)) : [UNDEFINED])); },
      });
      return results.length ? unique(results) : [UNDEFINED];
    } finally { depth -= 1; }
  }
  let depth = 0;

  const opening = new Set();
  function fromBinding(binding, env) {
    const p = binding.path;
    const bound = lookup(binding, env);
    if (bound) {
      if (opening.has(bound)) return [UNKNOWN]; // a component or function that calls itself
      opening.add(bound);
      try { return bound(); } finally { opening.delete(bound); }
    }
    if (binding.kind === 'param') throw new NeedsCaller(p.isFunction() ? p : p.findParent((one) => one.isFunction()));
    if (binding.kind === 'module') {
      const source = p.parent.source.value;
      const target = program.resolveFile(infoOf(p).file, source);
      const name = p.isImportDefaultSpecifier() ? 'default' : p.isImportSpecifier() ? p.node.imported.name : null;
      const found = target && name && program.exported(target, name);
      return found ? evaluate(found, null) : [UNKNOWN];
    }
    if (p.isFunctionDeclaration()) return [{ k: 'fn', path: p, env }];
    if (!p.isVariableDeclarator()) return [UNKNOWN];
    if (p.parentPath.parentPath.isForOfStatement()) return fromPattern(p.get('id'), binding, () => evaluate(p.parentPath.parentPath.get('right'), env).flatMap((value) => property([value], null)));
    const init = p.get('init');
    if (!p.get('id').isIdentifier()) return fromPattern(p.get('id'), binding, () => evaluate(init, env));
    const values = init.node ? evaluate(init, env) : [UNDEFINED];
    if (binding.constant) return values;
    // Reassigned: the first value stands where none of the conditional assignments ran.
    const writes = binding.constantViolations.filter((one) => one.isAssignmentExpression());
    let first = values; const later = [];
    for (const write of writes) {
      const c = conditionsAround(write);
      const right = write.node.operator === '=' ? evaluate(write.get('right'), env) : write.node.operator === '+=' ? concat([values, evaluate(write.get('right'), env)]) : [UNKNOWN];
      later.push(...withConditions(right, c));
      const keys = Object.keys(c);
      if (keys.length === 1) first = withConditions(first, { [keys[0]]: !c[keys[0]] });
      else if (!keys.length) first = [];
    }
    return unique([...first, ...later]);
  }
  function fromPattern(pattern, binding, source) {
    const init = pattern.parentPath.isVariableDeclarator() && pattern.parentPath.get('init');
    const hook = init && init.isCallExpression() && (init.node.callee.name || init.node.callee.property?.name);
    if (hook === 'useState' && pattern.isArrayPattern() && pattern.node.elements[0]?.name === binding.identifier.name) return stateValues(pattern, init);
    const has = new Map();
    bindPattern(has, pattern, source);
    const found = has.get(binding);
    return found ? found() : [UNKNOWN];
  }

  // A state variable: its first value and everything its setter is given.
  const reading = new Set();
  function stateValues(pattern, init) {
    if (reading.has(pattern.node)) return [UNKNOWN];
    reading.add(pattern.node);
    try {
      const first = init.get('arguments')[0];
      const values = !first ? [UNDEFINED] : first.isFunction() ? callFunction({ path: first, env: null }, []) : evaluate(first, null).map(fixed);
      const setter = pattern.node.elements[1] && pattern.scope.getBinding(pattern.node.elements[1].name);
      const saved = outer;
      for (const ref of setter ? setter.referencePaths : []) {
        const given = ref.key === 'callee' ? ref.parentPath.get('arguments')[0] : null;
        if (!given) { values.push(UNKNOWN); continue; }
        if (given.isFunction()) { // derived from the previous value
          if (values.every((value) => value.k === 'lit')) values.push(UNKNOWN);
          continue;
        }
        outer = new Map();
        try { perCaller(() => evaluate(given, null).map((value) => (['obj', 'arr'].includes(value.k) ? fixed(value) : value)), given).forEach(({ result }) => values.push(...result)); } finally { outer = saved; }
      }
      return unique(values).map((value) => ({ ...chosen(value), c: {} }));
    } finally { reading.delete(pattern.node); }
  }
  const chosen = (value) => (value.k === 'str' && value.s === '' ? { ...value, s: ANY } : value); // '' is a choice not made yet
  // An object kept in state is read after its creator returned: its text fields are worked out now.
  const fixed = (value) => {
    if (value.k !== 'obj') return value;
    const known = Object.create(null);
    value.path.get('properties').forEach((one) => { if (one.isObjectProperty() && !one.node.computed) { const list = evaluate(one.get('value'), value.env).map(chosen); known[one.node.key.name ?? one.node.key.value] = () => list; } });
    return { k: 'fixed', known, c: value.c };
  };

  let nested = 0; // values that depend on themselves end here
  function evaluate(p, env) {
    if (nested > 60) return [UNKNOWN];
    nested += 1;
    try { return evaluateNode(p, env); } finally { nested -= 1; }
  }
  function evaluateNode(p, env) {
    const { node } = p;
    switch (node.type) {
      case 'StringLiteral': seenLiterals.add(node); return [{ k: 'str', s: node.value, c: {} }];
      case 'NumericLiteral': case 'BooleanLiteral': return [{ k: 'lit', v: node.value }];
      case 'NullLiteral': return [{ k: 'lit', v: null }];
      case 'TemplateLiteral': {
        seenLiterals.add(node);
        const parts = node.quasis.flatMap((quasi, index) => [
          [{ k: 'str', s: quasi.value.cooked, c: {} }],
          ...(index < node.expressions.length ? [evaluate(p.get(`expressions.${index}`), env)] : []),
        ]);
        return concat(parts);
      }
      case 'BinaryExpression': return node.operator === '+' ? concat([evaluate(p.get('left'), env), evaluate(p.get('right'), env)]) : [UNKNOWN];
      case 'ConditionalExpression':
        return unique(branches(p.get('test'), env).flatMap(({ is, c }) => withConditions(evaluate(p.get(is ? 'consequent' : 'alternate'), env), c)));
      case 'LogicalExpression': {
        const left = evaluate(p.get('left'), env);
        const right = () => evaluate(p.get('right'), env);
        return unique(left.flatMap((value) => {
          const is = node.operator === '??' ? (value.k === 'lit' ? value.v != null : value.k === 'unknown' ? null : true) : truth(value);
          if (node.operator === '||' && is === null && p.get('right').isStringLiteral({ value: '' })) return [value];
          if (node.operator === '&&') return is === false ? [value] : is ? withConditions(right(), value.c) : [...withConditions(right(), value.c), { k: 'str', s: '', c: value.c }];
          return is ? [value] : is === false ? withConditions(right(), value.c) : [value, ...withConditions(right(), value.c)];
        }));
      }
      case 'ParenthesizedExpression': case 'ExpressionStatement': return evaluate(p.get('expression'), env);
      case 'AwaitExpression': return evaluate(p.get('argument'), env);
      case 'JSXExpressionContainer': return evaluate(p.get('expression'), env);
      case 'ObjectExpression': return [{ k: 'obj', path: p, env }];
      case 'ArrayExpression': return [{ k: 'arr', path: p, env }];
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration': return [{ k: 'fn', path: p, env }];
      case 'Identifier': {
        if (node.name === 'undefined') return [UNDEFINED];
        const binding = p.scope.getBinding(node.name);
        return binding ? fromBinding(binding, env) : [UNKNOWN];
      }
      case 'MemberExpression': case 'OptionalMemberExpression': {
        const objects = evaluate(p.get('object'), env);
        if (!node.computed) return property(objects, node.property.name);
        const label = `${infoOf(p).name}:${textOf(p.get('object'))}[${textOf(p.get('property'))}]`;
        return evaluate(p.get('property'), env).flatMap((key) => {
          const fixed = key.k === 'str' && !key.s.includes(ANY) ? key.s : key.k === 'lit' && typeof key.v === 'number' ? String(key.v) : null;
          return withConditions(objects.flatMap((object) => (fixed === null && object.k === 'obj' ? objectProperty(object, null, label) : property([object], fixed))), key.c);
        });
      }
      case 'CallExpression': case 'OptionalCallExpression': return evaluateCall(p, env);
      case 'UnaryExpression': return node.operator === 'typeof' ? evaluate(p.get('argument'), env).map((value) => ({ fn: { k: 'str', s: 'function' }, str: { k: 'str', s: 'string' }, obj: { k: 'str', s: 'object' } }[value.k] || (value.k === 'lit' ? { k: 'str', s: typeof value.v } : UNKNOWN))).map((value, index) => ({ ...value, c: evaluate(p.get('argument'), env)[index]?.c || {} })) : [UNKNOWN];
      default: return [UNKNOWN];
    }
  }

  function evaluateCall(p, env) {
    const callee = p.get('callee');
    const args = p.get('arguments');
    const name = callee.isIdentifier() ? callee.node.name : callee.isMemberExpression() && !callee.node.computed ? callee.node.property.name : null;
    if (['encodeURIComponent', 'String', 'Number'].includes(name) || name === 'freeze') return args[0] ? evaluate(args[0], env).map((value) => (['str', 'obj', 'arr', 'lit'].includes(value.k) ? value : { k: 'str', s: ANY, c: value.c })) : [UNKNOWN];
    if (name === 'useCallback') return evaluate(args[0], env);
    if (name === 'useMemo') return evaluate(args[0], env).flatMap((fn) => (fn.k === 'fn' ? callFunction(fn, []) : [UNKNOWN]));
    if (name === 'entries' && callee.isMemberExpression() && callee.get('object').isIdentifier({ name: 'Object' })) return evaluate(args[0], env).map((value) => ({ k: 'list', items: entriesOf(value), c: value.c }));
    if (callee.isMemberExpression() && ['filter', 'slice', 'sort', 'reverse', 'concat'].includes(name)) return evaluate(callee.get('object'), env);
    if (callee.isMemberExpression() && name === 'split' && args[0].isStringLiteral()) {
      return evaluate(callee.get('object'), env).flatMap((value) => (value.k === 'str' ? [{ k: 'list', c: value.c, items: value.s.split(args[0].node.value).map((part) => () => [{ k: 'str', s: part, c: {} }]) }] : value.k === 'lit' ? [] : [UNKNOWN]));
    }
    if (name === 'stringify') return [{ k: 'json', path: args[0], env }];
    if (callee.isMemberExpression() && ['toLowerCase', 'toUpperCase', 'trim'].includes(name)) return evaluate(callee.get('object'), env).map((value) => (value.k === 'str' && !value.s.includes(ANY) ? { ...value, s: value.s[name]() } : UNKNOWN));
    if (name === 'lazyPage') {
      const source = /import\('([^']+)'\)/.exec(textOf(p));
      const target = source && program.resolveFile(infoOf(p).file, source[1]);
      const page = target && program.exported(target, 'default');
      return page ? evaluate(page, null) : [UNKNOWN];
    }
    let functions;
    try { functions = evaluate(callee, env); } catch (error) { if (!(error instanceof NeedsCaller)) throw error; return [UNKNOWN]; }
    return unique(functions.flatMap((fn) => (fn.k === 'lit' && fn.v == null ? [] : fn.k === 'fn' && !fn.path.node.async && !fn.path.node.generator
      ? withConditions(callFunction(fn, args.map((arg) => () => (arg.isSpreadElement() ? [UNKNOWN] : evaluate(arg, env)))), fn.c) : [{ ...UNKNOWN, c: fn.c }])));
  }

  const entriesOf = (value) => (value.k !== 'obj' ? [() => [UNKNOWN]] : value.path.get('properties').flatMap((member) => (member.isSpreadElement()
    ? evaluate(member.get('argument'), value.env).flatMap(entriesOf)
    : [() => [{ k: 'list', c: {}, items: [() => [{ k: 'str', s: String(member.node.key.name ?? member.node.key.value), c: {} }], () => memberValue(member, value.env)] }]])));

  // ---- who calls a function, and with what

  function namesOf(fn) { // bindings and exports that hold this function
    let at = fn;
    while (at.parentPath && at.parentPath.isCallExpression() && at.listKey === 'arguments' && at.key === 0 && ['useCallback', 'memo', 'forwardRef'].includes(at.parent.callee.name || at.parent.callee.property?.name)) at = at.parentPath;
    if (at.isFunctionDeclaration() && at.node.id) return { binding: at.parentPath.scope.getBinding(at.node.id.name), top: at };
    if (at.parentPath.isVariableDeclarator() && at.key === 'init' && at.parentPath.get('id').isIdentifier()) return { binding: at.scope.getBinding(at.parent.id.name), top: at };
    return { binding: null, top: at };
  }

  function references(binding) {
    const own = binding.referencePaths.slice();
    const info = infoOf(binding.path);
    const names = Object.entries(info.exports).filter(([, one]) => !one.from && (one.node === binding.path.node || (binding.path.isVariableDeclarator() && one.node === binding.path.node.init)
      || (one.isIdentifier && one.isIdentifier() && one.node.name === binding.identifier.name))).map(([name]) => name);
    if (!names.length) return own;
    for (const other of program.files.values()) {
      for (const [, candidate] of Object.entries(other.program.scope.bindings)) {
        const wanted = candidate.path;
        if (candidate.kind === 'module') {
          const name = wanted.isImportDefaultSpecifier() ? 'default' : wanted.isImportSpecifier() ? wanted.node.imported.name : null;
          if (name && names.includes(name) && program.resolveFile(other.file, wanted.parent.source.value) === info) own.push(...candidate.referencePaths);
        } else if (names.includes('default') && wanted.isVariableDeclarator() && wanted.get('init').isCallExpression() && wanted.node.init.callee.name === 'lazyPage') {
          const source = /import\('([^']+)'\)/.exec(textOf(wanted.get('init')));
          if (source && program.resolveFile(other.file, source[1]) === info) own.push(...candidate.referencePaths);
        }
      }
    }
    return own;
  }

  // Each caller as { at, args: [() => values] }; null args when the call is made by React or by code not followed.
  function callersOf(fn) {
    const { binding, top } = namesOf(fn);
    const holder = top.parentPath;
    if (!binding && holder.isCallExpression() && top.listKey === 'arguments' && holder.get('callee').isMemberExpression()
      && ['map', 'forEach', 'filter', 'flatMap', 'some', 'find', 'every'].includes(holder.node.callee.property.name)) {
      return [{ at: holder, args: [() => evaluate(holder.get('callee.object'), null).flatMap((value) => property([value], null)), () => [UNKNOWN]] }];
    }
    if (!binding && holder.isJSXExpressionContainer()) return throughProp(holder);
    if (!binding) return [];
    return references(binding).flatMap((ref) => {
      const { parentPath } = ref;
      if ((parentPath.isCallExpression() || parentPath.isOptionalCallExpression()) && ref.key === 'callee') return [{ at: parentPath, args: argumentsOf(parentPath) }];
      if (parentPath.isJSXOpeningElement()) return [{ at: parentPath, args: [() => [propsOf(parentPath)]] }];
      if (parentPath.isJSXExpressionContainer()) return throughProp(parentPath);
      if (parentPath.isArrayExpression() || (parentPath.isJSXClosingElement && parentPath.isJSXClosingElement())) return [];
      return [];
    });
  }
  const argumentsOf = (call) => call.get('arguments').map((arg) => () => (arg.isSpreadElement() ? [UNKNOWN] : evaluate(arg, null)));
  const propsOf = (element) => ({ k: 'props', element });
  // <Child onSave={fn}>: the calls Child makes through that prop.
  function throughProp(container) {
    const attribute = container.parentPath;
    if (!attribute.isJSXAttribute() || !attribute.parentPath.get('name').isJSXIdentifier()) return [];
    const child = attribute.scope.getBinding(attribute.parent.name.name);
    const values = child ? fromBinding(child, null) : [];
    const event = [{ at: attribute, args: [() => [UNKNOWN]] }];
    if (!values.length || values[0].k !== 'fn') return event;
    const [param] = values[0].path.get('params');
    if (!param || !param.isObjectPattern()) return event;
    const prop = param.get('properties').find((one) => one.isObjectProperty() && one.node.key.name === attribute.node.name.name);
    const local = prop && (prop.get('value').isIdentifier() ? prop.node.value.name : prop.get('value').isAssignmentPattern() ? prop.node.value.left.name : null);
    const uses = local ? values[0].path.scope.getBinding(local).referencePaths : [];
    const calls = uses.filter((ref) => ref.key === 'callee').map((ref) => ({ at: ref.parentPath, args: argumentsOf(ref.parentPath) }));
    return calls.length ? calls : event;
  }
  const elementProperty = (element, key) => {
    const attributes = element.get('attributes');
    const found = attributes.find((one) => one.isJSXAttribute() && one.node.name.name === key);
    if (found) return found.node.value ? evaluate(found.get('value'), null) : [{ k: 'lit', v: true }];
    return attributes.some((one) => one.isJSXSpreadAttribute()) ? [UNKNOWN] : [UNDEFINED];
  };
  const plainProperty = property;
  property = (values, key) => values.flatMap((value) => (value.k === 'props' ? elementProperty(value.element, key) : plainProperty([value], key)));

  // Runs `work`; whenever it needs a parameter, repeats it once per caller of that function.
  function perCaller(work, at, level = 0, chain = []) {
    try { return [{ at, chain, result: work(chain) }]; } catch (error) {
      if (!(error instanceof NeedsCaller)) throw error;
      const saved = outer;
      const params = error.fn.get('params');
      const run = (args, where, frames) => {
        outer = new Map(saved);
        params.forEach((param, index) => bindPattern(outer, param, args[index] || (() => [UNDEFINED])));
        try { return perCaller(work, where, level + 1, frames); } finally { outer = saved; }
      };
      let callers = [];
      if (level < 8) {
        try { callers = callersOf(error.fn); } catch (inner) { if (!(inner instanceof NeedsCaller)) throw inner; }
      }
      // A caller already on the way here is recursion (a retry): nothing new to learn from it.
      if (!callers.length) return run(params.map(() => () => [UNKNOWN]), at, chain);
      return callers.flatMap((caller) => run(caller.args, caller.at, [...chain, caller.at]));
    }
  }

  return { evaluate, property: (values, key) => property(values, key), perCaller, reached, seenLiterals, join };
}

// ---------------------------------------------------------------- calls

const CLIENT_FILE = 'services/apiClient.js';
const CLIENT_CALLS = new Set(['apiFetch', 'apiJson', 'apiBody']);

function isApiCall(p) {
  const callee = p.get('callee');
  if (callee.isMemberExpression()) return callee.get('object').isIdentifier({ name: 'window' }) && callee.node.property.name === 'fetch';
  if (!callee.isIdentifier()) return false;
  const binding = p.scope.getBinding(callee.node.name);
  if (!binding) return callee.node.name === 'fetch';
  if (binding.kind === 'module') return binding.path.isImportSpecifier() && CLIENT_CALLS.has(binding.path.node.imported.name);
  if (binding.path.isVariableDeclarator()) return binding.path.get('init').isCallExpression() && binding.path.node.init.callee.name === 'useApiClient';
  // An injectable client: ({ fetchImpl = window.fetch }) => fetchImpl(url)
  return binding.kind === 'param' && /[Ff]etch(?:Impl|Fn)?$/.test(callee.node.name);
}

// '/api/...' without the host and the query string; null when the address does not show an API path.
function addressOf(text) {
  const [pathPart, query] = text.split('?');
  const at = pathPart.indexOf('/api/');
  if (at < 0 || pathPart.slice(0, at).replace(new RegExp(ANY, 'g'), '').replace(/^https?:\/\/[^/]*/, '')) return null;
  // A run-time part glued to a fixed word ("/documents*") is an optional query string or suffix.
  return { path: pathPart.slice(at).replace(/\/$/, ''), query: query || '' };
}

function collectCalls(root) {
  const program = createProgram(root);
  const evaluator = createEvaluator(program);
  const calls = []; const unresolved = [];
  const lineOf = (p) => `${infoOf(p).name}:${p.node.loc.start.line}`;
  for (const info of program.files.values()) {
    if (info.name === CLIENT_FILE || info.name === 'hooks/useApiClient.js') continue;
    for (const call of info.calls.filter(isApiCall)) {
      const [input, options] = call.get('arguments');
      const before = calls.length + unresolved.length;
      const results = evaluator.perCaller((chain) => {
        // A frame whose condition depends on an even earlier caller is taken as always reached.
        const states = [call, ...chain].reduce((all, frame) => {
          let here;
          try { here = evaluator.reached(frame); } catch (error) { if (!(error instanceof NeedsCaller)) throw error; return all; }
          return all.flatMap((state) => here.map((one) => evaluator.join(state, one.c)).filter(Boolean)).slice(0, LIMIT);
        }, [{ c: {} }]);
        const urls = evaluator.evaluate(input, null);
        const settings = options ? evaluator.evaluate(options, null) : [{ k: 'lit', v: undefined }];
        return { states, urls, settings: settings.map((one) => ({ one, methods: one.k === 'lit' ? [{ k: 'str', s: 'GET', c: one.c }] : evaluator.property([one], 'method'), body: one.k === 'lit' ? [] : evaluator.property([one], 'body') })) };
      }, call);
      for (const { at, chain, result } of results) {
        const frame = [...chain].reverse().find((one) => one.isCallExpression() && one.node.arguments[0] && one.get('arguments')[0].isTemplateLiteral()) || call;
        if (!result.urls.length && result.states.length) unresolved.push({ file: lineOf(at), sink: lineOf(call), method: null, argument: textOf(frame.get('arguments')[0]), path: null, why: 'address' });
        for (const url of result.urls.filter((one) => !one.absent && result.states.some((state) => evaluator.join(one, state.c)))) for (const setting of result.settings) for (const method of setting.methods) {
          const both = evaluator.join(url, { ...setting.one.c }) && evaluator.join(evaluator.join(url, { ...setting.one.c }), method.c);
          if (!both) continue;
          const verb = method.k === 'str' ? method.s.toUpperCase() : method.k === 'lit' && method.v === undefined ? 'GET' : null;
          const address = url.k === 'str' ? addressOf(url.s) : null;
          const entry = { file: lineOf(at), sink: lineOf(call), method: verb, argument: textOf(frame.get('arguments')[0]), c: both.c };
          if (!address || !verb || verb.includes(ANY)) unresolved.push({ ...entry, why: address ? 'method' : 'address', path: address ? address.path : null });
          else calls.push({ ...entry, ...address, bodies: setting.body });
        }
      }
      if (calls.length + unresolved.length === before) unresolved.push({ file: lineOf(call), sink: lineOf(call), method: null, argument: textOf(input), path: null, why: 'never reached' });
    }
  }
  // Addresses used without a client call: links, image sources, window.open.
  for (const info of program.files.values()) {
    if (info.name === CLIENT_FILE) continue;
    info.program.traverse({
      'StringLiteral|TemplateLiteral': (p) => {
        if (evaluator.seenLiterals.has(p.node) || p.parentPath.isImportDeclaration() || p.parentPath.isBinaryExpression()) return;
        if (p.parentPath.isCallExpression() && ['startsWith', 'includes'].includes(p.parent.callee.property?.name)) return;
        const raw = p.isStringLiteral() ? p.node.value : p.node.quasis.map((one) => one.value.cooked).join(ANY);
        if (!/\/api\//.test(raw) && !(p.isTemplateLiteral() && p.node.expressions[0]?.name === 'API_URL' && raw.startsWith(ANY))) return;
        for (const { at, result } of evaluator.perCaller(() => evaluator.evaluate(p, null), p)) for (const value of result) {
          const address = value.k === 'str' ? addressOf(value.s) : null;
          const entry = { file: lineOf(at), sink: lineOf(p), method: 'GET', argument: textOf(p), link: true };
          if (address) calls.push({ ...entry, ...address, bodies: [] }); else unresolved.push({ ...entry, why: 'address', path: null });
        }
      },
    });
  }
  return { calls, unresolved, program, evaluator };
}

const show = (text) => (text || '').split(ANY).join('{…}');

function check(root, routes = loadRoutes()) {
  const { calls, unresolved, ...rest } = collectCalls(root);
  const missing = []; const open = [...unresolved];
  for (const call of calls) {
    // An address may end in an optional run-time part (`/documents${query}`): the part is a query string.
    const forms = [call.path, ...(call.path.endsWith(ANY) && !call.path.endsWith(`/${ANY}`) ? [call.path.slice(0, -1)] : [])];
    const found = forms.flatMap((form) => routes.map((route) => ({ route, kind: matchRoute(form, route) })).filter((one) => one.kind));
    const right = found.filter((one) => one.route.method === call.method);
    const exact = right.find((one) => one.kind === 'exact');
    call.route = exact ? exact.route : null;
    if (exact) continue;
    if (right.length) open.push({ ...call, why: `one of ${[...new Set(right.map((one) => one.route.path))].slice(0, 6).join(', ')}` });
    else missing.push({ ...call, why: found.length ? `the route accepts ${[...new Set(found.map((one) => one.route.method))].join(', ')} only` : 'no such route' });
  }
  const once = (list) => [...new Map(list.map((one) => [`${one.file} ${one.method} ${one.path} ${one.why} ${one.argument}`, one])).values()];
  const known = new Set(routes.map((route) => `${route.method} ${route.path}`));
  const byHand = (one) => {
    const expected = [one.file, one.sink].map((file) => CHECKED_BY_HAND[`${file.replace(/:\d+$/, '')} ${one.method} ${one.path ? show(one.path) : one.argument}`]).find(Boolean);
    const gone = expected && expected.filter((route) => !known.has(route));
    if (gone && gone.length) missing.push({ ...one, why: `no longer a route: ${gone.join(', ')}` });
    return Boolean(expected);
  };
  const handled = open.filter(byHand); const left = open.filter((one) => !handled.includes(one));
  return { calls, missing: once(missing), unresolved: once(left), byHand: once(handled), routes, ...rest };
}

module.exports = { check, collectCalls, loadRoutes, matchRoute, ANY };

if (require.main === module) {
  const at = process.argv.indexOf('--src');
  const root = at > 0 ? path.resolve(process.argv[at + 1]) : path.join(FRONTEND, 'src');
  const report = check(root);
  if (process.argv.includes('--json')) {
    // Not writeSync: one call may write only part of a long answer into a pipe.
    process.stdout.write(`${JSON.stringify({ calls: report.calls.map(({ bodies, route, c, ...one }) => ({ ...one, path: show(one.path), query: show(one.query), route: route && `${route.method} ${route.path}` })),
      routes: report.routes.map(({ method, path: address }) => `${method} ${address}`) }, null, 1)}\n`);
  }
  const line = (one) => `  ${one.file}${one.sink && one.sink !== one.file ? ` (through ${one.sink})` : ''}  ${one.method || '?'} ${show(one.path) || one.argument}  (${one.why})\n`;
  if (report.missing.length) process.stderr.write(`Calls with no matching backend route:\n${report.missing.map(line).join('')}`);
  if (report.unresolved.length) process.stderr.write(`Calls that could not be worked out (connect them, or explain them in CHECKED_BY_HAND):\n${report.unresolved.map(line).join('')}`);
  const distinct = new Set(report.calls.map((one) => `${one.method} ${one.path}`)).size;
  if (!process.argv.includes('--json')) process.stdout.write(`API connections: ${distinct} different calls, ${report.missing.length} without a route, ${report.unresolved.length} not worked out, ${report.byHand.length} checked by hand; ${report.routes.length} backend routes.\n`);
  // The loaded application keeps timers, so exit explicitly, once what is queued for stdout has been written.
  const code = report.missing.length || report.unresolved.length ? 1 : 0;
  process.stdout.write('', () => process.exit(code));
}
