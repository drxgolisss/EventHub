CREATE TABLE tournament_organizers (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  telegram_username TEXT NOT NULL COLLATE NOCASE,
  added_by_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (tournament_id, telegram_username)
);

CREATE INDEX tournament_organizers_username
  ON tournament_organizers(telegram_username COLLATE NOCASE);
