-- Site and construction managers may attach photos to the daily reports they already write (owner approval of
-- 2026-12-28). documents:create opens one route only: POST /api/documents/upload. Additive and idempotent.
INSERT INTO permissions (module, action) VALUES ('documents', 'create') ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM roles r
  JOIN permissions p ON p.module = 'documents' AND p.action = 'create'
 WHERE r.key IN ('site_manager', 'construction_manager')
ON CONFLICT (role_id, permission_id) DO NOTHING;
