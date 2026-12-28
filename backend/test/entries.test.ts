import { applyMigrations } from "./migrations";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, expect, test } from "vitest";
import worker from "../src/index";
import { processDeadlines } from "../src/modules/entries";

const origin = "https://event-hub.test";
const runtime = new Miniflare(convertV4MiniflareOptions({
  modules: true,
  script: "export default { fetch: () => new Response() }",
  d1Databases: { DB: "entries-integration" },
}));
let db: Awaited<ReturnType<typeof runtime.getD1Database>>;

beforeAll(async () => {
  db = await runtime.getD1Database("DB");
  await applyMigrations(db);
}, 20000);
afterAll(async () => { await runtime.dispose(); });

function request(path: string, method = "GET", cookie?: string, data?: unknown) {
  const headers = new Headers({ Origin: origin });
  if (cookie) headers.set("Cookie", cookie);
  if (data !== undefined) headers.set("Content-Type", "application/json");
  return worker.fetch(new Request(origin + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
  }), { DB: db, APP_ENV: "local", LOCAL_AUTH_ENABLED: "true" });
}
async function login(name: string) {
  const response = await request("/api/auth/local", "POST", undefined, { name });
  expect(response.status).toBe(201);
  return { cookie: response.headers.get("Set-Cookie")!.split(";")[0], id: (await response.json()).user.id as string };
}
async function fixture(eventCapacity = 2) {
  const owner = await login("Organizer");
  const clubResponse = await request("/api/clubs", "POST", owner.cookie, { name: "Campus club", timezone: "UTC" });
  const clubId = (await clubResponse.json()).id;
  const templateResponse = await request(`/api/clubs/${clubId}/templates`, "POST", owner.cookie, { name: "Singles", capacity: eventCapacity });
  const templateId = (await templateResponse.json()).id;
  const future = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
  const eventResponse = await request("/api/events", "POST", owner.cookie, {
    clubId, templateId, title: "Campus Badminton Open", venue: "Sports hall",
    registrationClosesAt: future(24), checkInClosesAt: future(25), startsAt: future(26),
  });
  expect(eventResponse.status).toBe(201);
  const eventId = (await eventResponse.json()).id;
  expect((await request(`/api/events/${eventId}/publish`, "POST", owner.cookie)).status).toBe(200);
  async function member(name: string) {
    const user = await login(name);
    expect((await request(`/api/clubs/${clubId}/members`, "POST", owner.cookie, { userId: user.id, role: "MEMBER" })).status).toBe(200);
    return user;
  }
  return { owner, clubId, eventId, member };
}
async function entries(cookie: string) {
  const response = await request("/api/me/entries", "GET", cookie);
  expect(response.status).toBe(200);
  return (await response.json()).entries as Array<{id:string; event_id:string; status:string; offer:{id:string;expires_at:string}|null}>;
}
async function activeEntry(cookie: string, eventId: string) {
  return (await entries(cookie)).find(entry => entry.event_id === eventId && ["CONFIRMED", "WAITLISTED", "OFFERED"].includes(entry.status));
}
async function register(eventId: string, cookie: string) {
  return request(`/api/events/${eventId}/entries`, "POST", cookie);
}
async function waitlist(eventId: string, cookie: string) {
  return request(`/api/events/${eventId}/waitlist`, "POST", cookie);
}
async function cancel(eventId: string, cookie: string) {
  return request(`/api/events/${eventId}/entries/me`, "DELETE", cookie);
}
async function accept(offerId: string, cookie: string) {
  return request(`/api/offers/${offerId}/accept`, "POST", cookie);
}
function success(response: Response) { expect(response.status).toBeGreaterThanOrEqual(200); expect(response.status).toBeLessThan(300); }

test("registration requires membership and competing requests cannot overbook the last place", async () => {
  const f = await fixture();
  const outsider = await login("Non-member");
  expect((await register(f.eventId, outsider.cookie)).status).toBe(403);
  expect((await register(f.eventId, "")).status).toBe(401);
  const first = await f.member("First");
  const second = await f.member("Second");
  const third = await f.member("Third");
  success(await register(f.eventId, first.cookie));
  const results = await Promise.all([register(f.eventId, second.cookie), register(f.eventId, third.cookie)]);
  expect(results.map(response => response.status >= 200 && response.status < 300).filter(Boolean)).toHaveLength(1);
  expect(results.map(response => response.status)).toContain(409);
  const count = await db.prepare("SELECT COUNT(*) AS n FROM entries WHERE event_id=? AND status IN ('CONFIRMED','OFFERED')").bind(f.eventId).first<{n:number}>();
  expect(count!.n).toBe(2);
  success(await register(f.eventId, first.cookie));
  expect((await entries(first.cookie)).filter(entry => entry.event_id === f.eventId && entry.status === "CONFIRMED")).toHaveLength(1);
});

