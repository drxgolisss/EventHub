# EventHub infrastructure and release roadmap

Prepared 28 December 2026. Starting point: Piotr's `piotr/app-foundation`, commit
`ebc56ef0936a5b80809df050a8940c77afb38dba`. Planning branch:
`codex/infrastructure-roadmap`. This document proposes work; it does not deploy
resources or imply that the proposed modules already exist.

Phase 1 implementation has started on this branch. Automated checks, explicit
remote configuration generation, guarded release workflows and recovery/smoke
checks are described in [the deployment guide](deployment.md). Remote provisioning,
repository protection and a verified live staging deployment still require setup.

## Goal and scope

Build a dependable, affordable tournament platform that can serve a web client
and an App Store client from the same backend. Start with a free pilot of up to
10 clubs and roughly 1,000 monthly active users. Club-owner subscriptions are
the likely later business model; the exact paid features and prices are undecided.

The system must support clubs, memberships, organizer permissions, recurring event
templates, registration, capacity, waitlists, expiring offers, attendance, play,
results and notifications. Formats and future features will evolve. Implement
one complete tournament format before generalizing to more formats. Universities
and billiards are possible audiences, not constraints to bake into infrastructure.

The first business milestone is a club running a real event without database
repairs or developer intervention. The commercial milestone is a club purchasing,
restoring and cancelling a subscription with correct access on every device.

## Current position: useful local core, not a production service

| Capability | Evidence in Piotr's branch | Work still needed |
| --- | --- | --- |
| Runtime and persistence | Worker HTTP API, D1 migrations, React client, shared TypeScript contracts | Separate deployed staging/production resources, release workflow, recovery |
| Identity | Explicitly enabled local test login, sessions and logout | Returning-user identity, recovery, account linking/deletion and mobile login |
| Clubs and roles | Club creation, owner/organizer/member roles, membership assignment | Invitations, membership removal, ownership transfer, consistent cross-club access tests |
| Events and templates | Template creation, event-owned settings snapshots, draft/publish and deadlines | Explicit cancellation, edits/concurrency, archive and remaining lifecycle |
| Registration and offers | Atomic batches, database capacity guards, FIFO queue, reserved offers, expiry | Broader replay protection, bounded processing and realistic burst measurements |
| Notifications | Durable in-app inbox, transactional offer notification, claims/leases/retries | Real delivery adapter, preferences, device mapping, operational failure handling |
| Attendance, tournament play and standings | Described in README; legacy contains possible reusable pieces | Implement and verify the chosen format in the new application |
| Commercial features | None | Club entitlements, store purchase integration and reconciliation later |
| Operations | Health endpoint and integration tests | CI, monitoring, alerts, audit trail, restore drills, release/runbook ownership |

Relevant code: `backend/src/modules/application.ts`, `modules/entries.ts`,
`modules/delivery/`, `jobs/scheduled.ts`, `backend/migrations/`, `backend/test/`,
`shared/api.ts`, and `frontend/src/main.tsx`. Keep `old_infra/` isolated; legacy
features are not automatically implemented or verified in EventHub.

Baseline checked while preparing this plan: all 29 backend integration tests
passed, and `npm run build` passed both TypeScript checks and the frontend build.
The tests required localhost networking for Miniflare. This is local verification,
not evidence of a deployed production service or a completed mobile workflow.

## Architecture decision: one modular backend, one database per environment

Retain TypeScript, Cloudflare Workers and D1 for the pilot. Use one backend
deployment containing modules with clear ownership. Module boundaries let the
product change without requiring network calls between every feature.

