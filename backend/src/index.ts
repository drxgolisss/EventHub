import { runScheduledJobs } from "./jobs/scheduled";
import { application, HttpError } from "./modules/application";
import { healthPath, type ApiErrorResponse, type HealthResponse } from "../../shared/api";

interface Env {
  DB: D1Database;
  LOCAL_AUTH_ENABLED?: string;
  APP_ENV?: string;
  RELEASE_SHA?: string;
}

function apiError(
  status: number,
  code: ApiErrorResponse["error"]["code"],
  message: string,
  extraHeaders?: HeadersInit,
): Response {
  const body: ApiErrorResponse = { error: { code, message } };
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== healthPath) {
      try { return await application(request, env); }
      catch (error) {
        if (error instanceof HttpError) return apiError(error.status, error.code, error.message);
        console.error("API request failed", error);
        return apiError(500, "INTERNAL_ERROR", "The request could not be completed.");
      }
    }
    if (request.method !== "GET") {
      return apiError(405, "METHOD_NOT_ALLOWED", "Use GET for this route.", { Allow: "GET" });
    }

    try {
      // An empty clubs table is healthy. A missing table indicates migrations are pending.
      await env.DB.prepare("SELECT id FROM clubs LIMIT 1").first();
    } catch (error) {
      console.error("Event Hub D1 readiness check failed", error);
      return apiError(503, "DATABASE_UNAVAILABLE", "The database is not ready.");
    }

    const body: HealthResponse = { status: "ok" };
    return Response.json(body, { headers: {
      "Cache-Control": "no-store",
      "X-EventHub-Environment": env.APP_ENV ?? "unknown",
      "X-EventHub-Revision": env.RELEASE_SHA ?? "development",
    } });
  },
  async scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext): Promise<void> {
    context.waitUntil(runScheduledJobs(env.DB));
  },
} satisfies ExportedHandler<Env>;