test("a cancellation offers one reserved place to the queue and ownership protects the offer", async () => {
  const f = await fixture();
  const first = await f.member("Confirmed one");
  const second = await f.member("Confirmed two");
  const maya = await f.member("Maya");
  const next = await f.member("Next");
  const late = await f.member("Late registration");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, maya.cookie));
  success(await waitlist(f.eventId, next.cookie));
  const cancellationRace = await Promise.all([cancel(f.eventId, first.cookie), register(f.eventId, late.cookie)]);
  success(cancellationRace[0]);
  expect(cancellationRace[1].status).toBe(409);
  success(await cancel(f.eventId, first.cookie));
  const offered = await activeEntry(maya.cookie, f.eventId);
  expect(offered!.status).toBe("OFFERED");
  expect(offered!.offer).not.toBeNull();
  expect(new Date(offered!.offer!.expires_at).getTime()).toBeGreaterThan(Date.now());
  expect((await activeEntry(next.cookie, f.eventId))!.status).toBe("WAITLISTED");
  expect((await register(f.eventId, late.cookie)).status).toBe(409);
  expect((await accept(offered!.offer!.id, next.cookie)).status).toBe(403);
  const notes = await (await request("/api/me/notifications", "GET", maya.cookie)).json();
  expect(notes.notifications.filter((note: {offer_id:string}) => note.offer_id === offered!.offer!.id)).toHaveLength(1);
  await processDeadlines(db);
  await processDeadlines(db);
  const repeatedNotes = await (await request("/api/me/notifications", "GET", maya.cookie)).json();
  expect(repeatedNotes.notifications.filter((note: {offer_id:string}) => note.offer_id === offered!.offer!.id)).toHaveLength(1);
  const accepted = await Promise.all([accept(offered!.offer!.id, maya.cookie), accept(offered!.offer!.id, maya.cookie)]);
  for (const response of accepted) success(response);
  expect((await activeEntry(maya.cookie, f.eventId))!.status).toBe("CONFIRMED");
  const outsider = await login("Other organizer");
  expect((await request(`/api/organizer/events/${f.eventId}/entries`, "GET", outsider.cookie)).status).toBe(403);
  const roster = await request(`/api/organizer/events/${f.eventId}/entries`, "GET", f.owner.cookie);
  expect(roster.status).toBe(200);
  expect((await roster.json()).entries).toContainEqual(expect.objectContaining({user_id:maya.id,status:"CONFIRMED"}));
});

test("decline and expiry advance the queue once, and rejoining goes to the tail", async () => {
  const f = await fixture();
  const first = await f.member("First confirmed");
  const second = await f.member("Second confirmed");
  const maya = await f.member("Maya queued");
  const next = await f.member("Next queued");
  const last = await f.member("Last queued");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, maya.cookie));
  success(await waitlist(f.eventId, next.cookie));
  success(await waitlist(f.eventId, last.cookie));
  success(await cancel(f.eventId, first.cookie));
  const mayaOffer = (await activeEntry(maya.cookie, f.eventId))!.offer!;
  success(await request(`/api/offers/${mayaOffer.id}/decline`, "POST", maya.cookie));
  const nextOffer = (await activeEntry(next.cookie, f.eventId))!.offer!;
  expect(nextOffer).not.toBeNull();
  success(await waitlist(f.eventId, maya.cookie));
  await db.prepare("UPDATE offers SET expires_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z", nextOffer.id).run();
  const lateAccept = await accept(nextOffer.id, next.cookie);
  expect(lateAccept.status).toBe(409);
  await processDeadlines(db);
  await processDeadlines(db);
  expect((await activeEntry(last.cookie, f.eventId))!.status).toBe("OFFERED");
  expect((await activeEntry(maya.cookie, f.eventId))!.status).toBe("WAITLISTED");
  expect(await activeEntry(next.cookie, f.eventId)).toBeUndefined();
  const occupied = await db.prepare("SELECT COUNT(*) AS n FROM entries WHERE event_id=? AND status IN ('CONFIRMED','OFFERED')").bind(f.eventId).first<{n:number}>();
  expect(occupied!.n).toBe(2);
});

