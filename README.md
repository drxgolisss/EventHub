# EventHub

The existing Bespin implementation is preserved in [`old_infra/`](old_infra/README.md).
Future infrastructure can live alongside it without mixing the two implementations.

```text
old_infra/
├── frontend/   # React interface, static data, and Vite configuration
├── backend/    # Cloudflare Worker, Telegram integration, SQL migrations, and Wrangler configuration
├── shared/     # Domain logic, shared types, and domain tests
├── scripts/    # Historical ranking and head-to-head data import tools
├── docs/       # Product details and existing deployment reference
└── README.md   # Development and maintenance instructions
```

To work on the legacy application:

```sh
cd old_infra
npm ci
npm test
npm run build
npm run dev
```
