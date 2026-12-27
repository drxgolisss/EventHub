CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  creator_user_id INTEGER NOT NULL REFERENCES users(id),
  game_type TEXT NOT NULL CHECK (game_type IN ('one_v_one', 'two_v_two', 'open_table')),
  game_date TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  min_elo INTEGER CHECK (min_elo BETWEEN 0 AND 4000),
  max_elo INTEGER CHECK (max_elo BETWEEN 0 AND 4000),
  max_players INTEGER NOT NULL CHECK (max_players IN (2, 4)),
  share_telegram INTEGER NOT NULL DEFAULT 0 CHECK (share_telegram IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'FULL', 'CANCELLED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (game_type = 'one_v_one' AND min_elo IS NOT NULL AND max_elo IS NOT NULL AND min_elo <= max_elo)
    OR (game_type != 'one_v_one' AND min_elo IS NULL AND max_elo IS NULL)
  ),
  CHECK (starts_at < ends_at)
);

CREATE TABLE challenge_participants (
  challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  share_telegram INTEGER NOT NULL DEFAULT 0 CHECK (share_telegram IN (0, 1)),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, user_id)
);

CREATE INDEX challenges_schedule ON challenges(status, game_date, starts_at);
CREATE INDEX challenges_creator ON challenges(creator_user_id, created_at DESC);
CREATE INDEX challenge_participants_user ON challenge_participants(user_id, joined_at DESC);
