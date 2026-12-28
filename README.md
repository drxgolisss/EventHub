# Event Hub

For the production infrastructure, mobile release and future club subscriptions
plan, see [the infrastructure roadmap](docs/infrastructure-roadmap.md).
For CI, staging/production configuration, account setup and release/recovery
instructions, see [the deployment guide](docs/deployment.md).

Event Hub helps university sports clubs run recurring tournaments from registration
to published standings. Its first proposed pilot is a singles tournament: a player
can register, join a waitlist when the event is full, accept a temporary offer for
a freed place, attend organizer check-in, and view the final standings.

## Current status

The Event Hub foundation runs locally with a React entry point, a Worker API
and a separate D1 database. The product workflows below are planned.

The repository also contains the **legacy Bespin application** in
[`old_infra/`](old_infra/README.md). It is a Telegram Mini App for billiards,
built with React, TypeScript, Cloudflare Workers and D1. It already includes
registration, organizer actions, tournament brackets, scoring, rankings and
Telegram notifications.

**The Event Hub features and architecture below are a development plan.** They
are not all implemented. In particular, the legacy application does not implement
the complete waitlist/offer flow, attendance check-in, event template snapshots
or versioned publication of standings. A `WAITLISTED` value in the database schema
does not constitute a working waitlist.

The plan follows the participant journey and team pitch. Those materials reference
Checkpoint 2/3 specifications that have not yet been reviewed here. Reconcile this
plan with the full specifications before treating it as their complete replacement.

## First release

Build one complete workflow for one club and one singles tournament format:

1. An organizer creates a draft from a published template, sets venue, capacity
   and deadlines, then publishes it.
2. An eligible club member registers. A free place is confirmed; otherwise the
   member can explicitly join the waitlist.
3. A cancellation reserves the freed place for the first eligible waiting entry.
   The offer has an acceptance deadline and counts against capacity.
4. Acceptance confirms the reservation. Decline or expiry makes the place
   available to the next eligible entry while registration remains open.
5. The organizer records arrivals before the check-in deadline. Only checked-in,
   confirmed entrants enter the tournament plan.
6. After outcomes are resolved, the organizer publishes a complete standings
   revision. Corrections produce another complete revision and retain the history.

Team entries, payments, season reporting, Elo, historical imports and player
challenges are outside the first pilot. Existing Bespin features remain available
in the legacy application but do not automatically become Event Hub requirements.

## Architecture

Keep the existing stack and implement a **modular monolith**: one React web app,
one REST backend and one D1 database. Participant and organizer areas can share
the same frontend deployment. Backend authorization controls every action.

```mermaid
flowchart LR
    Participant[Participant area] --> API[REST API / Cloudflare Worker]
    Organizer[Organizer area] --> API
    API --> Domain[Application services and domain rules]
    Domain --> DB[(Cloudflare D1)]
    Scheduler[Scheduled Worker handler] --> Domain
    Delivery[Notification delivery] --> DB
    Delivery --> Provider[Notification provider]
```

The scheduled handler and notification delivery are modules of the same Worker,
not separate services. Both HTTP requests and scheduled work use the same domain
rules. Deadline checks must happen on requests as well as scheduled runs; a delayed
cron must never make an expired offer acceptable.

Proposed layout, to be created incrementally:

```text
frontend/src/
  features/                 # events, my-entries, organizer, standings
  api/                      # shared HTTP client and response handling
  components/               # reusable presentation components
backend/src/
  http/                     # routes, input validation, error responses
  modules/                  # clubs, events, entries, offers, attendance, standings
  db/                       # D1 queries and atomic persistence operations
  jobs/                     # deadlines and notification delivery
backend/migrations/         # Event Hub schema migrations
shared/                     # domain types, pure rules and API contracts
old_infra/                  # existing Bespin application
```

Do not copy the large legacy `App.tsx` and backend `index.ts` into the new app.
Port bounded pieces with their tests. Bracket logic and UI components are useful
candidates; billiards scoring and elimination rules need validation for the chosen
pilot sport. Keep demo fixtures separate from real API persistence.

