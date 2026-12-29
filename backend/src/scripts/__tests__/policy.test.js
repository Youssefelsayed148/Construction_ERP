// Unit tests for the Phase 4 policy-evaluation service (services/policy.js).
//
// All tests inject a stub query function — no live database required. The
// stub returns the joined USER_POLICY_SQL row shape:
//   { role_key, project_id, organization_id, perm_module, perm_action }

const policy = require('../../services/policy');

// ---------------------------------------------------------------------------
// Stub query builders
// ---------------------------------------------------------------------------

// rows are keyed by user id; each entry is a list of joined policy rows.
function stubQuery(userRows) {
  return async (sql, params) => {
    if (/FROM\s+user_project_roles/i.test(sql)) {
      return { rows: userRows[params[0]] || [] };
    }
    if (/FROM\s+roles/i.test(sql)) {
      return { rows: userRows[params[0]] || [] };
    }
    if (/INSERT INTO\s+audit_events/i.test(sql)) {
      return { rows: [{ id: 1 }] };
    }
    throw new Error(`stubQuery: unexpected SQL: ${sql.slice(0, 80)}`);
  };
}

const internalFull = (roleKey, projects = []) => {
  const rows = [];
  for (const pid of projects) {
    rows.push({ role_key: roleKey, project_id: pid, organization_id: 1, perm_module: '*', perm_action: '*' });
  }
  rows.push({ role_key: roleKey, project_id: null, organization_id: 1, perm_module: '*', perm_action: '*' });
  for (const flag of ['see_internal_cost', 'see_client_value', 'see_subcontract_value']) {
    rows.push({ role_key: roleKey, project_id: null, organization_id: 1, perm_module: '*', perm_action: flag });
  }
  return rows;
};

// External consultant: view on project modules, bound to project 1 only.
const consultantRows = [
  ...['projects', 'boq', 'qhse', 'docs', 'work-orders', 'documents'].flatMap((m) => [
    { role_key: 'consultant', project_id: 1, organization_id: 2, perm_module: m, perm_action: 'view' },
  ]),
  // No company-wide row — external users stay project-bound.
];

const clientRows = [
  ...['projects', 'docs', 'qhse', 'boq'].flatMap((m) => [
    { role_key: 'client', project_id: 7, organization_id: 3, perm_module: m, perm_action: 'view' },
  ]),
  { role_key: 'client', project_id: 7, organization_id: 3, perm_module: '*', perm_action: 'see_client_value' },
];

const subcontractorRows = [
  { role_key: 'subcontractor', project_id: 7, organization_id: 4, perm_module: 'subcontractors', perm_action: 'view' },
  { role_key: 'subcontractor', project_id: 7, organization_id: 4, perm_module: '*', perm_action: 'see_subcontract_value' },
];

const USERS = {
  1: internalFull('owner'),
  2: internalFull('admin'),
  3: internalFull('site_supervisor', [1]),
  4: consultantRows,
  5: clientRows,
  6: subcontractorRows,
  7: [], // migration incomplete
};

const query = stubQuery(USERS);

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

describe('policy.evaluate — internal roles (parity path)', () => {


});

describe('policy.evaluate — external roles (isolation path)', () => {






});

// ---------------------------------------------------------------------------
// Visibility flags
// ---------------------------------------------------------------------------

describe('policy visibility flags', () => {
  test('internal roles hold all three lenses', async () => {
    const d = await policy.evaluate({ user: { id: 1, role: 'owner' }, module: 'costing', action: 'view' }, { query });
    expect(d.flags).toEqual({
      see_internal_cost: true,
      see_client_price: true,
      see_subcontractor_price: true,
    });
  });

  test('client sees client price but never internal cost or subcontractor price', async () => {
    const d = await policy.evaluate({ user: { id: 5, role: 'client' }, module: 'projects', action: 'view', projectId: 7 }, { query });
    expect(d.flags.see_client_price).toBe(true);
    expect(d.flags.see_internal_cost).toBe(false);
    expect(d.flags.see_subcontractor_price).toBe(false);
  });

  test('subcontractor sees subcontractor price only', async () => {
    const d = await policy.evaluate({ user: { id: 6, role: 'subcontractor' }, module: 'subcontractors', action: 'view', projectId: 7 }, { query });
    expect(d.flags).toEqual({
      see_internal_cost: false,
      see_client_price: false,
      see_subcontractor_price: true,
    });
  });

  test('visibilityFlags() helper works independently of a module/action', async () => {
    const flags = await policy.visibilityFlags({ id: 5, role: 'client' }, { query });
    expect(flags.see_client_price).toBe(true);
    expect(flags.see_internal_cost).toBe(false);
  });

});

