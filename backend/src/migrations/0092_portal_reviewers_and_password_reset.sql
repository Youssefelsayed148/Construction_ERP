-- 1. consultant_reviewer: the review action of the consultant portal (WIR result, variation / certificate / instruction
--    recommendation) is checked as consultant.approve or consultant.reject. Migration 0072 gave the reviewer only
--    view and submit, so no reviewer could record a recommendation. No other consultant route uses these two actions.
-- Additive and idempotent.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM roles r
  JOIN permissions p ON p.module = 'consultant' AND p.action IN ('approve', 'reject')
 WHERE r.key = 'consultant_reviewer'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 2. An administrator may set a temporary password; the account can then do nothing but choose its own.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
