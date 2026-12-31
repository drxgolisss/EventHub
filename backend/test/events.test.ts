import { applyMigrations } from "./migrations";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, expect, test } from "vitest";
import worker from "../src/index";

const origin = "https://event-hub.test";
const runtime = new Miniflare(convertV4MiniflareOptions({
  modules: true,
  script: "export default { fetch: () => new Response() }",
  d1Databases: { DB: "event-hub-events-test" },
}));
let db: Awaited<ReturnType<typeof runtime.getD1Database>>;

beforeAll(async () => {
  db = await runtime.getD1Database("DB");
  await applyMigrations(db);
}, 20000);
afterAll(async () => { await runtime.dispose(); });

function request(path: string, method = "GET", data?: unknown, cookie?: string, localLoginEnabled = true, requestOrigin: string | null = origin) {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  if (requestOrigin) headers.set("Origin", requestOrigin);
  if (data !== undefined) headers.set("Content-Type", "application/json");
  return worker.fetch(new Request(origin + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
  }), { DB: db, APP_ENV: "local", LOCAL_AUTH_ENABLED: localLoginEnabled ? "true" : undefined });
}
async function login(name: string) {
  const response = await request("/api/auth/local", "POST", { name });
  expect(response.status).toBe(201);
  const setCookie = response.headers.get("Set-Cookie")!;
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("SameSite=Lax");
  expect(setCookie).toContain("Secure");
  return { cookie: setCookie.split(";")[0], user: (await response.json()).user };
}
function draft(clubId: string, templateId: string, overrides: Record<string, unknown> = {}) {
  const future = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
  return { clubId, templateId, title: "Campus Badminton Open", venue: "North Sports Hall", registrationClosesAt: future(24), checkInClosesAt: future(25), startsAt: future(26), ...overrides };
}

test("local login is explicitly enabled and mutations require the same origin", async () => {
  expect((await request("/api/auth/local", "POST", { name: "Blocked" }, undefined, false)).status).toBe(404);
  expect((await request("/api/auth/local", "POST", { name: "Blocked" }, undefined, true, null)).status).toBe(403);
  expect((await request("/api/auth/local", "POST", { name: "Blocked" }, undefined, true, "https://other.test")).status).toBe(403);
  expect((await request("/api/clubs", "POST", { name: "Club", timezone: "UTC" })).status).toBe(401);
});

test("test login fails closed outside local development even if its flag is enabled", async () => {
  for (const environment of [undefined, "staging", "production"]) {
    const env = { DB: db, APP_ENV: environment, LOCAL_AUTH_ENABLED: "true" };
    const response = await worker.fetch(new Request(origin + "/api/auth/local", {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Must not be created" }),
    }), env);
    expect(response.status).toBe(404);
    const profile = await worker.fetch(new Request(origin + "/api/me"), env);
    expect((await profile.json()).localLoginEnabled).toBe(false);
  }
});

test("sessions identify their user, expire, and are revoked by logout", async () => {
  const account = await login("Maya");
  const profile = await (await request("/api/me", "GET", undefined, account.cookie)).json();
  expect(profile.user).toEqual(account.user);
  await db.prepare("UPDATE sessions SET expires_at=? WHERE user_id=?").bind("2000-01-01T00:00:00.000Z", account.user.id).run();
  expect((await (await request("/api/me", "GET", undefined, account.cookie)).json()).user).toBeNull();
  const active = await login("Maya active");
  expect((await request("/api/auth/logout", "POST", undefined, active.cookie)).status).toBe(200);
  expect((await (await request("/api/me", "GET", undefined, active.cookie)).json()).user).toBeNull();
});

