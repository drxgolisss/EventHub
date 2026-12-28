import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { unstable_splitSqlQuery } from "wrangler";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { applyMigrations } from "./migrations";
import worker from "../src/index";
import { runScheduledJobs } from "../src/jobs/scheduled";
import { processPendingNotifications } from "../src/modules/delivery/delivery.service";
import { ConsoleNotificationProvider, type NotificationPayload, type NotificationProvider } from "../src/modules/delivery/providers";

const runtime = new Miniflare(convertV4MiniflareOptions({
  modules: true,
  script: "export default { fetch: () => new Response() }",
  d1Databases: { DB: "delivery-integration", LEGACY: "delivery-legacy-migration" },
}));
let db: Awaited<ReturnType<typeof runtime.getD1Database>>;

beforeAll(async () => {
  db = await runtime.getD1Database("DB");
  await applyMigrations(db);
}, 20000);

beforeEach(async () => {
  const tables = ["notifications", "offers", "entries", "memberships", "events", "templates", "sessions", "users", "clubs"];
  await db.batch(tables.map(table => db.prepare("DELETE FROM " + table)));
});

afterAll(async () => { await runtime.dispose(); });

interface SavedNotification {
  id: number;
  user_id: string;
  offer_id: string;
  delivery_status: string;
  attempts: number;
  last_error: string | null;
  next_retry_at: string | null;
  delivered_at: string | null;
  claim_token: string | null;
  claimed_until: string | null;
}

async function createNotification(database = db) {
  const id = crypto.randomUUID();
  const future = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
  await database.batch([
    database.prepare("INSERT INTO users(id,name) VALUES (?,?)").bind(id,"Notification recipient"),
    database.prepare("INSERT INTO clubs(id,name,timezone) VALUES (?,?,'UTC')").bind(id,"Delivery club"),
    database.prepare("INSERT INTO memberships(club_id,user_id,role) VALUES (?,?,'MEMBER')").bind(id,id),
    database.prepare("INSERT INTO sessions(token,user_id,expires_at) VALUES (?,?,?)").bind(id,id,future(24)),
    database.prepare("INSERT INTO templates(id,club_id,name,settings) VALUES (?,?,'Singles','{\"capacity\":2}')").bind(id,id),
    database.prepare("INSERT INTO events(id,club_id,template_id,template_snapshot,title,venue,capacity,registration_closes_at,check_in_closes_at,starts_at,status) VALUES (?,?,?,'{}','Delivery tournament','Sports hall',2,?,?,?,'PUBLISHED')").bind(id,id,id,future(24),future(25),future(26)),
  ]);
  const entry = await database.prepare("INSERT INTO entries(event_id,user_id,status,registered_at) VALUES (?,?,'WAITLISTED',?) RETURNING id").bind(id,id,new Date().toISOString()).first<{id:number}>();
  await database.prepare("INSERT INTO offers(id,entry_id,expires_at,status,created_at) VALUES (?,?,?,'ACTIVE',?)").bind(id,entry!.id,future(1),new Date().toISOString()).run();
  const notification = await database.prepare("SELECT id FROM notifications WHERE offer_id=?").bind(id).first<{id:number}>();
  return { id: notification!.id, userId: id, offerId: id, cookie: "eh_session=" + id };
}

async function saved(id: number) {
  return (await db.prepare("SELECT * FROM notifications WHERE id=?").bind(id).first<SavedNotification>())!;
}

function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

function collectingProvider(sent: NotificationPayload[]): NotificationProvider {
  return { async send(payload) { sent.push(payload); } };
}

test("existing notifications acquire delivery defaults without changing their in-app data", async () => {
  const legacy = await runtime.getD1Database("LEGACY");
  for (const name of ["0001_clubs.sql", "0002_events.sql", "0003_entries.sql"]) {
    const sql = await readFile(new URL("../migrations/" + name, import.meta.url), "utf8");
    await legacy.batch(unstable_splitSqlQuery(sql).map(statement => legacy.prepare(statement)));
  }
  const notification = await createNotification(legacy);
  const original = await legacy.prepare("SELECT id,user_id,offer_id,message,created_at FROM notifications WHERE id=?").bind(notification.id).first();
  const migration = await readFile(new URL("../migrations/0004_notification_delivery.sql", import.meta.url), "utf8");
  await legacy.batch(unstable_splitSqlQuery(migration).map(statement => legacy.prepare(statement)));
  const updated = await legacy.prepare("SELECT * FROM notifications WHERE id=?").bind(notification.id).first();
  expect(updated).toMatchObject({ ...original, delivery_status: "PENDING", attempts: 0, last_error: null, next_retry_at: null, delivered_at: null });
});

