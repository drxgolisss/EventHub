CREATE TABLE challenge_contact_requests (
  challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  contacted_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, user_id)
);

CREATE INDEX challenge_contact_requests_user
  ON challenge_contact_requests(user_id, contacted_at DESC);
