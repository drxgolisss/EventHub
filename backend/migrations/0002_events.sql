CREATE TABLE users (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL);
CREATE TABLE sessions (token TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
CREATE TABLE memberships (
 club_id TEXT NOT NULL REFERENCES clubs(id), user_id TEXT NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK(role IN ('OWNER','ORGANIZER','MEMBER')), PRIMARY KEY(club_id,user_id)
);
CREATE TABLE templates (
 id TEXT PRIMARY KEY NOT NULL, club_id TEXT NOT NULL REFERENCES clubs(id),
 name TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, settings TEXT NOT NULL
);
CREATE TABLE events (
 id TEXT PRIMARY KEY NOT NULL, club_id TEXT NOT NULL REFERENCES clubs(id),
 template_id TEXT NOT NULL REFERENCES templates(id), template_snapshot TEXT NOT NULL,
 title TEXT NOT NULL, venue TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity BETWEEN 2 AND 256),
 registration_closes_at TEXT NOT NULL, check_in_closes_at TEXT NOT NULL, starts_at TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('DRAFT','PUBLISHED')),
 CHECK(registration_closes_at <= check_in_closes_at AND check_in_closes_at < starts_at)
);
CREATE INDEX events_club_status ON events(club_id,status);
CREATE INDEX sessions_expiry ON sessions(expires_at);
