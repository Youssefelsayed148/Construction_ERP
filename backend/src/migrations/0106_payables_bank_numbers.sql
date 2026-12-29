-- Owner approval of 2026-12-29: the payables accountant reads full bank account numbers. Additive and idempotent.
-- organizations:view_full_bank_accounts is reading only; changing an account stays with manage_bank_accounts.
INSERT INTO permissions (module, action) VALUES ('organizations', 'view_full_bank_accounts') ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, f.id
  FROM roles r CROSS JOIN permissions f
 WHERE f.module = 'organizations' AND f.action = 'view_full_bank_accounts'
   AND (r.key = 'accountant_ap' OR EXISTS (
     SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = r.id AND p.module = 'organizations' AND p.action = 'manage_bank_accounts'))
ON CONFLICT (role_id, permission_id) DO NOTHING;
