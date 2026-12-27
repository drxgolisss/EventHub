CREATE TABLE clubs (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  timezone TEXT NOT NULL CHECK (length(trim(timezone)) > 0)
);
