-- Permit to work: the approved order is HSE manager, then project manager. The 'permit' template was seeded (hse-migration.js)
-- with the legacy key 'engineer' on the HSE review step, so the review was queued to a role that no canonical user holds.
-- Only a step that still has the seeded default is changed; a step an administrator already re-assigned is left alone.
-- allow_roles keeps the legacy engineer able to decide the step in the workflow engine (an existing allow_roles list wins).
-- Permits already waiting at this step keep the role they were opened with.
UPDATE workflow_steps s
   SET resolver_value = 'hse_manager',
       conditions = '{"allow_roles": ["hse_manager", "engineer"]}'::jsonb || COALESCE(s.conditions::jsonb, '{}'::jsonb)
  FROM workflow_templates t
 WHERE t.id = s.template_id AND t.key = 'permit' AND s.step_key = 'hse_review'
   AND s.resolver_type = 'role' AND s.resolver_value = 'engineer';