```mermaid
flowchart TD
  Web[Web client] --> API[Versioned HTTP API]
  Mobile[iOS / future Android client] --> API
  Identity[Managed identity provider] --> Auth[Identity adapter]
  Auth --> API
  API --> Core[Club / event / registration / play modules]
  API --> Access[Roles and club entitlements]
  Core --> DB[(D1: source of truth)]
  Access --> DB
  Core --> Outbox[Transactional notification intent]
  Outbox --> DB
  Cron[Scheduled handler: bounded work] --> Jobs[Expiry and delivery modules]
  Jobs --> DB
  Jobs --> Providers[Push / email adapters]
  Store[Store purchase updates: later] --> Billing[Billing adapter and reconciliation]
  Billing --> Access
```

Both clients use the same domain rules and database. Neither client connects
directly to D1. Cron and delivery initially run inside the same Worker. External
identity, push and store providers are replaceable adapters, not business logic.

D1 is a deliberate pilot choice, not a promise of unlimited scale. A paid database
has a 10 GB maximum and executes queries serially; expensive queries and bursts
matter more than monthly user count. Keep SQL behind module-owned persistence
functions and use normal versioned migrations. Revisit managed PostgreSQL if
measured contention, latency, transaction requirements or storage headroom justify
it. Changing database would require migration work, not just changing a URL.
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

Defer Kubernetes, microservices, Redis, an event bus and per-club databases. Add a
queue only if measured delivery backlog or workload duration outgrows bounded
scheduled work. Add object storage when attachments/export retention need it;
keep large files out of D1. Add realtime connections only when polling cannot meet
measured freshness and cost targets.

## System modules and records

These are proposed ownership boundaries, introduced incrementally rather than
created as empty scaffolding in one large refactor.

| Module | Responsibility and principal records |
| --- | --- |
| Identity | Stable `users`, external identities keyed by provider/subject, sessions; returning login, linking, revocation, deletion |
| Clubs | `clubs`, memberships, invitations; scoped roles, ownership transfer and membership lifecycle |
| Events/templates | Published template versions and event snapshots; venue/timezone, capacity and lifecycle transitions |
| Registration | Entries, waitlist position and offers; eligibility, reservations, deadlines, withdrawals and concurrency |
| Attendance/play | Check-ins, immutable entrant snapshot for a draw, tournament plan, matches and result corrections |
| Standings | Complete published revisions, publication actor/time, latest published revision; retain correction history |
| Notifications | Inbox, notification intent, delivery attempts, device registrations, preferences and provider adapters |
| Entitlements | Server-side feature/limit checks for a club; separate from permissions and the payment provider |
| Billing, later | Club billing account, provider subscription/purchase identifiers, verified incoming events and reconciliation history |
| Audit/support | Important actions with club, actor, target, request ID and time; limited, audited support operations |

Proposed layout:

```text
backend/src/
  http/                       # routing, validation, versioning, errors, request IDs
  modules/
    identity/ clubs/ events/ registration/
    attendance/ tournament/ standings/
    notifications/ entitlements/ billing/ audit/
  jobs/                       # bounded expiry, delivery, reconciliation
  infrastructure/             # D1 access and external provider adapters
backend/migrations/
backend/test/
shared/                       # API schemas/contracts and portable pure rules
docs/                         # architecture decisions, release and recovery runbooks
```

Keep database and provider secrets out of shared/client code. Move HTTP handling
and SQL out of the growing `application.ts` in small changes with behavior tests.
Modules expose use cases; unrelated modules do not update each other's tables
ad hoc. Multi-module invariants still use one database transaction where needed.

## Non-negotiable behavior

- Every club-owned operation checks membership and role against that club. Decide
  which published event fields are public; do not make rosters and personal data
  public merely because an event is published.
- A role answers who may act. An entitlement answers which purchased capabilities
  the club has. Owner permissions and subscription status are separate checks.
- Confirmed entries plus reserved offers never exceed capacity. Preserve the
  existing atomic allocation design and its race tests during refactoring.
- Mutations that clients can retry use scoped idempotency keys or demonstrably
  idempotent semantics. Bind stored keys to actor, action and request contents;
  replay returns the prior outcome, conflicting reuse is rejected.
