import { HttpError, json, type AppEnv } from "./application";

// A D1 batch is one transaction. Expiry, queue allocation and the user's mutation
// share that transaction so a newcomer cannot take a freed queue reservation.
function deadlineStatements(db: D1Database, now: string): D1PreparedStatement[] {
  return [
    db.prepare(`
      UPDATE offers SET status = CASE
        WHEN EXISTS (
          SELECT 1 FROM entries n JOIN events e ON e.id = n.event_id
          WHERE n.id = offers.entry_id
            AND (e.status != 'PUBLISHED' OR e.registration_closes_at <= ?)
        ) THEN 'CANCELLED'
        WHEN NOT EXISTS (
          SELECT 1 FROM entries n JOIN events e ON e.id = n.event_id
          JOIN memberships m ON m.club_id = e.club_id AND m.user_id = n.user_id
          WHERE n.id = offers.entry_id
        ) THEN 'CANCELLED'
        ELSE 'EXPIRED' END
      WHERE status = 'ACTIVE' AND (
        expires_at <= ? OR EXISTS (
          SELECT 1 FROM entries n JOIN events e ON e.id = n.event_id
          WHERE n.id = offers.entry_id AND (
            e.status != 'PUBLISHED' OR e.registration_closes_at <= ?
            OR NOT EXISTS (
              SELECT 1 FROM memberships m
              WHERE m.club_id = e.club_id AND m.user_id = n.user_id
            )
          )
        )
      )
    `).bind(now, now, now),
    db.prepare(`
      UPDATE entries SET status = 'CANCELLED'
      WHERE status = 'WAITLISTED' AND EXISTS (
        SELECT 1 FROM events e WHERE e.id = entries.event_id AND (
          e.status != 'PUBLISHED' OR e.registration_closes_at <= ?
          OR NOT EXISTS (
            SELECT 1 FROM memberships m
            WHERE m.club_id = e.club_id AND m.user_id = entries.user_id
          )
        )
      )
    `).bind(now),
  ];
}

function allocate(db: D1Database, now: string): D1PreparedStatement {
  // Materialize the candidate list before offer triggers change occupied capacity.
  return db.prepare(`
    INSERT INTO offers(id, entry_id, expires_at, status, created_at)
    WITH candidates AS MATERIALIZED (
      SELECT n.id, e.registration_closes_at,
        ROW_NUMBER() OVER (PARTITION BY n.event_id ORDER BY n.id) AS position,
        e.capacity - (
          SELECT COUNT(*) FROM entries occupied
          WHERE occupied.event_id = n.event_id
            AND occupied.status IN ('CONFIRMED', 'OFFERED')
        ) AS free_places
      FROM entries n JOIN events e ON e.id = n.event_id
      WHERE n.status = 'WAITLISTED' AND e.status = 'PUBLISHED'
        AND e.registration_closes_at > ?
        AND EXISTS (
          SELECT 1 FROM memberships m
          WHERE m.club_id = e.club_id AND m.user_id = n.user_id
        )
    )
    SELECT lower(hex(randomblob(16))), id,
      MIN(registration_closes_at, strftime('%Y-%m-%dT%H:%M:%fZ', ?, '+60 minutes')),
      'ACTIVE', ?
    FROM candidates WHERE position <= free_places
  `).bind(now, now, now);
}

export async function processDeadlines(
  db: D1Database,
  now = new Date().toISOString(),
): Promise<void> {
  await db.batch([...deadlineStatements(db, now), allocate(db, now)]);
}

function conflict(message: string): never {
  throw new HttpError(409, "CONFLICT", message);
}

interface EntryRow {
  id: number;
  event_id: string;
  event_title: string;
  user_id: string;
  user_name: string;
  status: string;
  registered_at: string;
  offer_id: string | null;
  expires_at: string | null;
}

const entryColumns = `
  n.id, n.event_id, e.title AS event_title, n.user_id, u.name AS user_name,
  n.status, n.registered_at, o.id AS offer_id, o.expires_at
`;
const entryJoin = `
  FROM entries n JOIN events e ON e.id = n.event_id
  JOIN users u ON u.id = n.user_id
  LEFT JOIN offers o ON o.entry_id = n.id AND o.status = 'ACTIVE'
`;

function present(row: EntryRow) {
  return {
    id: String(row.id),
    event_id: row.event_id,
    event_title: row.event_title,
    user_id: row.user_id,
    user_name: row.user_name,
    status: row.status,
    registered_at: row.registered_at,
    offer: row.offer_id ? { id: row.offer_id, expires_at: row.expires_at! } : null,
  };
}

