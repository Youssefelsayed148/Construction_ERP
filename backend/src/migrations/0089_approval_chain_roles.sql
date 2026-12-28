-- Approved approval chains and the canonical access they need (hardening phases 2 and 3, owner approval of 2026-12-28).
-- Additive: new columns, new grants, one new step; the resolver updates below touch only steps still at their seeded default,
-- so a template edited by an administrator is never overwritten.

-- 1. How a decision was made: 'designated' (own step), 'delegated', or 'override' (owner/admin/CEO/COO stepping in, which
--    requires a written reason in comment). NULL for decisions made before this migration.
ALTER TABLE workflow_actions ADD COLUMN IF NOT EXISTS decided_via VARCHAR(20);
ALTER TABLE workflow_actions ADD COLUMN IF NOT EXISTS delegation_id INTEGER;

-- 2. Step resolvers: canonical keys (services/roles.js keeps their legacy holders valid until users are moved).
CREATE TEMP TABLE _0089_steps (template_key text, step_key text, old_value text, new_value text) ON COMMIT DROP;
INSERT INTO _0089_steps VALUES
  ('purchase_requisition', 'budget_check', 'accountant', 'accountant_ap'),
  ('purchase_requisition', 'authority_approval', 'purchasing_mgr', 'procurement_manager'),
  ('purchase_requisition', 'procurement', 'purchasing_mgr', 'procurement_manager'),
  ('po', 'commercial_procurement_approval', 'purchasing_mgr', 'procurement_manager'),
  ('po', 'issued', 'purchasing_mgr', 'procurement_manager'),
  ('rfq_award', 'procurement_review', 'purchasing_mgr', 'procurement_manager'),
  ('rfq_award', 'authority_approval', 'owner', 'owner_ceo'),
  ('supplier_subcontract_invoice', 'match_certificate', 'qs', 'quantity_surveyor'),
  ('supplier_subcontract_invoice', 'ap_review', 'accountant', 'accountant_ap'),
  ('variation', 'estimate', 'qs', 'quantity_surveyor'),
  ('variation', 'authority_approval', 'owner', 'owner_ceo'),
  ('payment_certificate', 'qs_review', 'qs', 'quantity_surveyor'),
  ('wir', 'qa_qc', 'engineer', 'qa_qc_manager'),
  ('mir', 'internal_qa_qc', 'engineer', 'qa_qc_manager'),
  ('mir', 'grn_eligibility', 'purchasing_mgr', 'procurement_manager'),
  ('ncr', 'root_cause_corrective_action', 'site_supervisor', 'site_manager'),
  ('ncr', 'verification', 'engineer', 'qa_qc_manager'),
  ('handover_punch', 'assigned', 'site_supervisor', 'site_manager'),
  ('handover_punch', 'rectified', 'site_supervisor', 'site_manager'),
  ('consultant_observation', 'rectification', 'site_supervisor', 'site_manager');

UPDATE workflow_steps s
   SET resolver_value = m.new_value
  FROM _0089_steps m
  JOIN workflow_templates t ON t.key = m.template_key
 WHERE s.template_id = t.id AND s.step_key = m.step_key
   AND s.resolver_type = 'role' AND s.resolver_value = m.old_value;

-- Steps already waiting for somebody follow the template, so nothing in flight is stranded.
UPDATE workflow_step_instances si
   SET assigned_role = m.new_value
  FROM _0089_steps m
  JOIN workflow_templates t ON t.key = m.template_key
  JOIN workflow_instances wi ON wi.template_id = t.id AND wi.status = 'active'
 WHERE si.instance_id = wi.id AND si.step_key = m.step_key
   AND si.status IN ('pending', 'waiting') AND si.assigned_role = m.old_value;
UPDATE action_items ai
   SET assigned_role = si.assigned_role
  FROM workflow_step_instances si
 WHERE ai.workflow_step_instance_id = si.id AND ai.status IN ('open', 'in_progress')
   AND ai.assigned_role IS NOT NULL AND si.assigned_role IS NOT NULL AND ai.assigned_role <> si.assigned_role;

-- 3. Subcontracts: contracts manager -> project manager -> CEO/COO. New requests only; one in flight has no such step.
INSERT INTO workflow_steps (template_id, step_key, name, sort_order, mode, resolver_type, resolver_value, conditions, is_terminal)
SELECT id, 'contracts_review', 'Contracts Review', 0, 'sequential', 'role', 'contracts_manager', '{"only_modules": ["sub_contracts"]}', false
  FROM workflow_templates WHERE key = 'legacy_module_approval'
