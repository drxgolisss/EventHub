import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { deploymentConfig, deploymentUrl, releaseAuthorization, verifyRemoteDatabases, root } from "./deployment-config.mjs";
import { smoke } from "./smoke.mjs";
import { executeRelease } from "./release-steps.mjs";

function run(binary, args, { capture = false } = {}) {
  const env = { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" };
  // Generated configurations have no named environments or local dev secrets.
  delete env.CLOUDFLARE_ENV;
  delete env.WRANGLER_ENV;
  const result = spawnSync(binary, args, {
    cwd: root, env, encoding: "utf8", stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    timeout: 300_000,
  });
  if (result.error || result.status !== 0) throw new Error(`${binary} ${args[0]} failed; release stopped.`);
  return result.stdout?.trim();
}

try {
  const [operation, target, ...extra] = process.argv.slice(2);
  if (!["dry-run", "release"].includes(operation) || extra.length) {
    throw new Error("Usage: node scripts/deploy.mjs <dry-run|release> <staging|production>");
  }
  const revision = run("git", ["rev-parse", "HEAD"], { capture: true });
  const dryRun = operation === "dry-run";
  const config = deploymentConfig(target, process.env, revision, { dryRun });
  let baseUrl;
  if (!dryRun) {
    releaseAuthorization(target, revision, process.env);
    baseUrl = deploymentUrl(target, process.env.DEPLOY_BASE_URL);
    if (run("git", ["status", "--porcelain"], { capture: true })) {
      throw new Error("Commit or stash working-tree changes before a release.");
    }
    await verifyRemoteDatabases(process.env);
  }
  const directory = resolve(root, ".wrangler", "releases", target, revision);
  mkdirSync(directory, { recursive: true });
  const configPath = resolve(directory, "wrangler.json");
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
  const wrangler = resolve(root, "node_modules/.bin/wrangler");
  const configArgs = ["--config", configPath];
  console.log(`${operation}: ${target}, worker ${config.name}, database ${config.d1_databases[0].database_name}, commit ${revision}`);
  if (dryRun) {
    run(wrangler, ["deploy", "--dry-run", ...configArgs]);
  } else {
    const database = config.d1_databases[0].database_name;
    await executeRelease({ wrangler, configArgs, database }, {
      run,
      saveRecovery(point) {
        writeFileSync(resolve(directory, "recovery.json"), JSON.stringify({
          environment: target, revision, database, databaseId: config.d1_databases[0].database_id,
          capturedAt: new Date().toISOString(), ...point,
        }, null, 2) + "\n");
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
          `\n${target} pre-migration D1 bookmark: \`${point.bookmark}\` (commit \`${revision}\`).\n`);
      },
      async verify() {
        for (let attempt = 1; ; attempt++) {
          try { await smoke(baseUrl, target, revision); break; }
          catch (error) {
            if (attempt === 5) throw error;
            await new Promise(done => setTimeout(done, 3000));
          }
        }
      },
    });
    console.log(`Smoke checks passed: ${baseUrl} (${revision})`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
