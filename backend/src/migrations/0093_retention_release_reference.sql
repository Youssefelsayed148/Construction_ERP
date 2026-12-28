-- Hardening (money): a retention release names what it releases and is approved by a second person.
--
-- A release row starts as direction 'release_requested' (it moves no balance and posts nothing) and becomes 'released' when
-- another person approves it. It names exactly one reference: the contract whose certificates held the retention, or the
-- client invoice / subcontractor certificate itself when that document has no contract. Releases recorded before this
-- migration keep all four columns NULL: they still count against the project's held balance and can still be voided.
ALTER TABLE retention_ledger
  ADD COLUMN IF NOT EXISTS client_contract_id INTEGER REFERENCES client_contracts(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS sub_contract_id INTEGER REFERENCES sub_contracts(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS invoice_id INTEGER REFERENCES invoices(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS payment_certificate_id INTEGER REFERENCES payment_certificates(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_retention_ledger_client_contract ON retention_ledger (client_contract_id);
CREATE INDEX IF NOT EXISTS idx_retention_ledger_sub_contract ON retention_ledger (sub_contract_id);
CREATE INDEX IF NOT EXISTS idx_retention_ledger_invoice ON retention_ledger (invoice_id);
CREATE INDEX IF NOT EXISTS idx_retention_ledger_payment_certificate ON retention_ledger (payment_certificate_id);
