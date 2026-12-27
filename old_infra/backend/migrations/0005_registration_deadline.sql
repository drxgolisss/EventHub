ALTER TABLE tournaments ADD COLUMN registration_closes_at TEXT;

UPDATE tournaments
   SET registration_closes_at = starts_at
 WHERE registration_closes_at IS NULL;
