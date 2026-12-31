// A failed preflight, missing recovery point, migration or smoke check stops the chain.
export async function executeRelease({ wrangler, configArgs, database }, { run, saveRecovery, verify }) {
  run(wrangler, ["deploy", "--dry-run", ...configArgs]);
  const point = JSON.parse(run(wrangler,
    ["d1", "time-travel", "info", database, "--json", ...configArgs], { capture: true }));
  if (!point.bookmark) throw new Error("No recovery bookmark returned; refusing to migrate.");
  saveRecovery(point);
  run(wrangler, ["d1", "migrations", "list", database, "--remote", ...configArgs]);
  run(wrangler, ["d1", "migrations", "apply", database, "--remote", ...configArgs]);
  run(wrangler, ["deploy", ...configArgs]);
  await verify();
}