test("the offer trigger creates pending delivery and SENT messages remain visible in the inbox", async () => {
  const notification = await createNotification();
  expect(await saved(notification.id)).toMatchObject({ delivery_status: "PENDING", attempts: 0 });
  const sent: NotificationPayload[] = [];
  await processPendingNotifications(db, collectingProvider(sent));
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ id: String(notification.id), userId: notification.userId, offerId: notification.offerId });
  expect(sent[0].idempotencyKey).toBeTruthy();
  expect(sent[0].signal).toBeInstanceOf(AbortSignal);
  expect(await saved(notification.id)).toMatchObject({ delivery_status: "SENT", attempts: 1, claim_token: null, claimed_until: null, last_error: null, next_retry_at: null });
  expect((await saved(notification.id)).delivered_at).not.toBeNull();
  await processPendingNotifications(db, collectingProvider(sent));
  expect(sent).toHaveLength(1);
  const response = await worker.fetch(new Request("https://event-hub.test/api/me/notifications", { headers: { Cookie: notification.cookie } }), { DB: db });
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.notifications).toContainEqual(expect.objectContaining({ id: notification.id, offer_id: notification.offerId }));
  expect(body.notifications[0]).not.toHaveProperty("delivery_status");
});

test("provider errors schedule retries, respect due time and preserve the idempotency key", async () => {
  const notification = await createNotification();
  const calls: NotificationPayload[] = [];
  const provider: NotificationProvider = { async send(payload) {
    calls.push(payload);
    if (calls.length === 1) throw new Error("Temporary provider outage");
  } };
  const before = Date.now();
  await processPendingNotifications(db, provider);
  const failed = await saved(notification.id);
  expect(failed).toMatchObject({ delivery_status: "PENDING", attempts: 1, last_error: "Temporary provider outage", delivered_at: null, claim_token: null });
  expect(Date.parse(failed.next_retry_at!)).toBeGreaterThanOrEqual(before + 60000);
  await processPendingNotifications(db, provider);
  expect(calls).toHaveLength(1);
  await db.prepare("UPDATE notifications SET next_retry_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z",notification.id).run();
  await processPendingNotifications(db, provider);
  expect(calls).toHaveLength(2);
  expect(calls[0].idempotencyKey).toBe(calls[1].idempotencyKey);
  expect(await saved(notification.id)).toMatchObject({ delivery_status: "SENT", attempts: 2, last_error: null, next_retry_at: null });
});

test("five failed attempts exhaust the budget and do not block healthy messages in the same batch", async () => {
  const failing = await createNotification();
  const healthy = await createNotification();
  const successful: string[] = [];
  const provider: NotificationProvider = { async send(payload) {
    if (payload.id === String(failing.id)) throw new Error("Unavailable");
    successful.push(payload.id);
  } };
  const delays = [60000,300000,900000,3600000];
  for (let attempt = 1; attempt <= 5; attempt++) {
    const before = Date.now();
    await processPendingNotifications(db, provider);
    const row = await saved(failing.id);
    expect(row.attempts).toBe(attempt);
    if (attempt < 5) {
      expect(row.delivery_status).toBe("PENDING");
      expect(Date.parse(row.next_retry_at!)).toBeGreaterThanOrEqual(before + delays[attempt - 1]);
      await db.prepare("UPDATE notifications SET next_retry_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z",failing.id).run();
    }
  }
  expect(await saved(failing.id)).toMatchObject({ delivery_status: "FAILED", attempts: 5, next_retry_at: null, last_error: "Unavailable" });
  expect(await saved(healthy.id)).toMatchObject({ delivery_status: "SENT", attempts: 1 });
  expect(successful).toEqual([String(healthy.id)]);
  await processPendingNotifications(db, provider);
  expect((await saved(failing.id)).attempts).toBe(5);
  const response = await worker.fetch(new Request("https://event-hub.test/api/me/notifications", { headers: { Cookie: failing.cookie } }), { DB: db });
  expect((await response.json()).notifications).toContainEqual(expect.objectContaining({id:failing.id}));
});

