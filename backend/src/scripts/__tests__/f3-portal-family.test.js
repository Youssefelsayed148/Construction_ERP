'use strict';

// F3.1: canonical external roles share the portal data access of their legacy alias family, and are confined to
// that family's portal path exactly like the legacy key.
jest.mock('dotenv', () => ({ config: jest.fn() }));
process.env.JWT_SECRET = process.env.JWT_SECRET || 'f3-fixture-only-secret-longer-than-32';
jest.mock('../../config/database', () => ({ query: jest.fn(), pool: { query: jest.fn(), on: jest.fn() } }));

const fs = require('fs');
const path = require('path');
const { portalFamily, isExternalPortalRole } = require('../../services/portalFamily');
const { externalPortalAllowed } = require('../../middleware/auth');
const { canExternalViewDocument } = require('../../services/documentVisibility');
const clientEngine = require('../../services/clientEngine');

const FAMILIES = {
  client: ['client', 'client_executive', 'client_reviewer', 'pmc_manager'],
  consultant: ['consultant', 'consultant_coordinator', 'consultant_reviewer'],
  subcontractor: ['subcontractor', 'subcontractor_manager', 'subcontractor_site_engineer'],
  supplier: ['supplier', 'supplier_sales', 'testing_lab'],
};

describe.each(Object.entries(FAMILIES))('%s family', (family, roles) => {
  test.each(roles)('%s maps to its family', (role) => {
    expect(portalFamily(role)).toBe(family);
    expect(isExternalPortalRole(role)).toBe(true);
  });
});

test('internal roles and prototype keys are not external', () => {
  for (const role of ['owner', 'admin', 'project_manager', 'site_engineer', 'hr_manager', 'viewer', undefined, '__proto__', 'toString']) {
    expect(portalFamily(role)).toBeNull();
  }
});

describe('portal cage decision', () => {
  const req = (role, url, method = 'GET') => ({ user: { role }, originalUrl: url, method });
  test('legacy roles stay caged to their portal', () => {
    expect(externalPortalAllowed(req('client', '/api/client-portal/projects'))).toBe(true);
    expect(externalPortalAllowed(req('client', '/api/projects/1'))).toBe(false);
  });
  const PORTAL_PATH = { client: '/api/client-portal', consultant: '/api/consultant', subcontractor: '/api/portal/subcontractor', supplier: '/api/portal/supplier' };
  test.each(Object.entries(FAMILIES).flatMap(([family, roles]) => roles.map((role) => [role, family])))('%s reaches only the %s portal and the shared upload', (role, family) => {
    for (const [other, prefix] of Object.entries(PORTAL_PATH)) {
      expect([other, externalPortalAllowed(req(role, `${prefix}/dashboard?project_id=1`))]).toEqual([other, other === family]);
    }
    expect(externalPortalAllowed(req(role, '/api/documents/upload', 'POST'))).toBe(true);
    for (const url of ['/api/projects/1', '/api/boq/items/1', '/api/docs/documents', '/api/qhse/ncrs', '/api/warehouses', '/api/v1/projects', `${PORTAL_PATH[family]}-other`]) {
      expect([url, externalPortalAllowed(req(role, url))]).toEqual([url, false]);
    }
  });
  test('policy treats every portal-family role as external', () => {
    expect([...require('../../services/policy').EXTERNAL_ROLES].sort()).toEqual(Object.values(FAMILIES).flat().sort());
  });
});

test('document visibility follows the family, never the raw canonical key', () => {
  const doc = (portal_visibility, confidentiality = 'public') => ({ portal_visibility, confidentiality });
  expect(canExternalViewDocument(doc('client'), 'client_executive')).toBe(true);
  expect(canExternalViewDocument(doc('consultant'), 'consultant_reviewer')).toBe(true);
  expect(canExternalViewDocument(doc('subcontractor'), 'subcontractor_manager')).toBe(true);
  expect(canExternalViewDocument(doc('client'), 'consultant_coordinator')).toBe(false);
  expect(canExternalViewDocument(doc('internal'), 'client_executive')).toBe(false);
  expect(canExternalViewDocument(doc('client', 'internal'), 'client_executive')).toBe(false);
});

test('client decision gate admits the canonical client family and refuses others', async () => {
  const q = jest.fn().mockResolvedValue({ rows: [] });
  await expect(clientEngine.decideClientVariation(q, 1, { id: 1, role: 'client_executive' }, 'approve')).rejects.toMatchObject({ status: 404 });
  await expect(clientEngine.decideClientVariation(q, 1, { id: 1, role: 'consultant_coordinator' }, 'approve')).rejects.toMatchObject({ status: 403 });
});

test('migration 0072 grants exactly the planned portal pairs, additively', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../migrations/0072_canonical_external_portal_grants.sql'), 'utf8');
  for (const pair of [
    "('client_executive',            'client-portal', 'view')", "('client_reviewer',             'client-portal', 'view')", "('pmc_manager',                 'client-portal', 'view')",
    "('client_executive',            'client-portal', 'approve')", "('client_executive',            'client-portal', 'reject')",
    "('consultant_reviewer',         'qhse',          'view')", "('subcontractor_manager',       '*',             'see_subcontract_value')",
    "('subcontractor_site_engineer', 'subcontractors','view')",
  ]) expect(sql).toContain(pair);
  expect(sql).toMatch(/ON CONFLICT \(role_id, permission_id\) DO NOTHING/);
  expect(sql).not.toMatch(/\bDELETE\b|\bDROP\b|\bTRUNCATE\b/i);
});
