-- A draft stock transfer can be cancelled with a reason. Additive and idempotent.
ALTER TABLE inventory_transfers ADD COLUMN IF NOT EXISTS cancelled_by INTEGER REFERENCES users(id);
ALTER TABLE inventory_transfers ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE inventory_transfers ADD COLUMN IF NOT EXISTS cancel_reason TEXT;

-- Migration 0082 allowed draft and completed only.
ALTER TABLE inventory_transfers DROP CONSTRAINT IF EXISTS inventory_transfers_status_check;
ALTER TABLE inventory_transfers ADD CONSTRAINT inventory_transfers_status_check
  CHECK (status IS NULL OR status IN ('draft', 'completed', 'cancelled')) NOT VALID;
