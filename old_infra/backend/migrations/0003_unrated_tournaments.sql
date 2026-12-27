ALTER TABLE tournaments ADD COLUMN is_rated INTEGER NOT NULL DEFAULT 1 CHECK (is_rated IN (0, 1));

UPDATE tournaments SET is_rated = 0 WHERE id = 'score-test-2026-09-08-1235';
