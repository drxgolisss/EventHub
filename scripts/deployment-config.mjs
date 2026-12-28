import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const root = fileURLToPath(new URL("../", import.meta.url));
const environments = JSON.parse(readFileSync(new URL("../deployment/environments.json", import.meta.url)));
const local = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url)));
const legacy = JSON.parse(readFileSync(new URL("../old_infra/backend/wrangler.jsonc", import.meta.url)));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const previewIds = {
  staging: "00000000-0000-4000-8000-000000000001",
  production: "00000000-0000-4000-8000-000000000002",
};

export function deploymentConfig(target, values, revision, { dryRun = false } = {}) {
  if (!Object.hasOwn(environments, target)) throw new Error("Choose staging or production explicitly.");
  if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error("A full Git commit SHA is required.");
  const account = values.CLOUDFLARE_ACCOUNT_ID || (dryRun ? "0".repeat(32) : "");
  if (!/^[0-9a-f]{32}$/i.test(account) || (!dryRun && /^0+$/.test(account))) {
    throw new Error("Set CLOUDFLARE_ACCOUNT_ID to the intended Cloudflare account ID.");
  }
  const ids = {
    staging: values.STAGING_DATABASE_ID || (dryRun ? previewIds.staging : ""),
    production: values.PRODUCTION_DATABASE_ID || (dryRun ? previewIds.production : ""),
  };
  const forbidden = [...local.d1_databases, ...legacy.d1_databases].map(db => db.database_id.toLowerCase());
  for (const [environment, id] of Object.entries(ids)) {
    if (!uuid.test(id) || forbidden.includes(id.toLowerCase()) ||
        (!dryRun && id.startsWith("00000000-"))) {
      throw new Error(`Set ${environment.toUpperCase()}_DATABASE_ID to a new, dedicated remote D1 database.`);
    }
  }
  if (ids.staging.toLowerCase() === ids.production.toLowerCase()) {
    throw new Error("Staging and production must use different databases.");
  }
  return {
    name: environments[target].workerName,
    account_id: account,
    main: resolve(root, "backend/src/index.ts"),
    compatibility_date: local.compatibility_date,
    workers_dev: true,
    preview_urls: false,
    vars: { APP_ENV: target, LOCAL_AUTH_ENABLED: "false", RELEASE_SHA: revision },
    triggers: { crons: ["* * * * *"] },
    observability: { enabled: true, head_sampling_rate: 0.1, redact_query_string: true },
    assets: { directory: resolve(root, "dist"), run_worker_first: ["/api", "/api/*"] },
    d1_databases: [{
      binding: "DB",
      database_name: environments[target].databaseName,
      database_id: ids[target],
      migrations_dir: resolve(root, "backend/migrations"),
    }],
  };
}

export function releaseAuthorization(target, revision, values) {
  if (!values.CLOUDFLARE_API_TOKEN) throw new Error("CLOUDFLARE_API_TOKEN is required for a release.");
  if (values.GITHUB_SHA && values.GITHUB_SHA !== revision) throw new Error("Checked-out revision differs from the workflow revision.");
  if (target === "production") {
    if (values.GITHUB_ACTIONS !== "true" || values.GITHUB_REF !== "refs/heads/main") {
      throw new Error("Production releases must run through the protected GitHub workflow on main.");
    }
    if (values.CONFIRM_PRODUCTION_SHA !== revision) {
      throw new Error("Confirm production by supplying the exact full commit SHA.");
    }
  }
}

export function deploymentUrl(target, value) {
  const expected = environments[target];
  if (!expected) throw new Error("Unknown environment.");
  let url;
  try { url = new URL(value); } catch { throw new Error("Set DEPLOY_BASE_URL to the environment's workers.dev URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.pathname !== "/" || url.port ||
      !new RegExp(`^${expected.workerName}\\.[a-z0-9-]+\\.workers\\.dev$`).test(url.hostname)) {
    throw new Error(`DEPLOY_BASE_URL must be https://${expected.workerName}.<account-subdomain>.workers.dev`);
  }
  return url.origin;
}

export async function verifyRemoteDatabases(values, fetcher = fetch) {
  for (const [target, definition] of Object.entries(environments)) {
    const id = values[`${target.toUpperCase()}_DATABASE_ID`];
    const response = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${values.CLOUDFLARE_ACCOUNT_ID}/d1/database/${id}`, {
      headers: { Authorization: `Bearer ${values.CLOUDFLARE_API_TOKEN}` },
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Could not verify ${target} database metadata (HTTP ${response.status}).`);
    const data = await response.json();
    if (!data.success || data.result?.uuid?.toLowerCase() !== id.toLowerCase() || data.result?.name !== definition.databaseName) {
      throw new Error(`${target} database ID does not match the expected remote database name; release stopped.`);
    }
  }
}
