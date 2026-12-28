-- Receiving a delivery is its own action (hardening plan, owner approval of 2026-12-28): the storekeeper records what
-- arrived without the procurement grants, which carry supplier prices.
-- Additive and idempotent. Until now POST /procurement/deliveries was judged as inventory:create, so every role that
-- holds it keeps receiving. The procurement roles (procurement:create) get it too, except accounts payable and the
-- finance manager: they never had it, and whoever approves a supplier invoice should not record the receipt it is
-- matched against. Roles with a '*' module and action already hold every action.
INSERT INTO permissions (module, action) VALUES ('procurement', 'receive') ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, receive.id
  FROM roles r
  JOIN role_permissions rp ON rp.role_id = r.id
  JOIN permissions p ON p.id = rp.permission_id
  JOIN permissions receive ON receive.module = 'procurement' AND receive.action = 'receive'
 WHERE p.action IN ('create', '*') AND NOT (p.module = '*' AND p.action = '*')
   AND (p.module IN ('inventory', '*') OR (p.module = 'procurement' AND r.key NOT IN ('accountant_ap', 'finance_manager')))
ON CONFLICT (role_id, permission_id) DO NOTHING;
