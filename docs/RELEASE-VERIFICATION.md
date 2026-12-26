# Credence release verification

Run this checklist against a dedicated Neon test branch and the deployed preview before the demo. Do not run destructive checks against production.

## Automated checks

- `npm run lint`
- `npx tsc --noEmit`
- `npm test`
- `npm run build`
- `git diff --check`

## Database and authorization checks

- Confirm the preview deployment uses the dedicated Neon test branch.
- Apply migrations through `0016` to the test branch only. Verify the migration journal includes `0016_organizer_approval_and_single_admin.sql` and confirm both event time constraints.
- Verify existing organizer accounts remain approved after migration `0016`.
- Register a new organizer and confirm the account remains pending until the administrator approves it.
- Confirm pending and rejected organizers cannot sign in or access organizer APIs.
- Verify the administrator can approve and reject organizer requests, and that no organizer-approval email is sent.
- Confirm only the configured administrator can sign in and that a second administrator sign-in replaces the previous active admin session.
- Create Organizer A and Organizer B. Confirm A cannot read, edit, close, or delete B's event by changing an event ID.
- Assign one staff account to two events. Close one event and verify only that assignment is inactive.
- Attempt registration after the deadline and attempt check-in outside the configured window.
- Scan one participant ticket twice; the second attempt must be rejected.

## Certificates, email and AI checks

- Revoke a certificate and verify its public page reports the revoked state.
- Deploy the latest `google-apps-script/Code.gs` as a new Apps Script web-app version.
- Verify the authenticated quota status returns a non-negative remaining-recipient count.
- Verify a failed email remains pending and can be retried without reissuing a certificate number.
- Verify bulk email progress, sent/failed totals, and the low-quota warning.
- Submit feedback from at least three checked-in participants who consent, then verify AI analysis and evidence references. Confirm participant names and email addresses are not included in the OpenAI request.

## Phone and production checks

- Verify QR camera access on an HTTPS phone browser.
- Confirm the production Vercel environment points to the production Neon branch, not the test branch.
- Confirm all production environment variables are server-side where required and no secrets are committed.
- Repeat a small end-to-end smoke test after production migrations have been independently verified.

Record the date, deployment URL, Neon branch name (not its connection string), and pass/fail for each step. Do not include secrets in evidence.