test("registration closure invalidates queued entries and reservations and rejects late acceptance", async () => {
  const f = await fixture();
  const first = await f.member("First");
  const second = await f.member("Second");
  const offeredUser = await f.member("Offered");
  const queuedUser = await f.member("Queued");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, offeredUser.cookie));
  success(await waitlist(f.eventId, queuedUser.cookie));
  success(await cancel(f.eventId, first.cookie));
  const offer = (await activeEntry(offeredUser.cookie, f.eventId))!.offer!;
  await db.prepare("UPDATE events SET registration_closes_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z", f.eventId).run();
  expect((await accept(offer.id, offeredUser.cookie)).status).toBe(409);
  await processDeadlines(db);
  await processDeadlines(db);
  expect(await activeEntry(offeredUser.cookie, f.eventId)).toBeUndefined();
  expect(await activeEntry(queuedUser.cookie, f.eventId)).toBeUndefined();
  expect((await register(f.eventId, offeredUser.cookie)).status).toBe(409);
  expect((await waitlist(f.eventId, queuedUser.cookie)).status).toBe(409);
  expect((await cancel(f.eventId, second.cookie)).status).toBe(409);
  expect((await activeEntry(second.cookie, f.eventId))!.status).toBe("CONFIRMED");
  const activeOffers = await db.prepare("SELECT COUNT(*) AS n FROM offers o JOIN entries e ON e.id=o.entry_id WHERE e.event_id=? AND o.status='ACTIVE'").bind(f.eventId).first<{n:number}>();
  expect(activeOffers!.n).toBe(0);
});


test("concurrent offer decisions and scheduled expiry cannot allocate more than capacity", async () => {
  const f = await fixture();
  const first = await f.member("First");
  const second = await f.member("Second");
  const maya = await f.member("Maya");
  const next = await f.member("Next");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, maya.cookie));
  success(await waitlist(f.eventId, next.cookie));
  success(await cancel(f.eventId, first.cookie));
  const offer = (await activeEntry(maya.cookie, f.eventId))!.offer!;
  const decisions = await Promise.all([
    accept(offer.id, maya.cookie),
    request(`/api/offers/${offer.id}/decline`, "POST", maya.cookie),
    processDeadlines(db),
  ]);
  expect([200, 201, 409]).toContain((decisions[0] as Response).status);
  expect([200, 201, 409]).toContain((decisions[1] as Response).status);
  const count = await db.prepare("SELECT COUNT(*) AS n FROM entries WHERE event_id=? AND status IN ('CONFIRMED','OFFERED')").bind(f.eventId).first<{n:number}>();
  expect(count!.n).toBeLessThanOrEqual(2);
  const mayaStatus = await activeEntry(maya.cookie, f.eventId);
  const nextStatus = await activeEntry(next.cookie, f.eventId);
  expect([mayaStatus?.status, nextStatus?.status].filter(status => status === "OFFERED" || status === "CONFIRMED")).toHaveLength(1);
  const duplicates = await db.prepare("SELECT user_id,COUNT(*) AS n FROM entries WHERE event_id=? AND status IN ('CONFIRMED','WAITLISTED','OFFERED') GROUP BY user_id HAVING COUNT(*)>1").bind(f.eventId).all();
  expect(duplicates.results).toHaveLength(0);
});

test("expired reservation racing with scheduler and new registration preserves queue priority", async () => {
  const f = await fixture();
  const first = await f.member("First");
  const second = await f.member("Second");
  const expired = await f.member("Expired");
  const next = await f.member("Next");
  const newUser = await f.member("New");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, expired.cookie));
  success(await waitlist(f.eventId, next.cookie));
  success(await cancel(f.eventId, first.cookie));
  const offer = (await activeEntry(expired.cookie, f.eventId))!.offer!;
  await db.prepare("UPDATE offers SET expires_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z", offer.id).run();
  const responses = await Promise.all([
    accept(offer.id, expired.cookie), processDeadlines(db),
    register(f.eventId, newUser.cookie), cancel(f.eventId, first.cookie),
  ]);
  expect((responses[0] as Response).status).toBe(409);
  expect((responses[2] as Response).status).toBe(409);
  expect((await activeEntry(next.cookie, f.eventId))!.status).toBe("OFFERED");
  expect(await activeEntry(expired.cookie, f.eventId)).toBeUndefined();
  expect(await activeEntry(newUser.cookie, f.eventId)).toBeUndefined();
  const saved = await db.prepare("SELECT status FROM offers WHERE id=?").bind(offer.id).first<{status:string}>();
  expect(saved!.status).toBe("EXPIRED");
  const count = await db.prepare("SELECT COUNT(*) AS n FROM entries WHERE event_id=? AND status IN ('CONFIRMED','OFFERED')").bind(f.eventId).first<{n:number}>();
  expect(count!.n).toBe(2);
});

test("membership loss prevents offer acceptance and new allocations", async () => {
  const f = await fixture();
  const first = await f.member("First");
  const second = await f.member("Second");
  const removed = await f.member("Removed member");
  const next = await f.member("Eligible member");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, removed.cookie));
  success(await waitlist(f.eventId, next.cookie));
  success(await cancel(f.eventId, first.cookie));
  const offer = (await activeEntry(removed.cookie, f.eventId))!.offer!;
  await db.prepare("DELETE FROM memberships WHERE club_id=? AND user_id=?").bind(f.clubId, removed.id).run();
  expect([403, 409]).toContain((await accept(offer.id, removed.cookie)).status);
  expect((await activeEntry(removed.cookie, f.eventId))?.status).not.toBe("CONFIRMED");
  expect((await register(f.eventId, removed.cookie)).status).toBe(403);
  await processDeadlines(db);
  expect((await activeEntry(next.cookie, f.eventId))!.status).toBe("OFFERED");
});


