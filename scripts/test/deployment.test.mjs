import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deploymentConfig, deploymentUrl, releaseAuthorization, verifyRemoteDatabases } from "../deployment-config.mjs";
import { smoke } from "../smoke.mjs";
import { executeRelease } from "../release-steps.mjs";

const revision = "a".repeat(40);
const values = {
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  STAGING_DATABASE_ID: "11111111-1111-4111-8111-111111111111",
  PRODUCTION_DATABASE_ID: "22222222-2222-4222-8222-222222222222",
};

test("remote configurations isolate both databases and cannot enable test login", () => {
  const staging = deploymentConfig("staging", values, revision);
  const production = deploymentConfig("production", values, revision);
  assert.notEqual(staging.name, production.name);
  assert.notEqual(staging.d1_databases[0].database_id, production.d1_databases[0].database_id);
  assert.deepEqual(production.vars, { APP_ENV: "production", LOCAL_AUTH_ENABLED: "false", RELEASE_SHA: revision });
  assert.throws(() => deploymentConfig(undefined, values, revision));
  assert.throws(() => deploymentConfig("local", values, revision));
  assert.throws(() => deploymentConfig("staging", {}, revision));
  assert.throws(() => deploymentConfig("staging", { ...values, PRODUCTION_DATABASE_ID: values.STAGING_DATABASE_ID }, revision));
});

test("local, legacy and preview database IDs cannot become real deployment targets", () => {
  const configs = ["../../wrangler.jsonc", "../../old_infra/backend/wrangler.jsonc"];
  const ids = configs.flatMap(path => JSON.parse(readFileSync(new URL(path, import.meta.url))).d1_databases.map(db => db.database_id));
  ids.push(deploymentConfig("staging", {}, revision, { dryRun: true }).d1_databases[0].database_id);
  for (const id of ids) {
    assert.throws(() => deploymentConfig("production", { ...values, PRODUCTION_DATABASE_ID: id }, revision));
  }
});

test("production needs the main workflow and exact revision confirmation", () => {
  const authorized = { CLOUDFLARE_API_TOKEN: "test-only", GITHUB_ACTIONS: "true", GITHUB_REF: "refs/heads/main", GITHUB_SHA: revision, CONFIRM_PRODUCTION_SHA: revision };
  releaseAuthorization("production", revision, authorized);
  for (const change of [{ GITHUB_REF: "refs/heads/feature" }, { CONFIRM_PRODUCTION_SHA: "" }, { GITHUB_ACTIONS: "" }, { GITHUB_SHA: "b".repeat(40) }, { CLOUDFLARE_API_TOKEN: "" }]) {
    assert.throws(() => releaseAuthorization("production", revision, { ...authorized, ...change }));
  }
});

test("remote metadata catches swapped IDs or an unexpected account/database mapping", async () => {
  await verifyRemoteDatabases(values, async url => {
    const staging = url.endsWith(values.STAGING_DATABASE_ID);
    return Response.json({ success: true, result: {
      uuid: staging ? values.STAGING_DATABASE_ID : values.PRODUCTION_DATABASE_ID,
      name: staging ? "event-hub-staging" : "event-hub-production",
    } });
  });
  for (const invalid of [
    { success: true, result: { uuid: values.STAGING_DATABASE_ID, name: "event-hub-production" } },
    { success: true, result: { uuid: values.PRODUCTION_DATABASE_ID, name: "event-hub-staging" } },
    { success: false },
  ]) {
    await assert.rejects(verifyRemoteDatabases(values, async () => Response.json(invalid)));
  }
  await assert.rejects(verifyRemoteDatabases(values, async () => new Response(null, { status: 403 })));
});

test("smoke target cannot accidentally select production while staging is selected", () => {
  assert.equal(deploymentUrl("staging", "https://event-hub-staging.example.workers.dev"), "https://event-hub-staging.example.workers.dev");
  for (const url of ["http://event-hub-staging.example.workers.dev", "https://event-hub-production.example.workers.dev", "https://event-hub-staging.example.workers.dev/other", "https://other.example"]) {
    assert.throws(() => deploymentUrl("staging", url));
  }
});

function responses({ sha = revision, environment = "staging", login = false, html = true } = {}) {
  return async input => {
    const path = new URL(input).pathname;
    if (path === "/api/health") return Response.json({ status: "ok" }, { headers: { "X-EventHub-Revision": sha, "X-EventHub-Environment": environment } });
    if (path === "/api/me") return Response.json({ user: null, localLoginEnabled: login });
    return new Response(html ? '<div id="root"></div>' : "wrong assets", { headers: { "Content-Type": "text/html" } });
  };
}

test("smoke checks detect stale revisions, wrong environments, test login and broken assets", async () => {
  const url = "https://event-hub-staging.example.workers.dev";
  await smoke(url, "staging", revision, responses());
  for (const change of [{ sha: "b".repeat(40) }, { environment: "production" }, { login: true }, { html: false }]) {
    await assert.rejects(smoke(url, "staging", revision, responses(change)));
  }
});

test("missing recovery evidence or a failed migration prevents Worker deployment", async () => {
  for (const failure of ["bookmark", "backup", "migration"]) {
    let deployed = false;
    await assert.rejects(executeRelease({ wrangler: "wrangler", configArgs: ["--config", "staging.json"], database: "staging" }, {
      run(_binary, args) {
        if (args.includes("time-travel")) return JSON.stringify(failure === "bookmark" ? {} : { bookmark: "recovery-point" });
        if (args.includes("apply") && failure === "migration") throw new Error("migration failed");
        if (args[0] === "deploy" && !args.includes("--dry-run")) deployed = true;
      },
      saveRecovery() { if (failure === "backup") throw new Error("cannot save recovery evidence"); },
      async verify() {},
    }));
    assert.equal(deployed, false);
  }
});

test("a failed smoke check fails the release instead of reporting success", async () => {
  await assert.rejects(executeRelease({ wrangler: "wrangler", configArgs: [], database: "staging" }, {
    run(_binary, args) { if (args.includes("time-travel")) return '{"bookmark":"point"}'; },
    saveRecovery() {},
    async verify() { throw new Error("unhealthy service"); },
  }), /unhealthy service/);
});
