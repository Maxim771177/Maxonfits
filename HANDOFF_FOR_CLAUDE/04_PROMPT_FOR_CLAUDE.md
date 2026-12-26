# Prompt to continue MAX & FITS in Claude

I am transferring this existing project to you. Please take ownership of the next implementation steps.

Repository: https://github.com/Maxim771177/Maxonfits
Live desktop: https://maxim771177.github.io/Maxonfits/
Live mobile: https://maxim771177.github.io/Maxonfits/mobile/
Cloudflare Worker: https://max-fits-trello.m89099993056.workers.dev

First read every file in `HANDOFF_FOR_CLAUDE/`, then inspect the actual source files. Do not rely only on this prompt.

Your first task is to audit the existing Trello OAuth Worker and finish the Cloudflare configuration safely. The Worker health route has been confirmed working, but OAuth, KV, token refresh, Trello API access, front-end connection, and two-way sync have NOT been verified or completed. The owner has not yet confirmed creating/binding KV or adding Cloudflare secrets.

Do not ask me to paste any Client Secret or OAuth tokens into chat. Guide me to enter secrets directly as encrypted Cloudflare Worker Secrets. Do not put secrets in the GitHub repository or browser code.

Before changing code:
1. Fetch the latest branch state.
2. Review the Worker against current official Trello/Atlassian OAuth 2.0 documentation.
3. Identify and fix security/protocol bugs, including route ordering, PKCE/state, token refresh, CORS, cookies/session security, and API scopes.
4. Keep desktop and mobile implementations consistent in behavior.
5. Implement real board/list selection, import, create/update, deduplication, and two-way sync only after backend authentication is proven.
6. Test each stage and report exactly what works and what remains.

Make changes directly in the GitHub repository if your GitHub integration permits. Do not claim deployment or sync success without verifying it. The owner prefers practical, grouped steps in Russian, not a one-click-at-a-time walkthrough.

The product requirements and detailed status are in the handoff documents.