test("parallel processors claim disjoint batches and never send a live claim twice", async () => {
  const notifications = await Promise.all([createNotification(),createNotification(),createNotification(),createNotification()]);
  const started = gate();
  const bothStarted = gate();
  const release = gate();
  const sent: string[] = [];
  const provider: NotificationProvider = { async send(payload) {
    sent.push(payload.id);
    started.release();
    if (sent.length === 4) bothStarted.release();
    await release.promise;
  } };
  const first = processPendingNotifications(db, provider, 2);
  await started.promise;
  const second = processPendingNotifications(db, provider, 2);
  await bothStarted.promise;
  // Both workers retain live claims. A third pass must find no additional work.
  const observer: NotificationProvider = { async send(payload) { sent.push(payload.id); } };
  await processPendingNotifications(db, observer, 2);
  release.release();
  await Promise.all([first,second]);
  expect(sent).toHaveLength(4);
  expect(new Set(sent).size).toBe(4);
  for (const notification of notifications) expect(await saved(notification.id)).toMatchObject({delivery_status:"SENT",attempts:1});
});

test("an abandoned lease is recovered and an expired fifth attempt is terminalized", async () => {
  const recover = await createNotification();
  const exhausted = await createNotification();
  const expired = "2000-01-01T00:00:00.000Z";
  await db.batch([
    db.prepare("UPDATE notifications SET attempts=1,claim_token='dead-worker',claimed_until=? WHERE id=?").bind(expired,recover.id),
    db.prepare("UPDATE notifications SET attempts=5,claim_token='dead-worker',claimed_until=? WHERE id=?").bind(expired,exhausted.id),
  ]);
  const sent: NotificationPayload[] = [];
  await processPendingNotifications(db, collectingProvider(sent));
  expect(sent.map(payload=>payload.id)).toEqual([String(recover.id)]);
  expect(await saved(recover.id)).toMatchObject({delivery_status:"SENT",attempts:2});
  expect(await saved(exhausted.id)).toMatchObject({delivery_status:"FAILED",attempts:5,claim_token:null,claimed_until:null});
});

test("an expired worker cannot overwrite the result of a newer claim", async () => {
  const notification = await createNotification();
  const started = gate();
  const release = gate();
  const first = processPendingNotifications(db, { async send() { started.release(); await release.promise; } });
  await started.promise;
  await db.prepare("UPDATE notifications SET claimed_until=? WHERE id=?").bind("2000-01-01T00:00:00.000Z",notification.id).run();
  await processPendingNotifications(db, { async send() { throw new Error("New worker failure"); } });
  const newer = await saved(notification.id);
  expect(newer).toMatchObject({delivery_status:"PENDING",attempts:2,last_error:"New worker failure"});
  release.release();
  await first;
  expect(await saved(notification.id)).toEqual(newer);
});

test("FAILED records below the limit are retried only when due", async () => {
  const notification = await createNotification();
  await db.prepare("UPDATE notifications SET delivery_status='FAILED',attempts=2,next_retry_at=? WHERE id=?").bind(new Date(Date.now()+3600000).toISOString(),notification.id).run();
  const sent: NotificationPayload[] = [];
  await processPendingNotifications(db, collectingProvider(sent));
  expect(sent).toHaveLength(0);
  await db.prepare("UPDATE notifications SET next_retry_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z",notification.id).run();
  await processPendingNotifications(db, collectingProvider(sent));
  expect(sent).toHaveLength(1);
  expect(await saved(notification.id)).toMatchObject({delivery_status:"SENT",attempts:3});
});

test("Console provider supports explicit simulated errors without logging a successful delivery", async () => {
  const notification = await createNotification();
  const logged: NotificationPayload[] = [];
  const provider = new ConsoleNotificationProvider({ shouldFail: () => true, logger: payload => logged.push(payload) });
  await processPendingNotifications(db, provider);
  expect(logged).toHaveLength(0);
  expect(await saved(notification.id)).toMatchObject({delivery_status:"PENDING",attempts:1});
});


