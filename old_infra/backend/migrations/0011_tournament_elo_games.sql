CREATE TABLE tournament_elo_events (
  match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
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

CREATE INDEX tournament_elo_events_players
  ON tournament_elo_events(player_a_user_id, player_b_user_id, created_at);

CREATE INDEX tournament_elo_events_tournament
  ON tournament_elo_events(tournament_id, created_at);
