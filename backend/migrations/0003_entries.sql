CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('CONFIRMED','WAITLISTED','OFFERED','WITHDRAWN','CANCELLED')),
  registered_at TEXT NOT NULL
);
-- Rejoining creates a fresh queue position while terminal entries remain auditable.
CREATE UNIQUE INDEX entries_active_member ON entries(event_id,user_id)
  WHERE status IN ('CONFIRMED','WAITLISTED','OFFERED');
CREATE INDEX entries_event_status ON entries(event_id,status,id);
CREATE INDEX entries_user ON entries(user_id,id);
CREATE TABLE offers (
  id TEXT PRIMARY KEY NOT NULL,
  entry_id INTEGER NOT NULL UNIQUE REFERENCES entries(id),
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','ACCEPTED','DECLINED','EXPIRED','CANCELLED')),
  created_at TEXT NOT NULL
);
CREATE INDEX offers_due ON offers(status,expires_at);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id),
  offer_id TEXT NOT NULL UNIQUE REFERENCES offers(id),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX notifications_user ON notifications(user_id,id);

-- Enforce capacity at the database boundary, including writes outside the HTTP API.
CREATE TRIGGER entries_capacity_insert BEFORE INSERT ON entries
WHEN NEW.status IN ('CONFIRMED','OFFERED')
BEGIN
  SELECT RAISE(ABORT,'EVENT_CAPACITY') WHERE
    (SELECT COUNT(*) FROM entries WHERE event_id=NEW.event_id AND status IN ('CONFIRMED','OFFERED')) >=
    (SELECT capacity FROM events WHERE id=NEW.event_id);
END;
CREATE TRIGGER entries_capacity_update BEFORE UPDATE OF status ON entries
WHEN NEW.status IN ('CONFIRMED','OFFERED')
BEGIN
  SELECT RAISE(ABORT,'EVENT_CAPACITY') WHERE
    (SELECT COUNT(*) FROM entries WHERE event_id=NEW.event_id AND id!=NEW.id AND status IN ('CONFIRMED','OFFERED')) >=
    (SELECT capacity FROM events WHERE id=NEW.event_id);
END;
-- Offer reservation and notification intent commit with the offer itself.
CREATE TRIGGER offers_created AFTER INSERT ON offers
BEGIN
  UPDATE entries SET status='OFFERED' WHERE id=NEW.entry_id AND status='WAITLISTED';
  INSERT INTO notifications(user_id,offer_id,message,created_at)
    SELECT user_id,NEW.id,'A place is available in ' || events.title || '. Accept before ' || NEW.expires_at || '.',NEW.created_at
    FROM entries JOIN events ON events.id=entries.event_id WHERE entries.id=NEW.entry_id;
END;
CREATE TRIGGER offers_resolved AFTER UPDATE OF status ON offers
WHEN OLD.status='ACTIVE' AND NEW.status!='ACTIVE'
BEGIN
  UPDATE entries SET status = CASE WHEN NEW.status='ACCEPTED' THEN 'CONFIRMED' ELSE 'CANCELLED' END
    WHERE id=NEW.entry_id AND status='OFFERED';
END;
CREATE TRIGGER offered_entry_withdrawn AFTER UPDATE OF status ON entries
WHEN OLD.status='OFFERED' AND NEW.status='WITHDRAWN'
BEGIN
  UPDATE offers SET status='CANCELLED' WHERE entry_id=NEW.id AND status='ACTIVE';
END;
-- Reservations must originate from a still-eligible waiting entry. The allocation
-- query also checks these conditions, while this guard protects future writers.
CREATE TRIGGER offers_eligible BEFORE INSERT ON offers
BEGIN
  SELECT RAISE(ABORT,'INVALID_OFFER') WHERE NOT EXISTS (
    SELECT 1 FROM entries n JOIN events e ON e.id=n.event_id
    JOIN memberships m ON m.club_id=e.club_id AND m.user_id=n.user_id
    WHERE n.id=NEW.entry_id AND n.status='WAITLISTED' AND e.status='PUBLISHED'
      AND e.registration_closes_at>NEW.created_at AND NEW.expires_at>NEW.created_at
      AND NEW.expires_at<=e.registration_closes_at AND NEW.status='ACTIVE'
  );
END;
