# Deployment foundations

## Status

Cloudflare Workers hosts the API and built website; D1 stores application data.
The future phone app will call this same API. App Store distribution is a separate
client release process and does not require changing cloud providers.

Phase 1 includes executable CI, isolated remote configuration generation, release
guards, migration recovery evidence and deployment smoke checks. Remote databases,
GitHub environment protection and Cloudflare credentials still require account
setup. No paid plan upgrade or live deployment is performed by installing this code.
Production account authentication remains Phase 2; remote environments deliberately
have development login disabled, so they are not yet a usable public pilot.

## Local checks

Use the Node version pinned in `.nvmrc` (currently 24.10.0). With nvm:

```sh
nvm install
nvm use
npm ci
npm run check
npm run deploy:dry-run -- staging
npm run deploy:dry-run -- production
```

`check` runs both TypeScript projects, the frontend build, backend/D1 integration
tests, and deployment safety tests. Integration tests need localhost networking.
Dry runs bundle only; absent account/database values are replaced with clearly
reserved preview IDs. Those IDs are rejected by the real release command.

Local development stays on `wrangler.jsonc` and its existing local database ID.
Copy `.dev.vars.example` to `.dev.vars` if needed. Local login requires BOTH
`APP_ENV=local` (provided by that config) and `LOCAL_AUTH_ENABLED=true`.
Do not run bare `wrangler deploy` or remote migrations using the local config.

## CI and release flow

`.github/workflows/ci.yml` runs for pushes and pull requests with read-only GitHub
permissions and no Cloudflare secrets. It installs from the lockfile, runs `check`,
applies migrations twice to a fresh temporary local database, and dry-runs both
remote configurations. All third-party actions are pinned to commit SHAs.

`.github/workflows/deploy.yml` is manual. It verifies the selected commit again,
checks fresh migrations, builds, and deploys staging. Selecting production adds a
production job after staging has passed its smoke checks, for the same commit.
Production is limited to `main` and requires entering its full commit SHA.
Releases are serialized; a new release never cancels an active migration.
This serialization covers this workflow, not someone bypassing it with the CLI.

For each environment, the release command:

1. Validates the account ID and BOTH database IDs; rejects duplicates and IDs used
   by local or legacy infrastructure. Verifies both IDs against Cloudflare's remote
   database names to catch swapped variables. Requires a clean checkout and full revision.
2. Writes an explicit configuration under ignored `.wrangler/releases/`; it has
   absolute source/asset/migration paths and no inherited local environment secrets.
3. Checks the Worker bundle with `wrangler deploy --dry-run`.
4. Captures a remote D1 Time Travel bookmark BEFORE migrations and saves it to
   `recovery.json`. Missing/unsaved evidence stops the release.
5. Lists and applies pending migrations against the named remote database.
6. Deploys the Worker, with the environment and commit included in health headers.
7. Checks database readiness, matching environment/revision, disabled local login,
   and frontend assets. Failure marks the release failed and blocks promotion.

An unhealthy new Worker can remain deployed after a failed smoke check. This
workflow does not automatically undo application code or database changes.
Use the recovery procedure below; code and schema rollback are different actions.

## One-time account setup

These steps require the intended Cloudflare account and the GitHub repository
owner/admin. The connected GitHub account currently has push access, not admin
access. Do not paste API tokens or login credentials into chat or source files.

### Cloudflare resources

Renew the local Cloudflare login, then confirm the account:

```sh
npx wrangler login
npx wrangler whoami
```

Use `CLOUDFLARE_ACCOUNT_ID` for the intended account when provisioning. Create two
NEW D1 databases, never the existing Bespin database:

```sh
npx wrangler d1 create event-hub-staging
npx wrangler d1 create event-hub-production
```

Record their IDs. Ensure the account has a workers.dev subdomain enabled. Worker
names are fixed in `deployment/environments.json`:

- `event-hub-staging` -> `https://event-hub-staging.<subdomain>.workers.dev`
- `event-hub-production` -> `https://event-hub-production.<subdomain>.workers.dev`

Custom domains are optional later. No DNS access is needed for this setup.

Create separate Cloudflare API tokens for the GitHub staging and production
environments. Grant Workers Scripts Edit and D1 Edit for the intended account;
workers.dev administration can require Workers Subdomain Edit. Use a scoped API
token, not the global API key. Verify required permissions against the account's
token UI and current Wrangler requirements. These account-scoped permissions are
not per-database isolation: the scripts and GitHub protections enforce target
selection. Separate Cloudflare accounts can provide stronger isolation later.

