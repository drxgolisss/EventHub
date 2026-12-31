import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { healthPath } from "../../shared/api";
import worker from "../src/index";

const runtime = new Miniflare(convertV4MiniflareOptions({
  modules: true,
  script: "export default { fetch: () => new Response() }",
  d1Databases: { DB: "event-hub-test" },
}));

let db: Awaited<ReturnType<typeof runtime.getD1Database>>;

beforeAll(async () => {
  db = await runtime.getD1Database("DB");
});

afterAll(async () => {
  await runtime.dispose();
});

function request(path: string, method = "GET") {
  return worker.fetch(new Request(new URL(path, "https://event-hub.test"), { method }), { DB: db });
}

test("reports the database as unavailable until the migration is applied", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const response = await request(healthPath);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: { code: "DATABASE_UNAVAILABLE", message: "The database is not ready." },
    });

    const migration = new URL("../migrations/0001_clubs.sql", import.meta.url);
    await db.prepare(await readFile(migration, "utf8")).run();

    const ready = await request(healthPath);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: "ok" });
  } finally {
    log.mockRestore();
  }
});

test("unknown API routes return a JSON 404", async () => {
  const response = await request("/api/unknown");
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
});

test("readiness identifies the deployed environment and revision", async () => {
  const revision = "a".repeat(40);
  const response = await worker.fetch(new Request("https://event-hub.test/api/health"), {
    DB: db, APP_ENV: "staging", RELEASE_SHA: revision,
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("X-EventHub-Environment")).toBe("staging");
  expect(response.headers.get("X-EventHub-Revision")).toBe(revision);
});

test("the readiness endpoint only accepts GET", async () => {
  const response = await request(healthPath, "POST");
  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe("GET");
  expect(await response.json()).toMatchObject({ error: { code: "METHOD_NOT_ALLOWED" } });
});
