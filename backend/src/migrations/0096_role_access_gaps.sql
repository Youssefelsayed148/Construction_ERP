-- Grants the approved role table needs and no earlier migration gave. Additive and idempotent.
CREATE TEMP TABLE _0096_grants (role_key text, module text, action text) ON COMMIT DROP;
INSERT INTO _0096_grants
SELECT r, m, a FROM (VALUES
  -- tabs in the approved table
  (ARRAY['procurement_officer'], 'projects', ARRAY['view']),
  (ARRAY['accountant_ap'], 'invoices', ARRAY['view']),
  (ARRAY['accountant_ar'], 'expenses', ARRAY['view']),
  (ARRAY['contracts_manager'], 'boq', ARRAY['view']),
  -- CEO and COO: every screen, and the decisions they may take over with a written reason
  (ARRAY['owner_ceo','coo'], 'agent', ARRAY['view']),
  (ARRAY['owner_ceo','coo'], 'approval-limits', ARRAY['view','edit']),
  (ARRAY['owner_ceo','coo'], 'v1', ARRAY['view','create','edit','delete']),
  (ARRAY['owner_ceo','coo'], 'costing', ARRAY['create','edit']),
  (ARRAY['owner_ceo','coo'], 'qhse', ARRAY['approve','reject']),
  (ARRAY['owner_ceo','coo'], 'work-orders', ARRAY['approve']),
  (ARRAY['owner_ceo','coo'], 'users', ARRAY['delete']),
  (ARRAY['owner_ceo','coo'], 'procurement', ARRAY['see_supplier_value']),
  -- RFI and submittal chains: read the replies and take the internal steps (consultantEngine names the role per step)
  (ARRAY['owner_ceo','coo','projects_director','project_manager','construction_manager','site_manager','site_engineer','technical_office_engineer','qa_qc_manager'], 'consultant', ARRAY['respond'])
) AS g(roles, m, actions), unnest(g.roles) AS r, unnest(g.actions) AS a;

-- Everyone who could read or answer them so far keeps doing so.
INSERT INTO _0096_grants
SELECT DISTINCT r.key, 'consultant', 'respond'
  FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
 WHERE p.module = 'consultant' AND p.action IN ('view', 'create');

INSERT INTO permissions (module, action)
SELECT DISTINCT module, action FROM _0096_grants ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, p.id
  FROM _0096_grants g JOIN roles r ON r.key = g.role_key
  JOIN permissions p ON p.module = g.module AND p.action = g.action
ON CONFLICT (role_id, permission_id) DO NOTHING;
