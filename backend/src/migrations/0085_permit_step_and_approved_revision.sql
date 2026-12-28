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

-- Controlled documents: while a new revision of an approved document waits for approval, approved_version_id points at the
-- revision still in force and file_url keeps serving it. NULL means no revision is pending over an approved one.
ALTER TABLE project_documents ADD COLUMN IF NOT EXISTS approved_version_id INTEGER REFERENCES document_versions(id) ON DELETE SET NULL;

-- Documents whose newer upload never took effect: still 'approved' and serving the approved file, but the current version
-- is another file. Point at the served version so the newer one is listed as pending. Neither the status nor the served
-- file changes; approving the document publishes the pending revision.
UPDATE project_documents d
   SET approved_version_id = served.id
  FROM document_versions cur,
       LATERAL (SELECT v.id FROM document_versions v
                 WHERE v.document_id = cur.document_id AND v.is_current = false AND v.version_no < cur.version_no
                   AND v.file_url = (SELECT p.file_url FROM project_documents p WHERE p.id = cur.document_id)
                 ORDER BY v.version_no DESC LIMIT 1) served
 WHERE cur.document_id = d.id AND cur.is_current = true AND cur.file_url <> d.file_url
   AND d.status = 'approved' AND d.approved_version_id IS NULL;

-- An approved revision is superseded when the next one is approved, not when it is uploaded.
UPDATE document_versions v
   SET status = 'current', superseded_at = NULL
  FROM project_documents d
 WHERE d.approved_version_id = v.id AND v.status = 'superseded';
