PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id TEXT NOT NULL UNIQUE,
  telegram_username TEXT,
  display_name TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'uk')),
  city TEXT,
  bio TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE clubs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Europe/Warsaw',
  address TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE club_admins (
  club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('OWNER', 'ORGANIZER', 'SCORER')),
  PRIMARY KEY (club_id, user_id)
);

CREATE TABLE tournaments (
  id TEXT PRIMARY KEY,
  club_id TEXT NOT NULL REFERENCES clubs(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFT', 'REGISTRATION_OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  field_limit INTEGER NOT NULL CHECK (field_limit BETWEEN 2 AND 64),
  bracket_size INTEGER CHECK (bracket_size IN (16, 24, 32, 48, 64)),
  playoff_size INTEGER NOT NULL CHECK (playoff_size IN (8, 16)),
  discipline TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE tournament_registrations (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  seed INTEGER,
  status TEXT NOT NULL DEFAULT 'REGISTERED' CHECK (status IN ('REGISTERED', 'WAITLISTED', 'WITHDRAWN')),
  registered_at TEXT NOT NULL,
  PRIMARY KEY (tournament_id, user_id)
);

CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('WINNERS', 'LOSERS', 'ROUND_OF_16', 'QUARTERFINAL', 'SEMIFINAL', 'FINAL')),
  round_number INTEGER NOT NULL,
  round_code TEXT NOT NULL,
  round_name TEXT NOT NULL,
  match_number INTEGER NOT NULL,
  player_a_id INTEGER REFERENCES users(id),
  player_b_id INTEGER REFERENCES users(id),
  score_a INTEGER,
  score_b INTEGER,
  winner_id INTEGER REFERENCES users(id),
  winner_next_match_id TEXT REFERENCES matches(id),
  winner_next_slot TEXT CHECK (winner_next_slot IN ('A', 'B')),
  loser_next_match_id TEXT REFERENCES matches(id),
  loser_next_slot TEXT CHECK (loser_next_slot IN ('A', 'B')),
  table_number TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'PLAYING', 'AWAITING_CONFIRMATION', 'COMPLETED', 'CANCELLED')),
  scheduled_at TEXT,
  started_at TEXT,
  completed_at TEXT,
  result_updated_by_telegram_id TEXT,
  UNIQUE (tournament_id, stage, round_number, match_number)
);

CREATE TABLE ranking_entries (
  season INTEGER NOT NULL,
  discipline TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  points REAL NOT NULL DEFAULT 0,
  tournaments_played INTEGER NOT NULL DEFAULT 0,
  rank INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (season, discipline, user_id)
);

CREATE TABLE notification_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  match_id TEXT REFERENCES matches(id),
  kind TEXT NOT NULL CHECK (kind IN ('MATCH_CALL', 'MATCH_REMINDER', 'TOURNAMENT_UPDATE')),
  sent_at TEXT NOT NULL
);

CREATE INDEX matches_tournament_status ON matches(tournament_id, status);
CREATE INDEX matches_winner_destination ON matches(winner_next_match_id);
CREATE INDEX matches_loser_destination ON matches(loser_next_match_id);
CREATE INDEX ranking_season_rank ON ranking_entries(season, discipline, rank);
CREATE INDEX notification_user_sent ON notification_events(user_id, sent_at DESC);

INSERT INTO clubs (id, name, city, timezone, created_at)
VALUES ('zlota-bila-warsaw', 'Złota Biła', 'Warsaw', 'Europe/Warsaw', datetime('now'));