test("club roles, template snapshots and publication follow the organizer workflow", async () => {
  const owner = await login("Organizer");
  const outsider = await login("Other club organizer");
  const member = await login("Player");
  const created = await request("/api/clubs", "POST", { name: "Campus Club", timezone: "Europe/Warsaw" }, owner.cookie);
  expect(created.status).toBe(201);
  const clubId = (await created.json()).id;
  const profile = await (await request("/api/me", "GET", undefined, owner.cookie)).json();
  expect(profile.memberships).toContainEqual({ club_id: clubId, name: "Campus Club", role: "OWNER" });
  expect((await request("/api/clubs", "POST", { name: "Invalid", timezone: "Bad/Zone" }, owner.cookie)).status).toBe(400);
  expect((await request(`/api/clubs/${clubId}/templates`, "POST", { name: "Singles", capacity: 16 }, outsider.cookie)).status).toBe(403);
  const templateResponse = await request(`/api/clubs/${clubId}/templates`, "POST", { name: "Singles", capacity: 16 }, owner.cookie);
  expect(templateResponse.status).toBe(201);
  const templateId = (await templateResponse.json()).id;
  expect((await request("/api/events", "POST", draft(clubId, templateId), outsider.cookie)).status).toBe(403);
  expect((await request("/api/events", "POST", draft(clubId, "foreign-template"), owner.cookie)).status).toBe(404);
  const malformed = new Request(origin + "/api/clubs", {method:"POST", headers:{Origin:origin,Cookie:owner.cookie,"Content-Type":"application/json"},body:"{"});
  expect((await worker.fetch(malformed,{DB:db})).status).toBe(400);
  expect((await request("/api/events", "POST", draft(clubId, templateId, { checkInClosesAt: new Date().toISOString() }), owner.cookie)).status).toBe(400);
  expect((await request("/api/events", "POST", draft(clubId, templateId, { capacity: 0 }), owner.cookie)).status).toBe(400);
  const eventResponse = await request("/api/events", "POST", draft(clubId, templateId), owner.cookie);
  expect(eventResponse.status).toBe(201);
  const eventId = (await eventResponse.json()).id;
  expect((await (await request("/api/events")).json()).events.map((event: {id:string}) => event.id)).not.toContain(eventId);
  const ownedEvents = (await (await request("/api/events", "GET", undefined, owner.cookie)).json()).events;
  expect(ownedEvents).toContainEqual(expect.objectContaining({ id: eventId, status: "DRAFT", capacity: 16 }));
  await db.prepare("UPDATE templates SET settings=?,version=2 WHERE id=?").bind(JSON.stringify({capacity:32}),templateId).run();
  const saved = await db.prepare("SELECT template_snapshot,capacity FROM events WHERE id=?").bind(eventId).first();
  expect(JSON.parse(saved!.template_snapshot as string)).toEqual({version:1,settings:{capacity:16}});
  expect(saved!.capacity).toBe(16);
  expect((await request(`/api/clubs/${clubId}/members`, "POST", { userId: member.user.id, role: "MEMBER" }, owner.cookie)).status).toBe(200);
  expect((await request(`/api/events/${eventId}/publish`, "POST", undefined, member.cookie)).status).toBe(403);
  expect((await request(`/api/clubs/${clubId}/members`, "POST", { userId: outsider.user.id, role: "ORGANIZER" }, member.cookie)).status).toBe(403);
  const expiredResponse = await request("/api/events", "POST", draft(clubId, templateId), owner.cookie);
  const expiredId = (await expiredResponse.json()).id;
  await db.prepare("UPDATE events SET registration_closes_at=? WHERE id=?").bind("2000-01-01T00:00:00.000Z",expiredId).run();
  expect((await request(`/api/events/${expiredId}/publish`, "POST", undefined, owner.cookie)).status).toBe(409);
  expect((await request(`/api/events/${eventId}/publish`, "POST", undefined, owner.cookie)).status).toBe(200);
  expect((await request(`/api/events/${eventId}/publish`, "POST", undefined, owner.cookie)).status).toBe(409);
  expect((await (await request("/api/events")).json()).events).toContainEqual(expect.objectContaining({id:eventId,status:"PUBLISHED"}));
});

test("publishing checks the current organizer role at the write", async () => {
  const owner = await login("Club owner");
  const organizer = await login("Club organizer");
  const club = await request("/api/clubs", "POST", { name: "Racing Club", timezone: "UTC" }, owner.cookie);
  const clubId = (await club.json()).id;
  const membersPath = `/api/clubs/${clubId}/members`;
  const template = await request(`/api/clubs/${clubId}/templates`, "POST", { name: "Singles", capacity: 16 }, owner.cookie);
  const event = await request("/api/events", "POST", draft(clubId, (await template.json()).id), owner.cookie);
  expect(event.status).toBe(201);
  const eventId = (await event.json()).id;
  expect((await request(membersPath, "POST", { userId: organizer.user.id, role: "ORGANIZER" }, owner.cookie)).status).toBe(200);

  let demoted = false;
  const database = new Proxy(db, {
    get(target, key) {
      if (key !== "prepare") {
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return (sql: string) => {
        const statement = target.prepare(sql);
        if (demoted || !sql.startsWith("SELECT role FROM memberships")) return statement;
        return {
          bind(...values: unknown[]) {
            return {
              async first() {
                const permission = await statement.bind(...values).first();
                const response = await request(membersPath, "POST", { userId: organizer.user.id, role: "MEMBER" }, owner.cookie);
                expect(response.status).toBe(200);
                demoted = true;
                return permission;
              },
            };
          },
        };
      };
    },
  });
  const publish = await worker.fetch(new Request(`${origin}/api/events/${eventId}/publish`, {
    method: "POST",
    headers: { Origin: origin, Cookie: organizer.cookie },
  }), { DB: database });
  expect(demoted).toBe(true);
  expect(publish.status).toBe(403);
  expect(await db.prepare("SELECT status FROM events WHERE id = ?").bind(eventId).first())
    .toEqual({ status: "DRAFT" });
});
