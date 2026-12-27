ALTER TABLE challenges ADD COLUMN invited_user_id INTEGER REFERENCES users(id);

CREATE INDEX challenges_invited_user
  ON challenges(invited_user_id, status, game_date, starts_at);