- Accepting an expired offer fails at request time even if cron is delayed.
  User requests should process only relevant state; do not globally scan the
  platform to serve every inbox or event-list request.
- Commit domain changes and notification intent together. Delivery is at least
  once: tolerate duplicate sends, use provider idempotency where supported and
  keep inbox state authoritative. Never promise exactly-once push delivery.
- Define lifecycle transitions and their preconditions explicitly. Registration
  and check-in deadlines are timestamps; avoid states that require cron to run
  at an exact second. Cancellation is a first-class operation with defined
  effects on registrations, offers, play and notifications.
- Concurrent organizer edits use versions/conditional writes. Freeze the entrant
  set for a draw, and preserve result correction and standings publication history.
- Store UTC instants and retain relevant timezones. Test daylight-saving boundaries.
- A plan expiry must not delete club data or interrupt an event already running.
  Gate future premium actions according to a documented downgrade policy.

## Ordered delivery plan

| Phase | Deliverable | Completion evidence |
| --- | --- | --- |
| 1. Repeatable environments | CI runs typecheck/build/integration tests; separate staging and production Worker/D1/secrets; least-privilege deployment credentials; migration/release runbook | A clean checkout is reproducible; staging deploy and migration work; failed checks block release; a production binding cannot be selected accidentally |
| 2. Real identity and club isolation | Managed identity adapter, stable user IDs, web and native-compatible sessions, invitations/role lifecycle, ownership transfer and account deletion design | Same user returns on two devices; revoked access fails; cross-club read/write tests pass; local test login is disabled in deployed environments |
| 3. Reliable API and bounded work | Versioned contracts, validation/errors, request IDs, pagination, retry protection, edit conflicts, rate/size limits; event-scoped deadline work and bounded jobs | Retry/reordering/concurrency tests preserve capacity/FIFO; indexed queries and burst load meet the agreed pilot targets; old client contract still works |
| 4. Complete one event journey | Cancellation/archive semantics, check-in, eligible entrant snapshot, one play format, scores/corrections and standings revisions | Two clubs run draft-to-standings scenarios independently; ineligible entrants cannot enter play; corrections preserve earlier publications |
| 5. Operable pilot | Real notification adapter, logs/metrics/alerts, audit trail, backup/restore runbook, support operations; verify actual devices | Provider outage does not lose reservations; expiry works without timely cron; failures alert; staging restore is demonstrated; one club runs an event without SQL fixes |
| 6. App Store beta | Thin mobile client integration, login callbacks, event/invitation links, device registration, foreground refresh, API compatibility, privacy/account deletion flows, signing/TestFlight | A physical iPhone completes the journey after backgrounding, network loss and reinstall/login; backend changes preserve the prior app version |
| 7. Paid club launch, after free validation | Confirm payer/product/store policy; club entitlements, verified purchases, restore, renewal/refund/revocation handling, reconciliation and downgrade policy | Sandbox purchase/renewal/refund/restore tests change the correct club's access; duplicate/out-of-order updates are safe; no paid access depends on client flags |

Add basic health/error monitoring in phase 1; phase 5 validates operational
readiness rather than postponing all visibility until then. Phase 2 provider
selection and phase 4 format rules are small explicit decisions, not reasons to
block environment work. Rehearse a database restore before any real pilot data.
Billing implementation waits for the free pilot; module contracts and ownership
rules should leave space for it now.

### First three implementation changes

1. Add CI and pinned runtime checks; document/configure isolated staging resources
   and safe migration deployment. Validate without deploying to production.
2. Extract the current HTTP/application code into small modules without changing
   current behavior; introduce an API compatibility policy and contract tests.
3. Implement production identity and club onboarding after choosing the provider;
   retain existing stable club/user IDs, test tenant isolation and two-device login.

Use separate reviewable branches/changes from this planning branch or Piotr's
agreed base. Each change includes a migration strategy if needed and a concrete
demo/test. Do not mix a tournament rewrite, auth replacement and billing launch.