ON CONFLICT (template_id, step_key) DO NOTHING;

-- 4. Grants.
CREATE TEMP TABLE _0089_grants (role_key text, module text, action text) ON COMMIT DROP;
INSERT INTO _0089_grants
SELECT r, m, a FROM (VALUES
  -- the approvals screen: ask (create), see own and waiting requests (view), withdraw (edit), decide
  (ARRAY['commercial_manager','contracts_manager','equipment_manager','hr_manager','procurement_manager','quantity_surveyor','construction_manager','qa_qc_manager','hse_manager','site_manager','planning_engineer'], 'approvals', ARRAY['view']),
  (ARRAY['accountant_ap','accountant_ar','finance_manager','project_manager','projects_director','commercial_manager','contracts_manager','equipment_manager','hr_manager','procurement_manager','owner_ceo','coo'], 'approvals', ARRAY['create','edit']),
  (ARRAY['contracts_manager','equipment_manager'], 'approvals', ARRAY['approve','reject']),
  -- document chains: reach the step decision, the engine decides who may act
  (ARRAY['owner_ceo','coo','procurement_manager','project_manager','finance_manager','accountant_ap','quantity_surveyor'], 'procurement', ARRAY['decide_step']),
  (ARRAY['owner_ceo','coo','commercial_manager','project_manager','finance_manager','quantity_surveyor'], 'commercial', ARRAY['decide_step']),
  (ARRAY['project_manager','construction_manager','finance_manager','accountant_ap'], 'procurement', ARRAY['submit']),
  (ARRAY['quantity_surveyor'], 'procurement', ARRAY['view','see_supplier_value']),
  (ARRAY['owner_ceo','coo'], 'commercial', ARRAY['submit','void']),
  (ARRAY['contracts_manager'], 'subcontractors', ARRAY['create']),
  -- work no canonical role could do
  (ARRAY['project_manager','construction_manager','site_manager','site_engineer'], 'work-orders', ARRAY['create']),
  (ARRAY['project_manager','technical_office_engineer','planning_engineer'], 'locations', ARRAY['create','edit']),
  (ARRAY['project_manager'], 'locations', ARRAY['delete']),
  (ARRAY['owner_ceo','coo'], 'handover', ARRAY['view','create','edit','approve']),
  (ARRAY['project_manager'], 'handover', ARRAY['create','edit']),
  (ARRAY['qa_qc_manager'], 'handover', ARRAY['view']),
  (ARRAY['project_manager','projects_director','owner_ceo','coo','qa_qc_manager'], 'docs', ARRAY['approve','reject']),
  (ARRAY['project_manager'], 'schedule', ARRAY['create','delete']),
  (ARRAY['planning_engineer'], 'schedule', ARRAY['delete']),
  (ARRAY['quantity_surveyor'], 'boq', ARRAY['delete']),
  (ARRAY['procurement_manager','owner_ceo','coo'], 'materials', ARRAY['delete']),
  (ARRAY['owner_ceo','coo'], 'team', ARRAY['edit','delete']),
  (ARRAY['project_manager','projects_director'], 'team', ARRAY['delete']),
  -- saved views and scheduled reports are always the caller's own
  (ARRAY['accountant_ap','accountant_ar','commercial_manager','construction_manager','contracts_manager','coo','equipment_manager','finance_manager','hr_manager','hse_manager','owner_ceo','planning_engineer','procurement_manager','project_manager','projects_director','qa_qc_manager','quantity_surveyor','site_manager'], 'reports', ARRAY['create','delete'])
) AS g(roles, m, actions), unnest(g.roles) AS r, unnest(g.actions) AS a;

-- Whoever could approve in these modules keeps deciding, legacy roles included.
INSERT INTO _0089_grants
SELECT r.key, p.module, 'decide_step'
  FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
 WHERE p.module IN ('procurement', 'commercial') AND p.action = 'approve';

INSERT INTO permissions (module, action)
SELECT DISTINCT module, action FROM _0089_grants ON CONFLICT (module, action) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT DISTINCT r.id, p.id
  FROM _0089_grants g JOIN roles r ON r.key = g.role_key
  JOIN permissions p ON p.module = g.module AND p.action = g.action
ON CONFLICT (role_id, permission_id) DO NOTHING;
