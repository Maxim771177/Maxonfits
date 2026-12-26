# Next steps and acceptance checklist

## Phase A — finish Cloudflare setup
1. Create Workers KV namespace `MAX_FITS_TRELLO`.
2. Bind it to Worker `max-fits-trello` with variable name exactly `TRELLO_KV`.
3. Add encrypted Worker Secret `TRELLO_CLIENT_SECRET`.
4. Add Worker variables `TRELLO_CLIENT_ID`, `REDIRECT_URI`, `FRONTEND_ORIGIN`.
5. Candidate values:
   - `REDIRECT_URI=https://max-fits-trello.m89099993056.workers.dev/oauth/callback`
   - `FRONTEND_ORIGIN=https://maxim771177.github.io`
6. Confirm the Worker is still deployed and `/health` returns the expected JSON.
7. Review OAuth 2.0 implementation against current official Trello/Atlassian docs before entering the callback in Trello.
8. Add callback URL to Trello OAuth app settings and save.
9. Complete OAuth authorization and verify token refresh and authenticated API calls.

## Phase B — review and fix backend before connecting UI
Inspect `trello-worker/worker.js` line-by-line. The current implementation is a prototype, not a certified production implementation. In particular:
- Check Atlassian OAuth 2.0 token endpoint, required request fields, PKCE support and refresh-token rotation.
- Check Trello API Bearer-token support and correct API endpoints/scopes.
- Review the `/api/boards` GET/POST route ordering; the current GET condition may shadow the POST branch.
- Review CORS and session-cookie behavior across GitHub Pages and workers.dev; use credentials only where needed.
- Review session lifecycle, logout, CSRF, state expiry and error handling.
- Confirm KV binding name is `TRELLO_KV`.
- Add robust schema validation and avoid returning raw upstream error bodies to clients.
- Add safe logging without secrets.
- Add tests or a repeatable manual verification checklist.

## Phase C — implement front end
- Replace desktop placeholder `trelloBtn` with real connect/status/disconnect UI.
- Implement API client for the Worker.
- Implement board/list selection.
- Implement card import, create, update and two-way sync with ID mapping and deduplication.
- Implement equivalent mobile behavior.
- Keep local app usable when Trello is disconnected or unavailable.
- Handle OAuth return query parameters and clean them from the address bar after processing.
- Show connected account and last sync time.

## Phase D — deploy and verify
- Commit changes to GitHub `main`.
- Verify GitHub Pages workflow completes successfully before saying the site is live.
- Deploy Worker and verify `/health`, OAuth callback, `/api/status`, `/api/me`, boards/lists/cards.
- Test with a test Trello board and disposable cards before real task sync.
- Test desktop and mobile Safari, including refresh and session persistence.

## Definition of done
- User can connect Trello from both desktop and mobile.
- Trello boards/lists/cards load from the user's account.
- App tasks can create/update Trello cards.
- Trello changes sync back without duplicates.
- OAuth secrets and tokens remain server-side.
- Connection state survives reloads safely.
- Errors are visible and actionable.
- No claim of “two-way sync working” until all above are tested.
