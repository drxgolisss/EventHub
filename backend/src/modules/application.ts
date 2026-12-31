import { entryRoutes, isEntryRoute, processDeadlines } from "./entries";
import type { ApiErrorResponse } from "../../../shared/api";
export interface AppEnv { DB: D1Database; LOCAL_AUTH_ENABLED?: string; APP_ENV?: string }
export class HttpError extends Error {
  constructor(public status: number, public code: ApiErrorResponse["error"]["code"], message: string) { super(message); }
}
export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  const result = new Headers(headers);
  result.set("Cache-Control", "no-store");
  return Response.json(data, { status, headers: result });
}
function fail(status: number, code: ApiErrorResponse["error"]["code"], message: string): never { throw new HttpError(status, code, message); }
async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const data = await request.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } catch { return fail(400, "INVALID_INPUT", "Expected a JSON object."); }
}
function text(value: unknown, label: string, max = 120): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) return fail(400, "INVALID_INPUT", label + " is invalid.");
  return value.trim();
}
function capacity(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 2 || value > 256) return fail(400, "INVALID_INPUT", "Capacity must be an integer from 2 to 256.");
  return value;
}
function instant(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) return fail(400, "INVALID_INPUT", "An ISO timestamp with timezone is required.");
  return new Date(value).toISOString();
}
async function identity(request: Request, env: AppEnv) {
  const token = request.headers.get("cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith("eh_session="))?.slice(11);
  if (!token) return null;
  return env.DB.prepare("SELECT u.id,u.name FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires_at>?")
    .bind(token, new Date().toISOString()).first<{id:string;name:string}>();
}
function clubRole(db: D1Database, clubId: string, userId: string) {
  return db.prepare("SELECT role FROM memberships WHERE club_id = ? AND user_id = ?").bind(clubId, userId);
}
function requireRole(row: { role: string } | null | undefined, allowed: string[]) {
  if (!row || !allowed.includes(row.role)) fail(403,"FORBIDDEN","Club permission is required.");
}
async function role(env: AppEnv, clubId: string, userId: string, allowed: string[]) {
  requireRole(await clubRole(env.DB, clubId, userId).first<{ role: string }>(), allowed);
}
export async function application(request: Request, env: AppEnv): Promise<Response> {
  const path = new URL(request.url).pathname;
  const method = request.method;
  if (!["GET","HEAD","OPTIONS"].includes(method)) {
    if (request.headers.get("origin") !== new URL(request.url).origin) fail(403,"FORBIDDEN","A same-origin request is required.");
  }
  const user = await identity(request,env);
  if (path === "/api/me" && method === "GET") {
    const memberships = user ? (await env.DB.prepare("SELECT m.club_id,c.name,m.role FROM memberships m JOIN clubs c ON c.id=m.club_id WHERE user_id=?").bind(user.id).all()).results : [];
    return json({user,memberships,localLoginEnabled:env.APP_ENV === "local" && env.LOCAL_AUTH_ENABLED === "true"});
  }
  if (path === "/api/auth/local" && method === "POST") {
    if (env.APP_ENV !== "local" || env.LOCAL_AUTH_ENABLED !== "true") fail(404,"NOT_FOUND","Local login is disabled.");
    const data = await body(request);
    const id = crypto.randomUUID(), token = crypto.randomUUID();
    const name = text(data.name,"Name");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users(id,name) VALUES (?,?)").bind(id,name),
      env.DB.prepare("INSERT INTO sessions(token,user_id,expires_at) VALUES (?,?,?)").bind(token,id,new Date(Date.now()+86400000).toISOString()),
    ]);
    return json({user:{id,name}},201,{"Set-Cookie":cookie(request,token,86400)});
  }
  if (path === "/api/auth/logout" && method === "POST") {
    const token = request.headers.get("cookie")?.match(/(?:^|;\s*)eh_session=([^;]+)/)?.[1];
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token=?").bind(token).run();
    return json({ok:true},200,{"Set-Cookie":cookie(request,"",0)});
  }
  if (isEntryRoute(path)) {
    if (!user) fail(401,"UNAUTHENTICATED","Sign in to continue.");
    return entryRoutes(request,env,user.id);
  }
  if (path === "/api/events" && method === "GET") {
    await processDeadlines(env.DB);
    const rows = await env.DB.prepare("SELECT e.*, (e.status='PUBLISHED' AND e.registration_closes_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')) AS registration_closed, (SELECT COUNT(*) FROM entries n WHERE n.event_id=e.id AND n.status='CONFIRMED') AS confirmed_count, (SELECT COUNT(*) FROM entries n WHERE n.event_id=e.id AND n.status='OFFERED') AS offered_count, (SELECT COUNT(*) FROM entries n WHERE n.event_id=e.id AND n.status='WAITLISTED') AS waitlisted_count FROM events e WHERE status='PUBLISHED' OR EXISTS(SELECT 1 FROM memberships m WHERE m.club_id=e.club_id AND m.user_id=? AND m.role IN ('OWNER','ORGANIZER')) ORDER BY starts_at,id").bind(user?.id ?? "").all();
    return json({events:rows.results.map(row=>({...row,registration_closed:Boolean(row.registration_closed)}))});
  }
  const known = path === "/api/clubs" || path === "/api/events" || /^\/api\/clubs\/[^/]+\/(members|templates)$/.test(path) || /^\/api\/events\/[^/]+\/publish$/.test(path);
  if (!known) fail(404,"NOT_FOUND","API route not found.");
  if (!user) fail(401,"UNAUTHENTICATED","Sign in to continue.");
  if (path === "/api/clubs" && method === "POST") {
    const data = await body(request), id = crypto.randomUUID();
    const name = text(data.name,"Club name"), timezone = text(data.timezone,"Timezone");
    try { new Intl.DateTimeFormat("en",{timeZone:timezone}); } catch { fail(400,"INVALID_INPUT","Unknown timezone."); }
    await env.DB.batch([
      env.DB.prepare("INSERT INTO clubs(id,name,timezone) VALUES (?,?,?)").bind(id,name,timezone),
      env.DB.prepare("INSERT INTO memberships(club_id,user_id,role) VALUES (?,?,'OWNER')").bind(id,user.id),
    ]);
    return json({id},201);
  }
  const clubRoute = path.match(/^\/api\/clubs\/([^/]+)\/(members|templates)$/);
  if (clubRoute) {
    const [,clubId,resource] = clubRoute;
    if (resource === "templates" && method === "GET") {
      const [permission, rows] = await env.DB.batch<Record<string, unknown>>([
        clubRole(env.DB, clubId, user.id),
        env.DB.prepare("SELECT * FROM templates WHERE club_id=? ORDER BY name,id").bind(clubId),
      ]);
      requireRole(permission.results[0] as { role: string } | undefined, ["OWNER", "ORGANIZER"]);
      return json({templates:rows.results.map(row=>({...row,settings:JSON.parse(row.settings as string)}))});
    }
    await role(env,clubId,user.id,resource === "members" ? ["OWNER"] : ["OWNER","ORGANIZER"]);
    if (method === "POST") {
      const data = await body(request);
      if (resource === "members") {
        const memberId = text(data.userId,"User ID");
        if (!["MEMBER","ORGANIZER"].includes(String(data.role))) fail(400,"INVALID_INPUT","Invalid member role.");
        if (!await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(memberId).first()) fail(404,"NOT_FOUND","User not found.");
        if (memberId === user.id) fail(409,"CONFLICT","The owner role cannot be changed here.");
        const result = await env.DB.prepare(`
          INSERT INTO memberships(club_id, user_id, role)
          SELECT club_id, ?, ? FROM memberships WHERE club_id = ? AND user_id = ? AND role = 'OWNER'
          ON CONFLICT(club_id, user_id) DO UPDATE SET role = excluded.role WHERE memberships.role != 'OWNER'
        `).bind(memberId, data.role, clubId, user.id).run();
        if (!result.meta.changes) await role(env, clubId, user.id, ["OWNER"]);
        return json({ok:true});
      }
      const id = crypto.randomUUID();
      const result = await env.DB.prepare(`
        INSERT INTO templates(id, club_id, name, settings)
        SELECT ?, club_id, ?, ? FROM memberships
        WHERE club_id = ? AND user_id = ? AND role IN ('OWNER', 'ORGANIZER')
      `).bind(id, text(data.name,"Template name"), JSON.stringify({capacity:capacity(data.capacity)}), clubId, user.id).run();
      if (!result.meta.changes) fail(403,"FORBIDDEN","Club permission is required.");
      return json({id},201);
    }
  }
  if (path === "/api/events" && method === "POST") {
    const data = await body(request), clubId = text(data.clubId,"Club");
    await role(env,clubId,user.id,["OWNER","ORGANIZER"]);
    const template = await env.DB.prepare("SELECT * FROM templates WHERE id=? AND club_id=?").bind(text(data.templateId,"Template"),clubId).first<{id:string;version:number;settings:string}>();
    if (!template) fail(404,"NOT_FOUND","Template not found in this club.");
    const registration = instant(data.registrationClosesAt), checkIn = instant(data.checkInClosesAt), starts = instant(data.startsAt);
    if (!(registration > new Date().toISOString() && registration <= checkIn && checkIn < starts)) fail(400,"INVALID_INPUT","Deadlines must follow registration, check-in, then start.");
    const id = crypto.randomUUID();
    const result = await env.DB.prepare(`
      INSERT INTO events(id, club_id, template_id, template_snapshot, title, venue, capacity,
        registration_closes_at, check_in_closes_at, starts_at, status)
      SELECT ?, club_id, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT' FROM memberships
      WHERE club_id = ? AND user_id = ? AND role IN ('OWNER', 'ORGANIZER')
    `).bind(id, template.id, JSON.stringify({version:template.version,settings:JSON.parse(template.settings)}),
      text(data.title,"Title"), text(data.venue,"Venue",200), capacity(data.capacity ?? JSON.parse(template.settings).capacity),
      registration, checkIn, starts, clubId, user.id).run();
    if (!result.meta.changes) fail(403,"FORBIDDEN","Club permission is required.");
    return json({id},201);
  }
  const publish = path.match(/^\/api\/events\/([^/]+)\/publish$/);
  if (publish && method === "POST") {
    const event = await env.DB.prepare("SELECT club_id FROM events WHERE id=?").bind(publish[1]).first<{club_id:string}>();
    if (!event) fail(404,"NOT_FOUND","Event not found.");
    await role(env,event.club_id,user.id,["OWNER","ORGANIZER"]);
    const result = await env.DB.prepare(`
      UPDATE events SET status = 'PUBLISHED'
      WHERE id = ? AND status = 'DRAFT' AND registration_closes_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        AND EXISTS (
          SELECT 1 FROM memberships m WHERE m.club_id = events.club_id
            AND m.user_id = ? AND m.role IN ('OWNER', 'ORGANIZER')
        )
    `).bind(publish[1], user.id).run();
    if (!result.meta.changes) {
      await role(env, event.club_id, user.id, ["OWNER", "ORGANIZER"]);
      fail(409,"CONFLICT","Only a draft with future registration deadline can be published.");
    }
    return json({ok:true});
  }
  return fail(405,"METHOD_NOT_ALLOWED","Method not allowed.");
}
function cookie(request: Request, token: string, age: number) {
  return "eh_session="+token+"; Path=/; HttpOnly; SameSite=Lax; Max-Age="+age+(new URL(request.url).protocol === "https:" ? "; Secure" : "");
}
