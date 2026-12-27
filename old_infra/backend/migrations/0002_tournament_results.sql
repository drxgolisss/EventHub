CREATE TABLE tournament_results (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  place TEXT NOT NULL,
  points REAL NOT NULL,
  awarded_at TEXT NOT NULL,
  PRIMARY KEY (tournament_id, user_id)
);

CREATE INDEX tournament_results_user ON tournament_results(user_id, awarded_at DESC);
CREATE INDEX tournament_results_tournament ON tournament_results(tournament_id, place);