Use a separate local database and a separate deployment configuration for Event Hub.
Apply Event Hub migrations only to the separate Event Hub database.

## Data and rules

| Area | Planned records and responsibilities |
| --- | --- |
| Identity and clubs | Users, external identities, club memberships and club-scoped roles |
| Templates | Published template versions and an event-owned settings snapshot |
| Events | Club, venue, timezone, sport/format, capacity, deadlines and lifecycle |
| Entries | One entry per event/member, eligibility and explicit entry status |
| Offers | Entry, reservation, deadline and accepted/declined/expired/cancelled outcome |
| Attendance | Organizer-recorded check-in, actor and timestamp |
| Tournament play | Plan, matches and outcomes for the selected format |
| Standings | Immutable complete revisions, publication metadata and latest published revision |
| Delivery and audit | Pending notifications, retry state and important action history |

Critical invariants:

- Confirmed entries plus active offer reservations never exceed event capacity.
  Accepting an offer converts a reservation; it does not allocate another place.
- Eligibility, duplication checks and allocation must be enforced together at the
  database boundary. Separate `COUNT` and `INSERT` requests are insufficient.
  Use D1-supported transactional batches, conditional writes and constraints;
  validate the exact design with concurrent integration tests.
- Waitlist order must be deterministic, with a stable tie-breaker. New registrations
  must not bypass a place already reserved for a waiting member.
- Registration closure invalidates outstanding waitlist entries and offers.
  Acceptance requires both an active offer and open registration at request time.
- Scheduled processing must be safe to repeat and safe alongside user requests.
  Persist notification intent with the state change, then retry delivery separately;
  provider failures must not undo or duplicate place allocation.
- Roles are scoped to a club and associated with stable user IDs. Mutable Telegram
  usernames must not be the authority for organizer access.
- Proposed event main path: `DRAFT → PUBLISHED → REGISTRATION_CLOSED → IN_PROGRESS
  → COMPLETED`. Define cancellation and archive transitions before implementing them.
  Publication, starting play and standings publication each validate preconditions.
- Store instants in UTC and retain the event timezone for display and local input.
  Validate registration, check-in, offer and start deadlines consistently.
- Published standings are complete, immutable revisions. Participants see the
  latest published revision; unpublished corrections must not leak into that view.

## Implementation sequence

Each step should include the relevant frontend behavior and tests, so progress
remains demonstrable rather than accumulating disconnected backend modules.

| Step | Work | Completion criterion |
| --- | --- | --- |
| 1. Foundation | Create the new app structure, local D1 configuration, API contracts, migrations and test setup | New app runs locally alongside legacy; production resources are untouched |
| 2. Identity, clubs and events | Authentication adapter, memberships, stable role assignments, template snapshot, draft/publish and deadline validation | A club organizer publishes an event; unauthorized users cannot change it |
| 3. Entries and offers | Register/cancel, opt-in waitlist, atomic capacity, offers, deadlines and notification outbox | A cancellation leads to an accepted offer without overbooking or queue bypass |
| 4. Attendance and play | Organizer check-in, registration closure and eligible entrant plan; adapt bracket/scoring modules | Only eligible checked-in entrants can start play; results can be recorded |
| 5. Standings | Completion checks, publication and revision history | Participants see one complete published revision; corrections preserve earlier versions |
| 6. Pilot readiness | End-to-end flow, operational logs, notification retries and pilot measurements | The same event can be followed across both roles from publication to standings |

Before step 2, select the browser login method and membership onboarding policy.
Keep Telegram behind an identity/notification adapter rather than requiring it
throughout the domain. Before step 3, settle offer duration and what happens to an
entry after decline or expiry, including whether rejoining the queue is allowed.
Before step 4, confirm the pilot tournament format and tie/placement rules.

## Verification

