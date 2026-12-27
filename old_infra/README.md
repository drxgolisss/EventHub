# Legacy Bespin infrastructure

This directory contains the existing Telegram Mini App and Cloudflare deployment.
Run all commands below from `old_infra/`. Dependencies and the lockfile are shared
by the frontend, backend, and domain modules.

## Where to find things

| Folder | Contents |
| --- | --- |
| `frontend/src/` | React screens, components, styles, translations, and image assets |
| `frontend/public/data/imported/` | Imported ranking and tournament data served by Vite |
| `frontend/` | HTML entry point, Vite configuration, and frontend TypeScript configuration |
| `backend/src/` | API routes, Worker entry point, Telegram integration, and Telegram tests |
| `backend/migrations/` | Ordered Cloudflare D1 schema and data migrations |
| `backend/` | Wrangler configuration, environment example, and backend TypeScript configuration |
| `shared/domain/` | Tournament, bracket, scoring, player, and challenge logic with tests |
| `shared/types.ts` | Types used by both frontend and backend |
| `scripts/` | Data import and head-to-head generation tools |
| `docs/product.md` | Product features, ranking rules, and existing deployment reference |

## Development and verification

```sh
npm ci
npm run dev              # Frontend on http://127.0.0.1:5173
npm test                 # Shared domain and backend tests
npm run build            # Check both TypeScript projects and build frontend into dist/
npm run preview          # Preview the frontend production build
```

For local API and Telegram development:

1. Copy `backend/.env.example` to `backend/.dev.vars` and fill in local secrets.
2. Set the D1 database binding in `backend/wrangler.jsonc` for your environment.
3. Apply all migrations locally:
   `npx wrangler d1 migrations apply bespin --local --config backend/wrangler.jsonc`.
4. Run `npm run build`, then `npm run worker:dev` to serve the frontend and API together.

Wrangler serves `dist/` and loads local secrets next to its configuration in
`backend/`. Keep real tokens in local `.dev.vars` files or Wrangler's encrypted
secret store. Local database state, credentials, dependencies, and build outputs
are excluded by the repository's `.gitignore`.

## Historical data tools

The generated historical data is already included, so the original ranking
project is only required when importing again. Supply its location explicitly:

```sh
npm run data:import -- "/absolute/path/to/tournament-ratings copy"
npm run data:head-to-head
```

The import command rebuilds head-to-head data automatically after importing.
The default source path points to the original sibling ranking project in the
local Bespin workspace. Output is written to `frontend/public/data/imported/`.

## Layout changes

The former `src/` is now `frontend/src/`, `worker/` is now `backend/src/`,
and `src/domain/` plus `src/types.ts` are now in `shared/`. SQL migrations and
Wrangler configuration live in `backend/`. Production resource names and runtime
behavior are preserved; moving the files does not deploy anything.
