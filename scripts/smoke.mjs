export async function smoke(baseUrl, target, revision, fetcher = fetch) {
  const get = path => fetcher(new URL(path, baseUrl), {
    redirect: "error", signal: AbortSignal.timeout(10_000), headers: { "Cache-Control": "no-cache" },
  });
  const health = await get("/api/health");
  if (health.status !== 200 || (await health.json()).status !== "ok" ||
      health.headers.get("X-EventHub-Environment") !== target ||
      health.headers.get("X-EventHub-Revision") !== revision) {
    throw new Error("Readiness check did not match the deployed environment and revision.");
  }
  const me = await get("/api/me");
  const profile = await me.json();
  if (me.status !== 200 || profile.localLoginEnabled !== false || profile.user !== null) {
    throw new Error("Deployed authentication defaults failed the smoke check.");
  }
  const page = await get("/");
  if (page.status !== 200 || !page.headers.get("content-type")?.includes("text/html") ||
      !(await page.text()).includes('<div id="root">')) {
    throw new Error("Frontend asset check failed.");
  }
}
