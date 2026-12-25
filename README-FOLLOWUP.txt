# Credence follow-up compile and lint fixes

This patch corrects the issues reported after applying `credence-audit-fixes-patch.zip`.

Files included (complete replacements):
- `src/app/dashboard/event-feedback-overview.tsx` — escapes the JSX apostrophe.
- `src/app/api/events/id/feedback-analysis/route.ts` — adds evidence for the report summary and safely hides old saved reports without summary evidence.
- `src/lib/rate-limit.ts` — removes an unused import.
- `tests/account-email.test.ts` — included unchanged as a complete replacement; it uses the `.ts` extension required by Node's native type stripping.
- `tsconfig.json` — enables `allowImportingTsExtensions` in no-emit mode so TypeScript accepts that test import.

No database migration is included. The previous audit patch migration is not modified or repeated here.