// ---------------------------------------------------------------------------
// Legacy fallback
// ---------------------------------------------------------------------------

describe('policy.evaluate — no role assignment is denied (Phase 1.2)', () => {

});

// ---------------------------------------------------------------------------
// hasPermission — the hardcoded-bypass replacement primitive
// ---------------------------------------------------------------------------

describe('policy.hasPermission', () => {


});

// ---------------------------------------------------------------------------
// listGrants — approvals /pending module scoping
// ---------------------------------------------------------------------------

describe('policy.listGrants', () => {
  test('reports the policy source with raw grants', async () => {
    const out = await policy.listGrants({ id: 5, role: 'client' }, { query });
    expect(out.source).toBe('policy');
    expect(out.grants.some((g) => g.perm_module === 'projects' && g.perm_action === 'view')).toBe(true);
  });

  test('returns no grants for a user with no role rows', async () => {
    const out = await policy.listGrants({ id: 7, role: 'staff' }, { query });
    expect(out.source).toBe('policy');
    expect(out.grants).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Request-shaped evaluation
// ---------------------------------------------------------------------------

describe('policy.evaluateRequest', () => {







  test('maps HTTP methods to policy actions', () => {
    expect(policy.actionFromRequest({ method: 'GET' })).toBe('view');
    expect(policy.actionFromRequest({ method: 'POST' })).toBe('create');
    expect(policy.actionFromRequest({ method: 'PUT' })).toBe('edit');
    expect(policy.actionFromRequest({ method: 'DELETE' })).toBe('delete');
  });

  test('req.params.id is only trusted as a project on the projects mount (ID-guess rule)', () => {
    expect(policy.extractProjectId({ params: { id: 5 } }, 'projects')).toBe(5);
    expect(policy.extractProjectId({ params: { id: 5 } }, 'invoices')).toBeNull();
  });

  test.each([
    ['warehouses', '/:id/movements', { id: '14' }, /FROM warehouses WHERE id/i],
    ['finance-ledger', '/invoices/:id/transition', { id: '15' }, /FROM invoices WHERE id/i],
    ['handover', '/claims/:id/status', { id: '16' }, /FROM warranty_claims WHERE id/i],
    ['quantities', '/measurements/:id/review', { id: '17' }, /FROM quantity_measurements WHERE id/i],
    ['organizations', '/team/:userProjectRoleId', { userProjectRoleId: '18' }, /FROM user_project_roles WHERE id/i],
  ])('resolves %s record routes before authorization', async (module, routePath, params, expectedSql) => {
    const calls = [];
    const context = await policy.resolveProjectContext(
      { route: { path: routePath }, params, query: {}, body: {} },
      module,
      async (sql, values) => { calls.push({ sql, values }); return { rows: [{ project_id: 7 }] }; }
    );
    expect(context).toEqual({ projectId: 7, recordScoped: true, recordFound: true });
    expect(calls[0].sql).toMatch(expectedSql);
    expect(calls[0].values).toEqual([params.id ?? params.userProjectRoleId]);
  });

  test.each([[7, true], [8, false]])('organization team creation on project %s respects the assigned project', async (projectId, allowed) => {
    const decision = await policy.evaluateRequest({
      baseUrl: '/api/organizations', route: { path: '/team' }, method: 'POST',
      params: {}, query: {}, body: { project_id: projectId }, user: { id: 42, role: 'project_manager' },
    }, { query: async () => ({ rows: [{ role_key: 'project_manager', project_id: 7, perm_module: 'team', perm_action: 'create' }] }) });
    expect(decision.allowed).toBe(allowed);
    expect(decision.project_id).toBe(projectId);
  });

  test('resolves nested warehouse movement ownership through its warehouse', async () => {
    const context = await policy.resolveProjectContext(
      { route: { path: '/movements/:id/reverse' }, params: { id: '22' }, query: {}, body: {} },
      'warehouses',
      async (sql, values) => {
        expect(sql).toMatch(/stock_movements sm JOIN warehouses w/i);
        expect(values).toEqual(['22']);
        return { rows: [{ project_id: 3 }] };
      }
    );
    expect(context.projectId).toBe(3);
  });

  test('uses named record parameters for location dashboards', async () => {
    const context = await policy.resolveProjectContext(
      { route: { path: '/locations/:locationId/dashboard' }, params: { locationId: '31' }, query: {}, body: {} },
      'quantities',
      async (sql, values) => {
        expect(sql).toMatch(/FROM project_locations WHERE id/i);
        expect(values).toEqual(['31']);
        return { rows: [{ project_id: 4 }] };
      }
    );
    expect(context.projectId).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Preview-as-role demo mode
// ---------------------------------------------------------------------------

describe('policy.evaluateForRole (preview-as-role)', () => {
  const roleQuery = async (sql) => {
    if (/FROM\s+roles/i.test(sql)) {
      // role grants for the previewed consultant role
      return { rows: consultantRows.map((r) => ({ perm_module: r.perm_module, perm_action: r.perm_action })) };
    }
    if (/FROM\s+user_project_roles/i.test(sql)) {
      return { rows: [{ project_id: 1 }, { project_id: 2 }] };
    }
    throw new Error('unexpected SQL');
  };

  test('an admin previewing consultant sees the consultant view of costing (denied)', async () => {
    const d = await policy.evaluateForRole('consultant', { module: 'costing', action: 'view' }, { query: roleQuery });
    expect(d.allowed).toBe(false);
  });

  test('previewing consultant can read consultant-visible modules', async () => {
    const d = await policy.evaluateForRole('consultant', { module: 'projects', action: 'view' }, { query: roleQuery });
    expect(d.allowed).toBe(true);
  });

  test('previewing an external role on an unassigned project fails closed', async () => {
    const d = await policy.evaluateForRole('consultant', { module: 'projects', action: 'view', projectId: 3, actorScopedProjects: [1, 2] }, { query: roleQuery });
    expect(d.allowed).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Audit trail helper
// ---------------------------------------------------------------------------

describe('policy.recordAuditEvent', () => {
  test('writes entity/entity_id/action/before/after/user/project with JSON payloads', async () => {
    const captured = [];
    const q = async (sql, params) => {
      captured.push({ sql: sql.replace(/\s+/g, ' '), params });
      return { rows: [{ id: 9 }] };
    };
    const out = await policy.recordAuditEvent({
      entity: 'user', entityId: 5, action: 'preview_as_role',
      before: null, after: { preview_role: 'consultant' },
      userId: 1, projectId: null,
    }, { query: q });
    expect(out.id).toBe(9);
    expect(captured[0].sql).toMatch(/INSERT INTO\s+audit_events/i);
    expect(captured[0].sql).toMatch(/"before"/);
    expect(captured[0].sql).toMatch(/"after"/);
    expect(JSON.parse(captured[0].params[4])).toEqual({ preview_role: 'consultant' });
    expect(captured[0].params[5]).toBe(1);
  });
});

describe('policy.recordScopeRule', () => {
  const rule = (method, path) => policy.recordScopeRule({ method, route: { path } }, 'subcontractors');
  test('a rule that reads the record from the body applies to the create, not to the list on the same path', () => {
    expect(rule('POST', '/verifications')).not.toBeNull();
    expect(rule('POST', '/certificates')).not.toBeNull();
    expect(rule('GET', '/verifications')).toBeNull();
    expect(rule('GET', '/verifications/:contractId')).not.toBeNull();
  });
});