## Mobile-ready backend choices to make now

- Keep authentication behind an adapter. Prefer maintained identity tooling;
  do not build a password/reset system from scratch. Choose the provider using
  iOS callback support, account linking/export, recovery and pricing at pilot scale.
- Specify web cookie/CSRF behavior separately from native token/session behavior.
  The current same-origin check cannot simply be removed to support an app;
  define approved origins, native authentication and provider-webhook handling.
- Introduce `/api/v1` additively, with a compatibility window for old installed
  versions and contract tests. A store release cannot be updated as instantly as
  the backend. Define a supported-client policy before the first beta.
- Keep API transport, base URL and portable validation separate from DOM screens.
  The choice of Capacitor versus React Native can remain open during backend work.
- Model device registrations per user/device, notification preferences and invalid
  token cleanup. Push is a prompt to fetch authoritative server state.
- Support stable event/invitation links and refresh on foreground/reconnect.
  Offline retries must not create duplicate registrations or organizer actions.
- Deliver account deletion, ownership-transfer rules, privacy disclosures and
  appropriate log/data retention before store submission. Test deletion with
  historical results and an owner who still has an active club.

Apple requires in-app account deletion for apps offering account creation. Its
login-service rules affect third-party/social login choices; check the chosen
flow against section 4.8 before implementation. App acceptance is not guaranteed
by having a mobile wrapper. [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/)

## Subscriptions: plan for the club, implement after validation

Use the club as the likely subscription beneficiary, not whichever owner happened
to pay. Keep billing contacts/purchasers separate from ownership permissions.
Ownership transfer must retain club access and have an explicit billing handover.
During the pilot, all pilot capabilities remain free; no checkout is needed.

Later, a server-side entitlement service maps verified subscription state to
club capabilities and limits. Begin with a small fixed plan catalogue only after
actual paid features are selected. Do not implement speculative dynamic pricing.
Track provider event IDs, purchase-to-account association, effective dates and
access decisions. Verify provider messages using supported libraries/services;
deduplicate updates and reconcile state periodically when notifications are missed.
Cover restore on another device, renewal, cancellation-at-period-end, grace,
expiry, refund and revocation. A late older event must not restore revoked access.

