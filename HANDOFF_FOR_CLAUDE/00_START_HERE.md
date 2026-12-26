# MAX & FITS — Claude handoff

You are taking over an existing software project. Read this folder first, then inspect the source files in the repository before making changes.

## Project
- Name: MAX & FITS (also called Maxonfits).
- Repository: https://github.com/Maxim771177/Maxonfits
- Live desktop: https://maxim771177.github.io/Maxonfits/
- Live mobile: https://maxim771177.github.io/Maxonfits/mobile/
- Hosting: GitHub Pages from branch `main`.
- Desktop source: `index.html`.
- Mobile source: `mobile/index.html`.
- Trello backend source: `trello-worker/worker.js`.
- Trello backend notes: `trello-worker/README.md`.

## Immediate goal
Finish a real, secure, two-way Trello integration for MAX & FITS:
1. User authorizes their Trello account using OAuth 2.0.
2. Import Trello boards/lists/cards into MAX & FITS.
3. Create Trello cards from tasks created in MAX & FITS.
4. Update Trello cards when tasks are completed/edited in MAX & FITS.
5. Reflect Trello-side changes back in MAX & FITS.
Do not claim sync works until it has been implemented and tested end-to-end.

## Read in this order
1. `HANDOFF_FOR_CLAUDE/01_CURRENT_STATUS.md`
2. `HANDOFF_FOR_CLAUDE/02_ARCHITECTURE_AND_PRODUCT.md`
3. `HANDOFF_FOR_CLAUDE/03_NEXT_STEPS_AND_ACCEPTANCE.md`
4. Then inspect `index.html`, `mobile/index.html`, `trello-worker/worker.js`, `trello-worker/README.md`, and `.github/workflows/deploy-pages.yml`.

## Working rules
- Make changes directly in this GitHub repository; do not ask the owner to download/edit/upload code manually if repository access is available.
- Always fetch the latest file before editing and preserve current work.
- Desktop and mobile are separate implementations. Keep their task logic consistent, but retain mobile-specific layout/timers.
- Keep OAuth client secrets and user access/refresh tokens out of HTML, JavaScript shipped to browsers, Git history, screenshots, chat messages, and public logs.
- Do not request the user's Trello Client Secret or token in chat. Guide the owner to enter secrets in Cloudflare Worker encrypted Secrets.
- Do not expose or echo secrets if discovered.
- Verify deployments and test routes before saying something is live.
- Explain limitations and unfinished work plainly; do not invent completed features.
- The owner prefers concise, practical instructions in Russian, grouped into several concrete steps rather than one click at a time.

## Important
The current Trello backend is only a starting implementation. The front-end button and end-to-end sync are not complete. Review the code carefully for correctness/security before treating it as production-ready.
