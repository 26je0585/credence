
# Credence — Event Check-In & Certificate Verification Platform

Credence manages an event from registration through check-in, feedback and certificate verification.

## Main features

- Organizer accounts and event management (draft, published and closed events).
- Public participant registration with unique event tickets and QR codes.
- Invited staff accounts with access limited to assigned events.
- Ticket preview and confirmation check-in with duplicate prevention.
- Event-specific staff deactivation when an event closes.
- Post-event feedback, optional AI analysis consent and evidence-backed summaries.
- PDF participation certificates with public QR verification and revocation status.
- Background dashboard refresh without full-page reloads.

- Check-in opens 2 hours before the event starts and closes 2 hours after it ends.
- Organizers can email all pending certificates for a closed event.

## Technology

- Next.js App Router, React and TypeScript.
- Neon PostgreSQL with Drizzle ORM.
- QR generation and scanning with `qrcode` and ZXing.
- HappyPDF for PDF generation and embedded Unicode fonts.
- Gmail through a Google Apps Script web app for application email.
- OpenAI Responses API for opt-in feedback analysis.

## Requirements

- Node.js 22.6 or newer (Node.js 24 is recommended).
- npm.
- A Neon PostgreSQL database.

## Local setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env.local` in the project root. Do not commit this file. Configure these variables:

   ```text
   DATABASE_URL=your_neon_pooled_connection_string
   DATABASE_URL_UNPOOLED=your_neon_direct_connection_string
   CREDENCE_APP_URL=http://localhost:3000
   CREDENCE_EMAIL_WEBHOOK_URL=your_google_apps_script_web_app_url
   CREDENCE_EMAIL_SHARED_SECRET=your_private_shared_secret
   OPENAI_API_KEY=your_openai_api_key
   OPENAI_FEEDBACK_MODEL=gpt-6-luna
   ```

   `OPENAI_API_KEY` is required only when generating AI feedback insights. Keep all secret values private and out of source archives.

3. Apply database migrations using the direct Neon connection configured as `DATABASE_URL_UNPOOLED`:

   ```bash
   npx drizzle-kit migrate
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

5. Open `http://localhost:3000`.

## Email service setup

The application sends email requests to a Google Apps Script web app. The script source is in `google-apps-script/Code.gs`.

1. Create a Google Apps Script project and paste the contents of `Code.gs` into its editor.
2. In **Project Settings → Script Properties**, add `CREDENCE_SHARED_SECRET` with the same value as `CREDENCE_EMAIL_SHARED_SECRET` in `.env.local`.
3. Deploy the script as a web app, configure it to execute as the script owner, and grant access according to your deployment policy.
4. Put the deployed web-app URL in `CREDENCE_EMAIL_WEBHOOK_URL`.
5. Test a ticket email, check-in confirmation, staff invitation and certificate email before using the app for a live event.

Never place the shared secret in client-side code or return it in API responses.

## Validation commands

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

The test suite includes focused database-error handling tests and a Telugu/Devanagari PDF font smoke test. It does not replace end-to-end testing against a separate test database.

## Important operational notes

- Event closure deactivates assignments only for that event; it does not globally delete staff accounts or alter their assignments for other events.
- Participant registration emails are not treated as verified account identities. A participant can use the same email for event registration without reserving an organizer/staff account role.
- Written feedback can be submitted without AI consent. Only comments with explicit consent are sent for AI analysis.
- Telugu and Devanagari certificate fonts are stored in `public/fonts` and embedded in generated PDFs.
- Use a separate test database when validating migrations or destructive event workflows.

## Repository hygiene

Do not commit `.env.local`, `.env.*`, access tokens, webhook secrets, database connection strings, `node_modules`, `.next` or build artifacts.
## Final completion update

The atomic staff invitation acceptance operation is implemented by migration
`0014_atomic_staff_invitation_acceptance.sql`. Apply migrations with the direct
Neon connection after reviewing the generated SQL and testing against a separate
Neon branch or test database. Do not apply destructive changes to production
while testing.

GitHub Actions validates lint, TypeScript, the committed test suite and the
production build. These checks do not replace testing email delivery, camera
permissions, Neon concurrency, or the full event lifecycle in a browser.


## Operational safeguards

- Authentication and public registration use both per-identity and per-IP rate limits. Per-IP ceilings are deliberately higher to avoid blocking groups sharing campus Wi-Fi; per-identity limits remain in place.
- Organizer certificate delivery is sequential, shows per-recipient progress and a final sent/failed summary, and displays the remaining daily Gmail recipient quota when the Apps Script deployment supports it.
- Event end times must follow start times, and registration deadlines must precede event starts at the database level for new and updated rows. Migration `0015_event_time_integrity_checks.sql` adds these checks as `NOT VALID` so legacy rows do not block rollout.
- Follow `docs/RELEASE-VERIFICATION.md` on a dedicated Neon test branch before production release.

After changing `google-apps-script/Code.gs`, deploy a new version of the Apps Script web app. A Git push does not deploy Apps Script code.
