# Credence release verification

Run this checklist against a dedicated Neon test branch and the deployed preview before the demo. Do not run destructive checks against production.

## Automated checks

- `npm run lint`
- `npx tsc --noEmit`
- `npm test`
- `npm run build`
- `git diff --check`

## Database and authorization checks

- Confirm the preview deployment uses the dedicated test Neon branch.
- Apply migrations through `0015` to the test branch only, then verify the migration journal and both event time constraints.
- Create Organizer A and Organizer B. Confirm A cannot read, edit, close, or delete B's event by changing an event ID.
- Assign one staff account to two events. Close one event and verify only that assignment is inactive.
- Attempt registration after the deadline and attempt check-in outside the configured window.
- Scan one participant ticket twice; the second attempt must be rejected.
- Revoke a certificate and verify its public page reports the revoked state.

## Email and AI checks

- Deploy the latest `google-apps-script/Code.gs` as a new Apps Script web-app version.
- Verify the authenticated quota status returns a non-negative remaining-recipient count.
- Verify a failed email remains pending and can be retried without reissuing a certificate number.
- Verify bulk email progress, sent/failed totals, and the low-quota warning.
- Submit feedback from at least three checked-in participants who consent, then verify AI analysis and evidence references.

## Phone and production checks

- Verify QR camera access on an HTTPS phone browser.
- Confirm the production Vercel environment points to the production Neon branch, not the test branch.
- Repeat a small end-to-end smoke test after production migration is verified.

Record the date, deployment URL, Neon branch name (not its connection string), and pass/fail for each step. Do not include secrets in evidence.
