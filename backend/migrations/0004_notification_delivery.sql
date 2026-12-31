ALTER TABLE notifications ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (delivery_status IN ('PENDING', 'SENT', 'FAILED'));
ALTER TABLE notifications ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0);
ALTER TABLE notifications ADD COLUMN last_error TEXT;
ALTER TABLE notifications ADD COLUMN next_retry_at TEXT;
ALTER TABLE notifications ADD COLUMN delivered_at TEXT;
-- Claims are leases. Their token fences results from workers that lost ownership.
ALTER TABLE notifications ADD COLUMN claim_token TEXT;
ALTER TABLE notifications ADD COLUMN claimed_until TEXT;
CREATE INDEX notifications_delivery_due ON notifications(delivery_status, next_retry_at);