Digital subscriptions and payment for an in-person event are different purchase
categories. Default the iOS digital-subscription design to StoreKit/In-App Purchase
unless the exact business model and storefront qualify for an applicable rule.
Selling to club owners alone does not establish an enterprise exception. Recheck
storefront-specific rules before checkout development. Physical event payments
would be a separate later module. [Apple purchase rules](https://developer.apple.com/app-store/review/guidelines/#business)

Choose direct Apple server integration or a subscription management provider when
implementing billing; compare maintained tooling, webhook reliability, revenue
fees, portability and developer effort. Keep entitlements independent of that choice.

## Cost model and controls

Prices checked 28 December 2026, USD before tax. These are service prices and a
planning envelope, not a quote or a guarantee for 1,000 users.

| Item | Pilot approach and budget implication |
| --- | --- |
| Worker compute | Paid account starts at $5/month and includes 10 million requests and 30 million CPU milliseconds/month; overages depend on both metrics |
| D1 | Paid-plan allowances include 25 billion rows read, 50 million rows written and 5 GB storage/month; measure actual scans/writes, not only returned rows |
| Auth, transactional email, monitoring | Prefer limited providers and included tiers; allocate a provisional combined $5–45/month reserve until the provider and traffic are measured |
| Total infrastructure target | Aim for roughly $10–50/month for the small pilot under modest usage; no SMS, video processing or large uploads assumed; not a hard cap |
| Apple distribution | $99 per membership year, separate from hosting; store commission also affects later subscription margins |

[Workers prices](https://developers.cloudflare.com/workers/platform/pricing/),
[D1 prices](https://developers.cloudflare.com/d1/platform/pricing/),
[Apple membership](https://developer.apple.com/programs/whats-included/).
Apple's Small Business Program offers a 15% commission for qualifying, enrolled
developers; do not assume eligibility or bake a universal commission into plans.
[Program details](https://developer.apple.com/app-store/small-business-program/)

Concrete cost work:

- Current workspace polling makes at least four API calls per 15-second cycle.
  Continuous polling at that cadence is 960 requests per foreground user-hour.
  1,000 users at 10 foreground hours/month would generate 9.6 million requests
  before mutations, roster requests, retries and scheduled jobs. This is a traffic
  illustration, not a usage forecast; CPU and D1 costs are additional dimensions.
- Several polling endpoints run database-wide deadline/allocation work today.
  Bound scheduled batches and scope request work to relevant events; preserve
  invariants and test delayed processing rather than merely deleting those calls.
- Add pagination and indexes based on query plans. Measure D1 rows read/written,
  slow queries, API CPU, job backlog and per-club usage.
- Reduce polling when inactive and use deliberate foreground refresh. Avoid
  automatic retries on non-retryable mutations and unbounded provider retries.
- Set early usage alerts (initially $15 and $30/month where tooling permits) and
  review overruns. A spending cutoff can stop service; document the availability
  tradeoff rather than treating it as a harmless budget alert. Workers limits do
  not cap every provider's bill.
- Avoid SMS authentication in the pilot; rate-limit login/email and expensive
  actions. Enforce request/payload/page limits and bounded execution.

## Reliability and release gates

Proposed initial targets, to validate with measurements rather than advertise as
an SLA: 99.5% monthly API availability; p95 ordinary reads below 500 ms and writes
below 1 second from the pilot region under the agreed load. External identity and
store/payment operations have separate timing. Capacity and access correctness
are mandatory even when these latency targets cannot be met.

Use a staging load scenario such as 100 participants racing for the final 10
places across a registration burst. Record latency, errors, database work and
queue fairness. Include multiple clubs, declining/expired offers, cancellation,
lost network responses and repeated jobs. Revise the scenario with actual pilot
attendance; monthly users do not specify simultaneous demand.

Operational gates before external pilot:

- CI catches cross-club access, last-place races, idempotency and expired-offer
  regressions. Use real local D1 integration tests and staging smoke tests.
- Logs have request IDs, action/module and duration, without session tokens or
  unnecessary personal data. Alert on error rates, database failures, failed jobs,
  aged delivery backlog and provider outages; name a person responsible for alerts.
- Use append-only audit entries for role changes, publishing/cancellation, result
  correction and subscription overrides. Support tools enforce limited roles and
  record their actor; support should not rely on routine production SQL editing.
- Use additive schema changes first; rehearse migrations on staging. Roll back
  application code only while compatible with the migrated schema. Destructive
  changes require a separate migration/recovery plan.
- Document and rehearse recovery from a bad migration, deletion and provider outage.
  Paid D1 Time Travel offers up to 30 days of point-in-time recovery. Record recovery
  bookmarks and restore procedure; use exports for independent retained copies.
  A local SQLite copy is not a production recovery strategy.
- Start with a recovery objective of service restored within four hours and
  no more than one hour of lost writes, then prove/adjust it in a drill. Recovery
  must reconcile external purchases/notifications; a database restore cannot undo
  messages or payments already sent. Define backup access and retention.

[D1 Time Travel and export guidance](https://developers.cloudflare.com/d1/reference/time-travel/)

## Decisions that remain deliberately open

The likely payer (club owner) and pilot size are understood. Before the relevant
phase, settle: initial sport/format and correction rules; public versus private
club/event discovery; managed identity provider; real notification channel;
launch countries/audience and data retention; paid capabilities/limits; mobile
packaging; store purchase integration. None requires microservices up front.

Revisit this document after each pilot. Record changed decisions with their reason
and migration impact instead of treating this initial feature list as permanent.
