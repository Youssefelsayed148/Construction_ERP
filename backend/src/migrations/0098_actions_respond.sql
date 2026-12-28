-- Answering a task is its own action (owner approval of 2026-12-28): storekeepers and document controllers may
-- acknowledge and complete the tasks assigned to them, without actions:create, which also raises and delegates tasks.
-- Additive and idempotent. Until now both routes were judged as actions:create, so every role that holds it keeps
-- answering. Roles with a '*' action on the module already hold every action; viewer and the external roles hold
-- neither. Whose task it is, is decided per task in services/actionService.js.
INSERT INTO permissions (module, action) VALUES ('actions', 'respond') ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, respond.id
  FROM roles r
  JOIN permissions respond ON respond.module = 'actions' AND respond.action = 'respond'
 WHERE r.key IN ('storekeeper', 'document_controller')
    OR EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
                WHERE rp.role_id = r.id AND p.module IN ('actions', '*') AND p.action = 'create')
ON CONFLICT (role_id, permission_id) DO NOTHING;
