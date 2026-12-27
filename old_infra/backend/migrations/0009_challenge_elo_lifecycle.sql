ALTER TABLE users ADD COLUMN initial_elo INTEGER
  CHECK (initial_elo BETWEEN 0 AND 4000);

UPDATE users
   SET initial_elo = elo
 WHERE elo IS NOT NULL;

ALTER TABLE challenges ADD COLUMN community_message_id INTEGER;
ALTER TABLE challenges ADD COLUMN abandoned_at TEXT;

CREATE TABLE challenge_elo_events (
  match_id TEXT PRIMARY KEY REFERENCES challenge_matches(id) ON DELETE CASCADE,
  player_a_user_id INTEGER NOT NULL REFERENCES users(id),
  player_b_user_id INTEGER NOT NULL REFERENCES users(id),
  player_a_elo_before INTEGER NOT NULL CHECK (player_a_elo_before BETWEEN 0 AND 4000),
  player_b_elo_before INTEGER NOT NULL CHECK (player_b_elo_before BETWEEN 0 AND 4000),
  delta_a INTEGER NOT NULL CHECK (delta_a BETWEEN -32 AND 32),
  delta_b INTEGER NOT NULL CHECK (delta_b BETWEEN -32 AND 32),
  created_at TEXT NOT NULL,
  voided_at TEXT,
  CHECK (player_a_user_id != player_b_user_id),
  CHECK (delta_a + delta_b = 0)
);

CREATE INDEX challenge_elo_events_players
  ON challenge_elo_events(player_a_user_id, player_b_user_id, created_at);