test("the scheduled job allocates due offers before attempting notification delivery", async () => {
  const original = await createNotification();
  const nextId = crypto.randomUUID();
  await db.batch([
    db.prepare("UPDATE offers SET expires_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z", original.offerId),
    db.prepare("INSERT INTO users(id,name) VALUES (?,?)").bind(nextId,"Next waiting member"),
    db.prepare("INSERT INTO memberships(club_id,user_id,role) VALUES (?,?,'MEMBER')").bind(original.userId,nextId),
    db.prepare("INSERT INTO entries(event_id,user_id,status,registered_at) VALUES (?,?,'WAITLISTED',?)").bind(original.userId,nextId,new Date().toISOString()),
  ]);
  const sent: NotificationPayload[] = [];
  await runScheduledJobs(db, collectingProvider(sent));
  expect(sent).toContainEqual(expect.objectContaining({userId:nextId}));
  const nextNotification = await db.prepare("SELECT delivery_status FROM notifications WHERE user_id=?").bind(nextId).first<{delivery_status:string}>();
  expect(nextNotification!.delivery_status).toBe("SENT");
  const firstCount = sent.length;
  await runScheduledJobs(db, collectingProvider(sent));
  expect(sent).toHaveLength(firstCount);
});

test("a provider timeout aborts its signal and releases the claim for backoff", async () => {
  const notification = await createNotification();
  let signal: AbortSignal | undefined;
  await processPendingNotifications(db, { send(payload) {
    signal = payload.signal;
    return new Promise<void>(() => {});
  } });
  expect(signal!.aborted).toBe(true);
  expect(await saved(notification.id)).toMatchObject({delivery_status:"PENDING",attempts:1,claim_token:null,claimed_until:null,last_error:"Notification provider timed out."});
  expect((await saved(notification.id)).next_retry_at).not.toBeNull();
}, 20000);

test("an active fifth attempt stays owned until its provider finishes", async () => {
  const notification = await createNotification();
  await db.prepare("UPDATE notifications SET attempts=4 WHERE id=?").bind(notification.id).run();
  const started = gate();
  const release = gate();
  const first = processPendingNotifications(db, { async send() {
    started.release();
    await release.promise;
  } });
  await started.promise;
  const owned = await saved(notification.id);
  expect(owned).toMatchObject({delivery_status:"PENDING",attempts:5});
  expect(owned.claim_token).not.toBeNull();
  const concurrent: NotificationPayload[] = [];
  await processPendingNotifications(db, collectingProvider(concurrent));
  expect(concurrent).toHaveLength(0);
  expect(await saved(notification.id)).toEqual(owned);
  release.release();
  await first;
  expect(await saved(notification.id)).toMatchObject({delivery_status:"SENT",attempts:5,claim_token:null});
});

test("a persistence failure awaits healthy deliveries and leaves its lease recoverable", async () => {
  const failedAck = await createNotification();
  const healthy = await createNotification();
  await db.prepare(`CREATE TRIGGER reject_delivery_ack BEFORE UPDATE OF delivery_status ON notifications
    WHEN NEW.id=${failedAck.id} AND NEW.delivery_status='SENT'
    BEGIN SELECT RAISE(ABORT,'SIMULATED_ACK_FAILURE'); END`).run();
  const calls: NotificationPayload[] = [];
  try {
    await expect(processPendingNotifications(db, collectingProvider(calls))).rejects.toThrow("Notification delivery persistence failed.");
    expect(await saved(healthy.id)).toMatchObject({delivery_status:"SENT",attempts:1});
    const pending = await saved(failedAck.id);
    expect(pending).toMatchObject({delivery_status:"PENDING",attempts:1,last_error:null});
    expect(pending.claim_token).not.toBeNull();
    await processPendingNotifications(db, collectingProvider(calls));
    expect(calls.filter(payload=>payload.id===String(failedAck.id))).toHaveLength(1);
  } finally {
    await db.prepare("DROP TRIGGER reject_delivery_ack").run();
  }
  await db.prepare("UPDATE notifications SET claimed_until=? WHERE id=?").bind("2000-01-01T00:00:00.000Z",failedAck.id).run();
  await processPendingNotifications(db, collectingProvider(calls));
  expect(await saved(failedAck.id)).toMatchObject({delivery_status:"SENT",attempts:2});
  expect(calls.filter(payload=>payload.id===String(failedAck.id))).toHaveLength(2);
});
