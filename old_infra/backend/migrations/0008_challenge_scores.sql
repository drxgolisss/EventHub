ALTER TABLE challenges ADD COLUMN closed_at TEXT;

CREATE TABLE challenge_matches (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  player_a_user_id INTEGER NOT NULL REFERENCES users(id),
  player_b_user_id INTEGER NOT NULL REFERENCES users(id),
  score_a INTEGER NOT NULL CHECK (score_a BETWEEN 0 AND 999),
  score_b INTEGER NOT NULL CHECK (score_b BETWEEN 0 AND 999),
  submitted_by_user_id INTEGER NOT NULL REFERENCES users(id),
  played_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (player_a_user_id != player_b_user_id),
  CHECK (score_a != score_b)
);

CREATE INDEX challenge_matches_challenge ON challenge_matches(challenge_id, played_at, created_at);
