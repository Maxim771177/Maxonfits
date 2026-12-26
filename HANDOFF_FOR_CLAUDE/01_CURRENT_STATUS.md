# Current status — 26 December 2026

## Website
- Repository: `Maxim771177/Maxonfits`, branch `main`.
- Desktop: https://maxim771177.github.io/Maxonfits/
- Mobile: https://maxim771177.github.io/Maxonfits/mobile/
- Desktop file: `index.html` (latest inspected blob SHA: `a3417d08e22214fc0f7b2f10b8f189d439147495`).
- Mobile file: `mobile/index.html` (latest inspected blob SHA: `753eb38c1859448b9f80a01c4bcc1a629618f91a`).
- GitHub Pages workflow: `.github/workflows/deploy-pages.yml`.

The site is a static GitHub Pages application. Its current task data is browser LocalStorage; it does not have a cloud database or cross-device sync.

## Trello backend
A Cloudflare Worker named `max-fits-trello` was created by the owner and the current public Worker URL is:

`https://max-fits-trello.m89099993056.workers.dev`

The owner manually pasted `trello-worker/worker.js` into the Cloudflare editor, saved a draft, then promoted version `adaa0549` to production at 100% traffic. The owner confirmed that:

`https://max-fits-trello.m89099993056.workers.dev/health`

returns:

`{"ok":true,"service":"max-fits-trello"}`

This verifies only that the Worker health route is deployed. It does NOT verify OAuth, KV, token refresh, Trello API access, or front-end integration.

## Current Cloudflare configuration status
Known:
- Worker exists: `max-fits-trello`.
- Worker URL is above.
- The deployed code contains a `/health` route.

Not yet confirmed / still to do:
- Create a Workers KV namespace named `MAX_FITS_TRELLO`.
- Bind that namespace to the Worker using the exact variable name `TRELLO_KV`.
- Add Worker variables/secrets:
  - `TRELLO_CLIENT_ID`
  - `TRELLO_CLIENT_SECRET` (encrypted Secret)
  - `REDIRECT_URI`
  - `FRONTEND_ORIGIN`
- Set `FRONTEND_ORIGIN` to `https://maxim771177.github.io`.
- Once the callback route and settings are validated, use this candidate callback URL:
  `https://max-fits-trello.m89099993056.workers.dev/oauth/callback`
- Add that exact callback URL to the Trello OAuth 2.0 application settings and save.
- The owner switched the Trello OAuth client security type to **Confidential**. The screen showed board read and board write scopes enabled. The settings had not yet been saved because callback URL was still missing.
- Client ID was visible on a screenshot in the prior conversation. Do not copy secrets from screenshots or ask the owner to paste a Client Secret into chat. The owner can enter Client ID/Secret directly in Cloudflare Worker settings.

## Trello front-end status
- Existing button in desktop `index.html` has id `trelloBtn` and label “Connect Trello”.
- The button was a placeholder/toast, not a real OAuth integration.
- Mobile UI also needs inspection for any Trello control.
- The current Worker is not yet connected to the front end.
- No verified end-to-end Trello import/export/sync exists.

## Deployment caution
A prior attempt to deploy the static site had cancelled/unverified GitHub Pages workflow runs. Do not assume every recent site commit has been published unless you check the actual deployment. The Cloudflare Worker deployment was manually promoted and its health route was confirmed by the owner.
