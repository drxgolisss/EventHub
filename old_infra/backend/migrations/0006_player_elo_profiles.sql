ALTER TABLE users ADD COLUMN skill_level TEXT
  CHECK (skill_level IN ('beginner', 'amateur', 'pro'));

ALTER TABLE users ADD COLUMN elo INTEGER
  CHECK (elo BETWEEN 0 AND 4000);

CREATE INDEX users_elo
  ON users(elo DESC, display_name)
  WHERE elo IS NOT NULL;
