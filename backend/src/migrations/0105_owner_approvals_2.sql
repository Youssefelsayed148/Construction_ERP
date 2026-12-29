-- Second set of owner approvals of 2026-12-29. Additive and idempotent.
-- Every action below is new and narrow, so nobody gains the wider create/edit/approve of the module.
CREATE TEMP TABLE _0105_grants (role_key text, module text, action text) ON COMMIT DROP;
INSERT INTO _0105_grants
SELECT r, m, a FROM (VALUES
  (ARRAY['finance_manager'], 'subcontractors', 'pay'),                    -- mark a certified subcontractor certificate paid
  (ARRAY['owner_ceo','coo'], 'hr', 'decide_leave'),                       -- approve or reject leave
  (ARRAY['finance_manager'], 'organizations', 'manage_bank_accounts'),
  (ARRAY['accountant_ap'], 'organizations', 'view_bank_accounts'),
  (ARRAY['planning_engineer'], 'projects', 'edit_wbs'),                   -- add and change parts of the work breakdown
  (ARRAY['project_manager'], 'projects', 'delete_wbs')
) AS g(roles, m, a), unnest(g.roles) AS r;

-- Whoever could already do these keeps doing so (hr_manager edits organizations but was never a bank account editor).
INSERT INTO _0105_grants
SELECT DISTINCT r.key, n.module, n.action
  FROM (VALUES
    ('subcontractors', 'approve', 'pay'),
    ('hr', 'edit', 'decide_leave'),
    ('organizations', 'view', 'view_bank_accounts'),
    ('organizations', 'edit', 'manage_bank_accounts'),
    ('projects', 'edit', 'edit_wbs'),
    ('projects', 'delete', 'delete_wbs')
  ) AS n(module, had, action)
  JOIN permissions p ON p.module = n.module AND p.action = n.had
  JOIN role_permissions rp ON rp.permission_id = p.id
  JOIN roles r ON r.id = rp.role_id
 WHERE NOT (n.action = 'manage_bank_accounts' AND r.key = 'hr_manager');

INSERT INTO permissions (module, action)
SELECT DISTINCT module, action FROM _0105_grants ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, p.id
  FROM _0105_grants g JOIN roles r ON r.key = g.role_key
  JOIN permissions p ON p.module = g.module AND p.action = g.action
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- A wrong certificate that is not paid yet can be cancelled with a reason.
ALTER TABLE sub_payment_certificates ADD COLUMN IF NOT EXISTS cancelled_by INTEGER REFERENCES users(id);
ALTER TABLE sub_payment_certificates ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE sub_payment_certificates ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
-- Migration 0076 allowed draft, certified and paid only.
ALTER TABLE sub_payment_certificates DROP CONSTRAINT IF EXISTS sub_payment_certificates_status_check;
ALTER TABLE sub_payment_certificates ADD CONSTRAINT sub_payment_certificates_status_check
  CHECK (status IS NULL OR status IN ('draft', 'certified', 'paid', 'cancelled')) NOT VALID;
