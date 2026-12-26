# Architecture and product requirements

## Current architecture
- Static front end hosted on GitHub Pages.
- Separate desktop and mobile HTML/JS apps:
  - `index.html`
  - `mobile/index.html`
- Current data persistence: browser LocalStorage only.
- Planned server-side Trello component: Cloudflare Worker at `https://max-fits-trello.m89099993056.workers.dev`.
- Planned token storage: Cloudflare Workers KV binding `TRELLO_KV`.
- GitHub Pages must never contain the Trello Client Secret or user OAuth access/refresh tokens.

## Task model and expected behavior
The app has task-related concepts including:
- Goals
- Projects
- Regular tasks
- Habits
- Tasks
- Today's Tasks (scheduled for a particular day)
- Task Planner (unscheduled backlog)

Expected behavior agreed with the owner:
- Adding a task under Today's Tasks inserts it directly into the selected day's task list, at the top.
- Task Planner is a separate unscheduled backlog.
- Adding a task to Task Planner does not automatically put it in Today's Tasks.
- “Add to My Day” moves a backlog task into the selected day's Today's Tasks at the top.
- Desktop and mobile should have consistent task logic.
- Per-task timers are present/desired; preserve mobile-specific timer behavior when harmonizing desktop/mobile.

## Trello sync requirements
Implement a clear mapping between local tasks and Trello cards. Store stable Trello IDs on imported/linked tasks. Avoid duplicate imports. Define and document conflict handling.

Minimum scope:
1. Connect/disconnect Trello state.
2. OAuth callback handling, PKCE/state validation, token refresh and revocation/logout strategy.
3. Fetch current member, boards, lists, and cards.
4. Let owner select a board/list to use as the task destination.
5. Import cards into Task Planner or a chosen day without duplicating.
6. Create cards when app tasks are created (or provide explicit sync action).
7. Update card name/description/due date/completion when app task changes.
8. Reflect Trello changes back into app.
9. Surface errors and last-sync time.
10. Test desktop and mobile.

Do not assume that Trello card completion maps directly to the app's `completed` boolean without confirming which Trello field/status should represent completion. A Trello card can be archived/closed or moved between lists; define the mapping.

## Design and UX preferences
- English product branding: MAX & FITS / Maxonfits.
- Desktop and mobile are separate experiences, not a desktop page squeezed into mobile.
- User wants a light, calm interface: near-white / soft mint background, white cards, turquoise/green outlines and indicators, dark readable text. The currently fetched source files still use a dark palette; do not claim the light theme is implemented.
- Mobile: iPhone safe-area support, compact “My Day” header with date on left and small semi-circle speedometer gauge on right; week calendar below; habit rows with timer on left and circular checkbox on right; Today's Tasks below. Keep readable typography and generous spacing.
- Desktop: full desktop dashboard with calendar, task management, goals, milestones, finance, projects and Trello integration.
- Avoid glossy/overly-AI-looking visuals. Keep typography clean and readable.

## Security
- Never place OAuth client secret or user tokens in `index.html` or `mobile/index.html`.
- Use encrypted Cloudflare Worker Secrets for secret values and KV for token persistence.
- Validate OAuth state and PKCE verifier.
- Use least-privilege scopes. Current app settings showed board read/write scopes enabled; verify exact scopes required by the chosen OAuth flow.
- Restrict CORS to the actual GitHub Pages origin.
- Protect API routes with a real authenticated session. Review cookie behavior across GitHub Pages and workers.dev domains; test in Safari and desktop browsers.
- Do not log OAuth codes, tokens, secrets, or session cookies.
- Review the Worker implementation before production use; do not assume the first draft is fully secure or fully compatible with current Atlassian/Trello OAuth docs.
