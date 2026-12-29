// Static checks for the resource-derived module/action rules (Phase 5.1). The overrides are keyed on route
// paths, so a renamed route would silently stop matching; these tests pin them to the real routers.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'coverage-test-secret-xxxxxxxxxxxxxxxx';
const policy = require('../../services/policy');

const routesOf = (file) => require(`../../routes/${file}`).stack
  .filter((l) => l.route)
  .flatMap((l) => Object.keys(l.route.methods).map((m) => ({ method: m.toUpperCase(), path: l.route.path })));

describe('module overrides', () => {
  test('every site router route is module "site"; no projects router route is', () => {
    for (const r of routesOf('site')) expect([r.path, policy.effectiveModule({ policyRoute: r.path }, 'projects')]).toEqual([r.path, 'site']);
    for (const r of routesOf('projects')) expect([r.path, policy.effectiveModule({ policyRoute: r.path }, 'projects')]).toEqual([r.path, 'projects']);
  });

  test('MIR and GRN routes are "inventory"; PR, RFQ, PO and receiving routes are "procurement"', () => {
    const inventory = routesOf('procurement').filter((r) => policy.effectiveModule({ policyRoute: r.path }, 'procurement') === 'inventory').map((r) => `${r.method} ${r.path}`);
    // POST /mir/:id/supplier-collection (migration 0073, F3's C-PROC-002 rejected-delivery flow) closes out
    // a rejected MIR's supplier-collection status - same inventory domain as the rest of this list; the
    // expectation was simply never updated when that route was added (closeout T1, 2026-10-28).
    expect(inventory.sort()).toEqual([
      'GET /documents/grn/:id', 'POST /deliveries/:id/mir', 'POST /grn/:id/returns', 'POST /mir/:id/decide', 'POST /mir/:id/grn', 'POST /mir/:id/supplier-collection',
    ]);
    for (const p of ['/pr', '/pr/:id/decide', '/rfq', '/po/:id/issue', '/invoices', '/deliveries', '/deliveries/receiving']) {
      expect(policy.effectiveModule({ policyRoute: p }, 'procurement')).toBe('procurement');
    }
  });
});

describe('action overrides', () => {
  const MOUNT_FILES = {
    hr: 'hr', approvals: 'approvals', commercial: 'commercial', consultant: 'consultant', 'client-portal': 'client', docs: 'doccontrol', 'finance-ledger': 'financeLedger', handover: 'handover',
    procurement: 'procurement', projects: ['projects', 'project-setup'], qhse: 'qhse', subcontractors: 'subcontractors', 'work-orders': 'workorders', reports: 'reports',
    invoices: 'invoices', expenses: 'expenses', quantities: 'quantities', items: 'items', payments: 'payments', suppliers: 'suppliers', inventory: 'inventory', materials: 'materials', notifications: 'notifications', actions: 'actions', warehouses: 'warehouses', organizations: 'organizations',
  };

  test('every override matches a real route with that method', () => {
    for (const [mount, method, pattern] of policy.ACTION_OVERRIDES) {
      const hits = [].concat(MOUNT_FILES[mount]).flatMap(routesOf).filter((r) => r.method === method && pattern.test(r.path));
      expect([mount, String(pattern), hits.length > 0]).toEqual([mount, String(pattern), true]);
    }
  });

  test('actions resolve from the route, not the verb', () => {
    const act = (mount, method, path, params, body) => policy.effectiveAction({ method, policyRoute: path, params, body }, mount);
    expect(act('docs', 'POST', '/documents/:id/:action(approve|reject)', { action: 'approve' })).toBe('approve');
    expect(act('docs', 'POST', '/documents/:id/:action(approve|reject)', { action: 'reject' })).toBe('reject');
    expect(act('docs', 'POST', '/documents/:id/submit')).toBe('submit');
    expect(act('procurement', 'POST', '/po/:id/issue')).toBe('issue_financial_document');
    expect(act('procurement', 'GET', '/rfq/:id/comparison')).toBe('see_supplier_value');
    expect(act('procurement', 'GET', '/deliveries/receiving')).toBe('receive');
    expect(act('procurement', 'POST', '/deliveries')).toBe('receive');
    expect(act('procurement', 'POST', '/deliveries/:id/mir')).toBe('create');
    expect(act('docs', 'POST', '/rfis')).toBe('create');
    // a user's own notification feed: mark-read / retry are edits, since no canonical role holds notifications.create
    expect(act('notifications', 'POST', '/:id/read')).toBe('edit');
    expect(act('notifications', 'POST', '/deliveries/:id/retry')).toBe('edit');
    expect(act('notifications', 'POST', '/read-all')).toBe('edit');
    expect(act('actions', 'POST', '/:id/acknowledge')).toBe('respond');
    expect(act('actions', 'POST', '/:id/complete')).toBe('respond');
    expect(act('actions', 'POST', '/:id/delegate')).toBe('create');
    expect(act('warehouses', 'PUT', '/transfers/:id/cancel')).toBe(act('warehouses', 'PUT', '/transfers/:id/complete'));
    expect(act('warehouses', 'PUT', '/transfers/:id/cancel')).toBe('manage');
    expect(act('subcontractors', 'PUT', '/certificates/:id', null, { status: 'certified' })).toBe('approve');
    expect(act('subcontractors', 'PUT', '/certificates/:id', null, { status: 'paid' })).toBe('pay');
    expect(act('actions', 'POST', '/')).toBe('create');
    expect(act('consultant', 'POST', '/wirs/:id/result', null, { result: 'approved' })).toBe('approve');
    expect(act('consultant', 'POST', '/wirs/:id/result', null, { result: 'rejected' })).toBe('reject');
    expect(act('consultant', 'POST', '/variations/:id/recommendation', null, { decision: 'approve' })).toBe('approve');
    expect(act('consultant', 'POST', '/payment-certificates/:id/recommendation', null, { decision: 'reject' })).toBe('reject');
      expect(act('consultant', 'POST', '/instructions/:id/recommendation', null, { decision: 'approve' })).toBe('approve');
    expect(act('client-portal', 'POST', '/variations/:id/response', null, { decision: 'reject' })).toBe('reject');
    expect(act('client-portal', 'POST', '/variations/:id/response', null, { decision: 'approve' })).toBe('approve');
    expect(act('client-portal', 'POST', '/documents/:id/acknowledgement')).toBe('approve');
    expect(act('docs', 'GET', '/documents')).toBe('view');
    // voiding a financial record and restoring a master are not plain deletes/creates
    expect(act('payments', 'DELETE', '/:id')).toBe('void');
    expect(act('invoices', 'DELETE', '/:id')).toBe('void');
    expect(act('items', 'POST', '/:id/restore')).toBe('delete');
    expect(act('suppliers', 'POST', '/:id/restore')).toBe('delete');
    expect(act('items', 'DELETE', '/:id')).toBe('delete');
  });
});
