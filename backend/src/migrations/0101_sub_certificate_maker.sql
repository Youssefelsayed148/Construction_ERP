-- The person who prepares a subcontractor payment certificate may not certify it, so its maker is stored.
ALTER TABLE sub_payment_certificates ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES users(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_sub_payment_certificates_created_by ON sub_payment_certificates (created_by);
CREATE INDEX IF NOT EXISTS idx_sub_payment_certificates_contract ON sub_payment_certificates (sub_contract_id);

-- Certificates made before this column: the maker is in the audit trail, where one was written.
UPDATE sub_payment_certificates c SET created_by = u.id
  FROM audit_events a JOIN users u ON u.id = a.user_id
 WHERE c.created_by IS NULL AND a.entity = 'sub_payment_certificate' AND a.action = 'create' AND a.entity_id = c.id;