Retain useful legacy unit tests and add integration tests around real database
operations for the new workflow. Priority cases:

- Two users competing for the last available place.
- Offer acceptance racing with expiry or registration closure.
- Cancellation while a new member registers, including fair queue allocation.
- Duplicate requests and repeated scheduled processing.
- Cross-club access and changes to someone else's entry.
- Check-in deadlines and refusal to start with ineligible entrants.
- Complete standings publication and preservation of previous revisions.

Pilot measurements: vacancies refilled before registration closes, manual
organizer follow-ups, and the proportion of confirmed entrants who check in.
These are proposed measurements, not validated product results.

## Run Event Hub locally

From the repository root with Node.js 22.12 or newer:

```sh
npm ci
npm run db:migrate
npm run dev
```

Open `http://127.0.0.1:8787`. The dev command builds the frontend and serves it
with the Worker on the same origin. Restart it after editing frontend code
to rebuild the static assets. Wrangler stores the local Event Hub database
under the root `.wrangler/` directory.

`npm test` exercises the HTTP handler using an isolated Miniflare D1 database.
`npm run build` checks the frontend and backend types and builds the frontend.

The initial contract lives in [shared/api.ts](shared/api.ts).
The frontend calls `GET /api/health` to check whether the API can query the
migrated database. An empty clubs table is sufficient.

| HTTP result | JSON response |
| --- | --- |
| `200 OK` | `{"status":"ok"}` |
| `503 Service Unavailable` | Error with code `DATABASE_UNAVAILABLE` |
| `405 Method Not Allowed` | Error with code `METHOD_NOT_ALLOWED` and `Allow: GET` header |
| `404 Not Found` | Error with code `NOT_FOUND` for unknown API paths |

Errors use the envelope `{"error":{"code":"…","message":"…"}}`.

## Run legacy Bespin

```sh
cd old_infra
npm ci
npm test
npm run build
npm run dev
```

Frontend development runs at `http://127.0.0.1:5173`. Full local API development
also requires Worker bindings, local secrets and D1 migrations; follow the
[legacy development guide](old_infra/README.md). Keep real credentials out of Git.

Baseline verification for legacy commit `192b98f`: 8 test files / 56 tests passed,
and the TypeScript checks and production frontend build passed. This does not
verify the production deployment or a full Telegram/D1 user journey.

## Stage 2 local workflow

Apply migrations with `npm run db:migrate`, copy `.dev.vars.example` to
`.dev.vars`, then run `npm run dev`. Local login creates a new development
identity with a one-day HttpOnly session. Keep the browser session to retain access
to its clubs. The displayed user ID lets a club owner add another existing local
user as a member or organizer.

A club creator becomes its owner. Owners and organizers can create immutable
published template versions, create event drafts and publish future events.
Participants see published events. Organizers also see drafts for their clubs.
Draft settings retain the template snapshot and explicit capacity override.
The local login endpoint is disabled unless `LOCAL_AUTH_ENABLED=true`.
A public deployment needs an external identity provider and account recovery.

| Endpoint | Action |
| --- | --- |
| `GET /api/me` | Current session, memberships and local login availability |
| `POST /api/auth/local` | Create local identity and session with a display name |
| `POST /api/auth/logout` | Invalidate the current session |
| `POST /api/clubs` | Create a club and owner membership |
| `POST /api/clubs/:id/members` | Owner assigns MEMBER or ORGANIZER by user ID |
| `GET /api/clubs/:id/templates` | Organizer lists club templates |
| `POST /api/clubs/:id/templates` | Organizer publishes a template with capacity |
| `GET /api/events` | Published events plus authorized club drafts |
| `POST /api/events` | Organizer creates a validated draft from a club template |
| `POST /api/events/:id/publish` | Organizer publishes a draft while registration is open |

Mutations require a matching Origin header. Deadlines are ISO timestamps with
explicit timezone, normalized to UTC. The database enforces deadline ordering,
capacity bounds and club membership uniqueness.