test("one deadline batch fills every freed place and database capacity guards reject overflow", async () => {
  const f = await fixture(3);
  const occupied = await Promise.all([f.member("Occupied 1"), f.member("Occupied 2"), f.member("Occupied 3")]);
  const waiting = await Promise.all([f.member("Waiting 1"), f.member("Waiting 2"), f.member("Waiting 3")]);
  for (const member of occupied) success(await register(f.eventId, member.cookie));
  for (const member of waiting) success(await waitlist(f.eventId, member.cookie));
  await db.prepare("UPDATE entries SET status='WITHDRAWN' WHERE event_id=? AND status='CONFIRMED'").bind(f.eventId).run();
  await processDeadlines(db);
  for (const member of waiting) expect((await activeEntry(member.cookie, f.eventId))!.status).toBe("OFFERED");
  const count = await db.prepare("SELECT COUNT(*) AS n FROM entries WHERE event_id=? AND status IN ('CONFIRMED','OFFERED')").bind(f.eventId).first<{n:number}>();
  expect(count!.n).toBe(3);
  await expect(db.prepare("INSERT INTO entries(event_id,user_id,status,registered_at) VALUES (?,?,'CONFIRMED',?)")
    .bind(f.eventId, occupied[0].id, new Date().toISOString()).run()).rejects.toThrow();
  const oldEntry = await db.prepare("SELECT id FROM entries WHERE event_id=? AND user_id=? ORDER BY id DESC LIMIT 1").bind(f.eventId, occupied[1].id).first<{id:number}>();
  await expect(db.prepare("UPDATE entries SET status='CONFIRMED' WHERE id=?").bind(oldEntry!.id).run()).rejects.toThrow();
});

test("offer deadlines are capped by registration closure and ineligible queued members are skipped", async () => {
  const f = await fixture();
  const first = await f.member("First");
  const second = await f.member("Second");
  const ineligible = await f.member("Former member");
  const eligible = await f.member("Current member");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, ineligible.cookie));
  success(await waitlist(f.eventId, eligible.cookie));
  const closesAt = new Date(Date.now() + 5 * 60000).toISOString();
  await db.prepare("UPDATE events SET registration_closes_at=? WHERE id=?").bind(closesAt, f.eventId).run();
  await db.prepare("DELETE FROM memberships WHERE club_id=? AND user_id=?").bind(f.clubId, ineligible.id).run();
  success(await cancel(f.eventId, first.cookie));
  expect(await activeEntry(ineligible.cookie, f.eventId)).toBeUndefined();
  const entry = await activeEntry(eligible.cookie, f.eventId);
  expect(entry!.status).toBe("OFFERED");
  expect(entry!.offer!.expires_at).toBe(closesAt);
});


test("the Worker scheduled entrypoint expires offers and advances the queue through waitUntil", async () => {
  const f = await fixture();
  const first = await f.member("First");
  const second = await f.member("Second");
  const expired = await f.member("Expired");
  const next = await f.member("Next");
  success(await register(f.eventId, first.cookie));
  success(await register(f.eventId, second.cookie));
  success(await waitlist(f.eventId, expired.cookie));
  success(await waitlist(f.eventId, next.cookie));
  success(await cancel(f.eventId, first.cookie));
  const offer = (await activeEntry(expired.cookie, f.eventId))!.offer!;
  await db.prepare("UPDATE offers SET expires_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z", offer.id).run();
  const work: Promise<unknown>[] = [];
  const context = { waitUntil: (promise: Promise<unknown>) => { work.push(promise); } } as Parameters<typeof worker.scheduled>[2];
  const controller = { scheduledTime: Date.now(), cron: "* * * * *" } as Parameters<typeof worker.scheduled>[0];
  await worker.scheduled(controller, { DB: db }, context);
  expect(work).toHaveLength(1);
  await Promise.all(work);
  const oldOffer = await db.prepare("SELECT status FROM offers WHERE id=?").bind(offer.id).first<{status:string}>();
  expect(oldOffer!.status).toBe("EXPIRED");
  const nextEntry = await db.prepare("SELECT status FROM entries WHERE event_id=? AND user_id=? ORDER BY id DESC LIMIT 1").bind(f.eventId, next.id).first<{status:string}>();
  expect(nextEntry!.status).toBe("OFFERED");
});
