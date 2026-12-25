# MAX & FITS — Trello backend setup

This Worker is the server-side OAuth 2.0 callback/API for the static GitHub Pages app.
It keeps Trello access and refresh tokens in Cloudflare KV; secrets never go into browser code.

## Cloudflare resources
1. Create a Cloudflare account and a Worker named `max-fits-trello`.
2. Create a KV namespace named `MAX_FITS_TRELLO` and bind it to the Worker as `TRELLO_KV`.
3. Deploy `worker.js` as the Worker entry point.
4. Add Worker variables/secrets:
   - `TRELLO_CLIENT_ID` (the OAuth 2.0 client ID)
   - `TRELLO_CLIENT_SECRET` (secret; set as encrypted secret)
   - `REDIRECT_URI` = `https://YOUR-WORKER-SUBDOMAIN.workers.dev/oauth/callback`
   - `FRONTEND_ORIGIN` = `https://maxim771177.github.io`
5. In Trello OAuth 2.0 settings add exactly the same `REDIRECT_URI`, then save.
6. The frontend should send the user to `/auth/start`; API routes are documented below.

## Routes
- `GET /health`
- `GET /auth/start` — starts OAuth 2.0 + PKCE
- `GET /oauth/callback` — exchanges code and stores tokens in KV
- `GET /api/status`
- `GET /api/me`
- `GET /api/boards`
- `GET /api/boards/:boardId/lists`
- `GET /api/lists/:listId/cards`
- `POST /api/cards` — create card; JSON: `{ "idList": "...", "name": "...", "desc": "..." }`
- `PATCH /api/cards` — update card; JSON: `{ "id": "...", "name": "...", "desc": "...", "due": "...", "closed": false }`

## Important
The Worker URL is account-specific. It cannot be truthfully supplied until the Worker is deployed in the user's Cloudflare account. GitHub Pages cannot run this backend or securely hold the OAuth client secret.
