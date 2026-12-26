# MAX & FITS — Trello worker

Single-owner proxy between the app and Trello. No OAuth, no KV.

## Cloudflare: Worker `max-fits-trello` → Settings → Variables and Secrets
Add three **Secrets** (never commit them, never paste them into chats):

- `TRELLO_KEY` — Trello API key
- `TRELLO_TOKEN` — Trello token for that key
- `APP_PASSWORD` — your own long password, at least 12 characters

Then paste `worker.js` into the editor and deploy. `/health` returns `{"ok":true}`.
Every other route requires `Authorization: Bearer <APP_PASSWORD>`.

## Routes
GET `/api/status`, `/api/boards`, `/api/boards/:id/lists`, `/api/boards/:id/cards`,
POST `/api/cards`, PATCH `/api/cards/:id`. Habits use lists and checklists:
POST `/api/boards/:id/lists`, GET `/api/boards/:id/checklists`, POST `/api/cards/:id/checklists`,
POST `/api/checklists/:id/items`, PATCH `/api/cards/:id/items/:itemId`. There is no delete route.

## Test
`bun test ./trello-worker/worker.test.mjs`