### GitHub variables, secrets and protection

In **Settings -> Secrets and variables -> Actions -> Variables**, add:

| Repository variable | Value |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Intended Cloudflare account's 32-character ID |
| `STAGING_DATABASE_ID` | ID returned when creating `event-hub-staging` |
| `PRODUCTION_DATABASE_ID` | Different ID returned for `event-hub-production` |

In **Settings -> Environments**, explicitly create `staging` and `production`.
GitHub can silently create an unprotected environment when a workflow references
a missing name; create and protect them BEFORE supplying deployment credentials.

For each environment:

| Setting | Value |
| --- | --- |
| Environment secret `CLOUDFLARE_API_TOKEN` | That environment's scoped Cloudflare token |
| Environment variable `DEPLOY_BASE_URL` | Its full workers.dev URL from above |

Restrict both environments to `main` initially. Require a production reviewer
where available; choose someone who can actually approve the deployment. Enable
prevention of self-review only if another reviewer is available. Keep tokens out
of repository-wide secrets so a normal CI or feature branch cannot access them.

Add a branch ruleset for `main`: require a pull request and the CI check
**Build, integration tests and deployment checks**. Restrict bypass privileges
according to the team's needs. Workflow files alone cannot enforce branch rules
or environment approval; account administration is a required setup step.

Merge the reviewed foundation changes to `main` before using **Actions -> Deploy
-> Run workflow**. GitHub manual workflow discovery requires the workflow to be
present on the default branch. For the first release choose `staging`; confirm
its database and health response before attempting production.

GitHub environment protection availability depends on repository visibility/plan.
EventHub is currently public. Review protections again if it becomes private.

## Migration and rollback runbook

- Keep committed migration files immutable once applied remotely. Add a new
  migration for later changes and test both fresh installation and populated data
  upgrades when the schema changes.
- Deploy additive, backward-compatible migrations first. Old Worker code remains
  active while migrations run. Destructive changes require a separate reviewed
  migration plan; CI cannot establish semantic backward compatibility by itself.
- Failed D1 migrations may leave earlier migrations applied. The release stops
  without deploying a new Worker; inspect the migration list before retrying.
- The workflow saves the pre-migration bookmark in its job summary and an artifact
  named `<environment>-recovery-<sha>`, retained for seven days. It contains database
  identity, revision and bookmark, never the Cloudflare token.
- Time Travel retention is finite (currently seven days on Free, thirty on Paid).
  An artifact does not extend that retention and is not an independent database
  export. Schedule and rehearse independent exports before a real-data pilot.

For an incident:

1. Stop releases, identify the affected environment/database, and inspect health
   headers, Worker logs, migration output and the recovery artifact.
2. For a code-only regression with compatible schema, use Cloudflare Worker
   rollback to the known good deployment. Re-run readiness and application checks.
3. For data/schema damage, first preserve the current recovery point and assess
   writes after the saved bookmark. A restore discards later database changes.
4. After the incident owner approves the data impact, restore using the target
   database name, exact generated configuration and saved bookmark:

   ```sh
   npx wrangler d1 time-travel restore event-hub-staging \
     --config .wrangler/releases/staging/<sha>/wrangler.json \
     --bookmark <saved-bookmark>
   ```

   On a clean runner, regenerate the explicit config with actual account/database
   variables and `npm run deploy:dry-run -- staging`; retrieve recovery evidence
   from the workflow artifact. Verify every ID before a production restore.
5. Run a schema-compatible Worker, verify migrations and health, and reconcile
   external messages or purchases. Database restore cannot undo an external send.

Rehearse restoration in staging before onboarding real clubs. Provisioning and
having a bookmark alone do not prove the four-hour recovery objective.

## Initial observability and remaining setup

Remote configs enable Worker observability with 10% head sampling and query-string
redaction. Health reports only environment, revision and readiness. Use the
Cloudflare dashboard for request failures, CPU and D1 read/write metrics. Sampled
logs are not an audit history or a complete delivery record. Existing notification
delivery is still the Console adapter; external delivery comes in a later phase.

The account owner should configure usage/error notifications supported by the
selected plan, name the incident recipient and review costs after staging traffic.
There is no continuous external uptime monitor or guaranteed alert delivery yet.
Protect credentials, set appropriate provider limits, and avoid treating a spending
cutoff as harmless: it can stop service.

## References

- [Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/)
- [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)
- [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [GitHub environments and protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
