# Bespin

Bespin is an independent Telegram Mini App for billiards tournaments, brackets,
ratings, player histories, and call-to-table notifications. The first pilot venue
is Złota Biła in Warsaw, but clubs are first-class data rather than product
branding, so the platform can expand later.

## Current milestone

- English-first mobile interface with optional Ukrainian
- Black/graphite visual system with orange accents
- Tournament, bracket, rating, player, and organizer screens
- Configurable double-elimination qualification into a top-8 or top-16 playoff
- Cloudflare D1 schema for clubs, users, tournaments, matches, ratings, and admins
- Telegram Mini App authentication validation
- `/start` bot response and organizer-triggered call-to-table notifications
- Organizer-only score entry with winner/loser advancement
- Pan-and-zoom bracket canvas with connected winner and loser routes
- Imported 2026 history: 13 tournaments, 116 ranked players, and 627 matches
- Reconstructed walkover nodes so historical brackets retain continuous numbering
- Working tournament Bracket, Entrants, and Details tabs
- One searchable Rating screen instead of separate rating/player menus
- Organizer Scores queue limited to matches whose results are still missing
- Organizer tournament publishing with description, discipline, and date
- Upcoming tournament registration with an immediately updated player list
- Player self-service registration cancellation and organizer-controlled entrant removal
- Role-aware navigation: the verified organizer sees Organizer, while players see Profile
- Telegram-authenticated tournament display names, editable independently from Telegram account names
- Registration closes automatically at the tournament's exact start timestamp
- Organizer-triggered randomized bracket generation after registration closes, with automatic 16/24/32/48/64 sizing
- Organizer tournament switcher for registration-open, registration-closed, and in-progress events
- Shared D1 tournament reads so organizer changes, registrations, draws, and scores are visible across Telegram users
- Overall and discipline-specific rankings for combined, continuation, and dynamic pyramid
- Automatic final standings, tournament point awards, and live overall/discipline rating updates

The ranking and historical tournament views use the imported source records. No
bot token is stored in the repository.

## Rating points

The imported tournaments follow `points = entrants / 2 + placement bonus`, with
a minimum award of 0.5 points. The placement bonuses are: 1st `+20`, 2nd `+8`,
3–4 `+2`, 5–8 `−2`, 9–12/16 `−4`, 13–16 `−6`, 17–24 `−8`, 25–32 `−12`,
33–48 `−16`, and 49–64 `−20`. Shared places are derived from the actual terminal
match in the playoff or lower bracket. Awards are stored once per tournament and
player, then added to both the annual and discipline-specific rating.

## Development and maintenance

See [the legacy infrastructure guide](../README.md) for the current folder map,
installation, frontend and Worker development, migrations, tests, builds, and
historical data import commands. Run commands from `old_infra/`.

## Current deployment

- Application: `https://bespin.bespin-tournaments.workers.dev`
- Cloudflare Worker: `bespin`
- D1 database: `bespin` in the EEUR region
- D1 schema migration: applied
- Worker secrets: configured as encrypted bindings
- Telegram bot: `@BespinBot`
- Telegram webhook: connected to the production Worker
- Telegram menu button: “Open Bespin” opens the production Mini App

## Product boundaries

- Product name and identity: Bespin
- Initial club: Złota Biła, Warsaw
- Default language: English
- Optional language: Ukrainian
- Default timezone: Europe/Warsaw
- Initial organizer: `@Alex_Mienko` (validated from signed Telegram init data)
- No bracket size is chosen during event creation; a 64-player safety cap applies and the draw automatically selects 16, 24, 32, 48, or 64 from the final entrant count
- Qualification: double elimination
- Playoff: selected automatically from the final bracket size (16-player bracket → top 8; larger brackets → top 16), then single elimination