## Entries, waitlist and offers

A signed-in club member can register for a published event while registration is
open. When the event is full, joining the waitlist is an explicit action.
Confirmed entries and active offers both consume capacity. Waiting entries are
ordered by their creation sequence, including a new position when rejoining.

A freed place is offered to the first eligible waiting entry. An offer lasts up
through 60 minutes and always expires by registration closure. Acceptance converts
its reservation to a confirmed place. Decline or expiry cancels that entry and
allows the next eligible person to receive an offer. The participant can rejoin
the queue later while registration remains open.

The participant area shows current entries, offer deadlines and an in-app inbox.
Organizers can inspect the event roster and distinguish confirmed, waiting and
offered entries. Registration closure cancels outstanding waiting entries and
offers. Confirmed registrations remain on record.

| Endpoint | Action |
| --- | --- |
| `POST /api/events/:id/entries` | Register for an available place |
| `POST /api/events/:id/waitlist` | Explicitly join the queue |
| `DELETE /api/events/:id/entries/me` | Withdraw the current entry |
| `GET /api/me/entries` | Read current participant entry statuses and offers |
| `POST /api/offers/:id/accept` | Accept an owned, valid offer |
| `POST /api/offers/:id/decline` | Decline an owned offer |
| `GET /api/me/notifications` | Read durable in-app offer notifications |
| `GET /api/organizer/events/:id/entries` | Read the roster with club organizer permissions |

Deadline processing runs on API access and from the scheduled Worker handler.
The request handlers enforce deadlines even when the scheduled job runs late.
Local scheduled-handler testing uses Wrangler's `--test-scheduled` option.
The frontend refreshes entry and offer information every 15 seconds.

Stage 3 verification covers 16 tests across 3 files, including real D1
transactions, concurrent last-place requests, FIFO promotion, reservation limits,
offer ownership and expiry, membership loss, repeated processing, closure and the
Worker scheduled handler. Migration tests use the pinned Wrangler SQL parser.
The local HTTP workflow and browser registration/cancellation flow were also
checked on temporary database copies.

## Notification delivery

The scheduled job processes entry deadlines and then dispatches up to 20 due
notifications through `NotificationProvider`. The current provider is Console.
`SENT` means that the configured provider completed successfully. With Console,
this records a mock delivery in Worker logs. Real Telegram and webhook adapters
can implement the same interface when recipient mapping and credentials are ready.

The existing offer trigger writes notification intent in its original transaction.
Migration `0004_notification_delivery.sql` adds external-delivery metadata to the
same rows, including existing notifications. The in-app API continues returning
all of a user's notifications regardless of delivery status.

Delivery atomically claims rows with a token and a two-minute lease, then sends
outside the database transaction. Concurrent jobs cannot claim the same unexpired
lease. Started attempts count toward a maximum of five, including interrupted
attempts. Provider calls time out after ten seconds. A failed send schedules retries
in 1, 5, 15 and 60 minutes. The fifth failure is terminal `FAILED`.
Expired leases are reclaimable. An expired fifth attempt is also finalized as
`FAILED`, allowing recovery from a crash without leaving a row stuck indefinitely.
Completion updates are fenced by claim token and lease expiry.

The delivery guarantee is at least once. If a provider accepts a message and the
Worker stops before persisting `SENT`, a later run may send it again. Payloads
include a stable `notification:<id>` idempotency key. A future webhook receiver
should deduplicate this key. Each adapter must honor the supplied AbortSignal.
Provider failures are isolated per message. Database failures propagate after the
other claimed messages finish, leaving failed acknowledgements recoverable by lease.

Delivery verification includes 13 D1 integration tests. The full suite passes
29 tests across 4 files. Coverage includes legacy row defaults, offer-trigger
creation, parallel claims, retry delays, attempt exhaustion, stale-owner fencing,
lease recovery, provider timeout, in-app visibility and scheduled job ordering.
An acknowledgement-write failure is tested separately from provider failures.
