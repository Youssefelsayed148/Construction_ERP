-- Owner approvals of 2026-12-29. Additive and idempotent.
-- warehouses:manage is new: adding or editing a warehouse and moving stock between warehouses. It is separate from
-- warehouses:create/edit, which also post stock movements, reservations and low-stock levels.
CREATE TEMP TABLE _0100_grants (role_key text, module text, action text) ON COMMIT DROP;
INSERT INTO _0100_grants
SELECT r, m, a FROM (VALUES
  (ARRAY['owner_ceo','coo'], 'auth', 'create'),                                      -- create user accounts
  (ARRAY['owner_ceo','coo','project_manager'], 'warehouses', 'manage'),
  (ARRAY['site_manager','site_engineer'], 'locations', 'create'),
  (ARRAY['project_manager','contracts_manager'], 'commercial', 'void'),              -- withdraw claims, close guarantees and insurances
  (ARRAY['accountant_ap','accountant_ar'], 'finance-ledger', 'void')                 -- void credit notes, cancel payment batches
) AS g(roles, m, a), unnest(g.roles) AS r;

-- Whoever could already do both keeps doing so.
INSERT INTO _0100_grants
SELECT r.key, 'warehouses', 'manage'
  FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
 WHERE p.module = 'warehouses' AND p.action IN ('create', 'edit')
 GROUP BY r.key HAVING COUNT(DISTINCT p.action) = 2;

INSERT INTO permissions (module, action)
SELECT DISTINCT module, action FROM _0100_grants ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, p.id
  FROM _0100_grants g JOIN roles r ON r.key = g.role_key
  JOIN permissions p ON p.module = g.module AND p.action = g.action
ON CONFLICT (role_id, permission_id) DO NOTHING;
