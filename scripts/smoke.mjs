function attribute(tag, name) {
  return tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find(value => value !== undefined);
}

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
  if (page.status !== 200 || !page.headers.get("content-type")?.includes("text/html")) {
    throw new Error("Frontend HTML check failed.");
  }
  const html = await page.text();
  if (!html.includes('<div id="root">')) throw new Error("Frontend HTML check failed.");

  // Vite emits quoted URLs on its module scripts and stylesheet links.
  const scripts = (html.match(/<script\b[^>]*>/gi) ?? [])
    .filter(tag => attribute(tag, "type")?.toLowerCase() === "module")
    .map(tag => attribute(tag, "src")).filter(Boolean);
  const stylesheets = (html.match(/<link\b[^>]*>/gi) ?? [])
    .filter(tag => attribute(tag, "rel")?.toLowerCase().split(/\s+/).includes("stylesheet"))
    .map(tag => attribute(tag, "href")).filter(Boolean);
  if (!scripts.length || !stylesheets.length) {
    throw new Error("Frontend HTML is missing a JavaScript module or stylesheet.");
  }

  const origin = new URL(baseUrl).origin;
  const checkAsset = async (path, kind, mimePattern) => {
    const url = new URL(path, baseUrl);
    if (url.origin !== origin || url.username || url.password) {
      throw new Error(`Frontend ${kind} URL must be on the deployment origin.`);
    }
    const response = await get(url);
    const mimeType = response.headers.get("content-type")?.split(";")[0].trim() ?? "";
    if (response.status !== 200 || !mimePattern.test(mimeType) || !(await response.text()).trim()) {
      throw new Error(`Frontend ${kind} check failed for ${url.pathname}.`);
    }
  };
  await Promise.all([
    ...scripts.map(path => checkAsset(path, "JavaScript", /^(?:application|text)\/(?:java|ecma)script$/i)),
    ...stylesheets.map(path => checkAsset(path, "CSS", /^text\/css$/i)),
  ]);
}