async function myEntry(db: D1Database, eventId: string, userId: string) {
  const row = await db.prepare(`
    SELECT ${entryColumns} ${entryJoin}
    WHERE n.event_id = ? AND n.user_id = ? ORDER BY n.id DESC LIMIT 1
  `).bind(eventId, userId).first<EntryRow>();
  return row ? present(row) : null;
}

export function isEntryRoute(path: string): boolean {
  return path === "/api/me/entries"
    || path === "/api/me/notifications"
    || /^\/api\/events\/[^/]+\/(entries|waitlist|entries\/me)$/.test(path)
    || /^\/api\/offers\/[^/]+\/(accept|decline)$/.test(path)
    || /^\/api\/organizer\/events\/[^/]+\/entries$/.test(path);
}

export async function entryRoutes(
  request: Request,
  env: AppEnv,
  userId: string,
): Promise<Response> {
  const path = new URL(request.url).pathname;
  const now = new Date().toISOString();
  const db = env.DB;

  if (request.method === "GET" && path === "/api/me/entries") {
    await processDeadlines(db, now);
    const rows = await db.prepare(`
      SELECT ${entryColumns} ${entryJoin} WHERE n.user_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM entries newer WHERE newer.event_id = n.event_id
            AND newer.user_id = n.user_id AND newer.id > n.id
        )
      ORDER BY n.id DESC
    `).bind(userId).all<EntryRow>();
    return json({ entries: rows.results.map(present) });
  }

  if (request.method === "GET" && path === "/api/me/notifications") {
    await processDeadlines(db, now);
    const rows = await db.prepare(`
      SELECT id, message, created_at, offer_id FROM notifications
      WHERE user_id = ? ORDER BY id DESC
    `).bind(userId).all();
    return json({ notifications: rows.results });
  }

  const roster = path.match(/^\/api\/organizer\/events\/([^/]+)\/entries$/);
  if (roster && request.method === "GET") {
    const permission = db.prepare(`
      SELECT 1 FROM events e JOIN memberships m ON m.club_id = e.club_id
      WHERE e.id = ? AND m.user_id = ? AND m.role IN ('OWNER', 'ORGANIZER')
    `).bind(roster[1], userId);
    if (!await permission.first()) {
      throw new HttpError(403, "FORBIDDEN", "Organizer access to this club is required.");
    }
    await processDeadlines(db, now);
    const [currentPermission, rows] = await db.batch<EntryRow>([
      permission,
      db.prepare(`
        SELECT ${entryColumns} ${entryJoin} WHERE n.event_id = ?
          AND NOT EXISTS (
            SELECT 1 FROM entries newer WHERE newer.event_id = n.event_id
              AND newer.user_id = n.user_id AND newer.id > n.id
          )
        ORDER BY n.id
      `).bind(roster[1]),
    ]);
    if (!currentPermission.results.length) {
      throw new HttpError(403, "FORBIDDEN", "Organizer access to this club is required.");
    }
    return json({ entries: rows.results.map(present) });
  }

  const registration = path.match(/^\/api\/events\/([^/]+)\/(entries|waitlist|entries\/me)$/);
  const registers = request.method === "POST" && registration?.[2] !== "entries/me";
  const withdraws = request.method === "DELETE" && registration?.[2] === "entries/me";
  if (registration && (registers || withdraws)) {
    const eventId = registration[1];
    const event = await db.prepare(`
      SELECT club_id, status, registration_closes_at FROM events WHERE id = ?
    `).bind(eventId).first<{ club_id: string; status: string; registration_closes_at: string }>();
    if (!event) {
      throw new HttpError(404, "NOT_FOUND", "Event not found.");
    }
    if (event.status !== "PUBLISHED" || event.registration_closes_at <= now) {
      conflict("Registration is closed.");
    }
    if (withdraws) {
      const result = await db.batch([
        ...deadlineStatements(db, now),
        db.prepare(`
          UPDATE entries SET status = 'WITHDRAWN'
          WHERE event_id = ? AND user_id = ?
            AND status IN ('CONFIRMED', 'WAITLISTED', 'OFFERED')
            AND EXISTS (
              SELECT 1 FROM events e WHERE e.id = entries.event_id
                AND e.status = 'PUBLISHED' AND e.registration_closes_at > ?
            )
        `).bind(eventId, userId, now),
        allocate(db, now),
      ]);
      const entry = await myEntry(db, eventId, userId);
      if (!result[2].meta.changes && entry && ["CONFIRMED", "WAITLISTED", "OFFERED"].includes(entry.status)) {
        conflict("The entry could not be withdrawn while registration is closed.");
      }
      return json({ entry });
    }
    const member = await db.prepare(`
      SELECT 1 FROM memberships WHERE club_id = ? AND user_id = ?
    `).bind(event.club_id, userId).first();
    if (!member) {
      throw new HttpError(403, "FORBIDDEN", "Club membership is required.");
    }
    const waiting = registration[2] === "waitlist";
    const target = waiting ? "WAITLISTED" : "CONFIRMED";
    const queueGuard = waiting ? "" : `
      AND NOT EXISTS (
        SELECT 1 FROM entries q WHERE q.event_id = e.id AND q.status = 'WAITLISTED'
          AND EXISTS (
            SELECT 1 FROM memberships m
            WHERE m.club_id = e.club_id AND m.user_id = q.user_id
          )
      )
    `;
    const result = await db.batch([
      ...deadlineStatements(db, now),
      allocate(db, now),
      db.prepare(`
        INSERT INTO entries(event_id, user_id, status, registered_at)
        SELECT e.id, ?, ?, ? FROM events e
        WHERE e.id = ? AND e.status = 'PUBLISHED' AND e.registration_closes_at > ?
          AND EXISTS (
            SELECT 1 FROM memberships m WHERE m.club_id = e.club_id AND m.user_id = ?
          )
          AND NOT EXISTS (
            SELECT 1 FROM entries own WHERE own.event_id = e.id AND own.user_id = ?
              AND own.status IN ('CONFIRMED', 'WAITLISTED', 'OFFERED')
          )
          AND (
            SELECT COUNT(*) FROM entries occupied WHERE occupied.event_id = e.id
              AND occupied.status IN ('CONFIRMED', 'OFFERED')
          ) ${waiting ? ">=" : "<"} e.capacity
          ${queueGuard}
      `).bind(userId, target, now, eventId, now, userId, userId),
    ]);
    const entry = await myEntry(db, eventId, userId);
    const created = result[result.length - 1].meta.changes > 0;
    const alreadyActive = entry && ["CONFIRMED", "WAITLISTED", "OFFERED"].includes(entry.status);
    if (!created && !alreadyActive) {
      conflict(waiting
        ? "A place is available. Register directly."
        : "The event is full. You can join the waitlist.");
    }
    return json({ entry }, created ? 201 : 200);
  }

  const action = path.match(/^\/api\/offers\/([^/]+)\/(accept|decline)$/);
  if (action && request.method === "POST") {
    const outcome = action[2] === "accept" ? "ACCEPTED" : "DECLINED";
    const own = await db.prepare(`
      SELECT o.status, n.user_id FROM offers o JOIN entries n ON n.id = o.entry_id
      WHERE o.id = ?
    `).bind(action[1]).first<{ status: string; user_id: string }>();
    if (!own) {
      throw new HttpError(404, "NOT_FOUND", "Offer not found.");
    }
    if (own.user_id !== userId) {
      throw new HttpError(403, "FORBIDDEN", "This offer belongs to another member.");
    }
    await db.batch([
      ...deadlineStatements(db, now),
      db.prepare(`
        UPDATE offers SET status = ? WHERE id = ? AND status = 'ACTIVE' AND expires_at > ?
          AND EXISTS (
            SELECT 1 FROM entries n JOIN events e ON e.id = n.event_id
            JOIN memberships m ON m.club_id = e.club_id AND m.user_id = n.user_id
            WHERE n.id = offers.entry_id AND n.status = 'OFFERED' AND n.user_id = ?
              AND e.status = 'PUBLISHED' AND e.registration_closes_at > ?
          )
      `).bind(outcome, action[1], now, userId, now),
      allocate(db, now),
    ]);
    const row = await db.prepare(`
      SELECT o.status, n.event_id FROM offers o JOIN entries n ON n.id = o.entry_id
      WHERE o.id = ?
    `).bind(action[1]).first<{ status: string; event_id: string }>();
    if (row?.status !== outcome) {
      conflict("This offer is no longer available.");
    }
    return json({ entry: await myEntry(db, row.event_id, userId) });
  }
  throw new HttpError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
}
