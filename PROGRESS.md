# PROGRESS
Done: M0 [x] M1 [x] M2 [x] M3 [ ] M4 [ ] M5 [ ] M6 [ ]
Deploy: NOT run. Do not run "CI and Supabase deploy" until the review items below are accepted.

Files written: package.json, tsconfig.json, .gitignore, app.json, eas.json, .env.example,
src/config.ts, src/lib/{supabase,week}.ts, app/{_layout,index,login,home,upload}.tsx,
supabase/{config.toml,migrations/0001_init.sql,migrations/0002_storage.sql,functions/ingest/index.ts},
.github/workflows/{ci-supabase,build-apk}.yml, PROGRESS.md, README.md

## Changes in this revision
- Free limit is 3 uploads per ISO week (`plans.weekly_upload_limit`, `usage.period_week` such as `2026-W53`).
  The monthly limit was removed. Usage is counted only in `generate` (M3), after a successful generation,
  for free users. `ingest` no longer touches `usage`, and `generate` enforces the limit.
- Grants: `anon` and `authenticated` have all privileges revoked on every app table, then get explicit grants.
  - SELECT only: `plans`, `profiles`, `user_plans`, `usage`, `document_chunks`.
  - SELECT, INSERT and DELETE: `documents` (needed for upload and removal, with RLS restricting rows to the owner).
  - No write grants on plan or usage. Usage is incremented only through `increment_weekly_uploads`,
    which is callable only by `service_role`.
- PDF extraction uses `unpdf` 3.1.1 (`getDocumentProxy` + `extractText`). The hand-written PDF parser was removed.
- Extracted text is capped at 24,000 characters (counted in code points). Longer documents are truncated, not rejected.
- `build-apk.yml`: the "Add public env to EAS profile" step copies `EXPO_PUBLIC_*` values into `eas.json`
  `build.preview.env` and fails if the Supabase URL or anon key is missing. Verified by running the step
  with sample values. An empty RevenueCat key is dropped.
- README: adds `eas init` (writes the project ID into `app.json`) and commits `app.json` with `eas.json`.

## Verification
- `npm run typecheck` passes.
- Both migrations parse with the PostgreSQL parser (`pglast`). Not yet applied to a database.
- ISO week keys checked at year boundaries (2020-W53, 2025-W01, 2026-W53).
- `unpdf` extraction checked against a generated PDF. The 24,000-character cap was checked for ASCII and multibyte text.
- The EAS env-injection step was checked, but no real EAS build has run.

## Assumptions and open items
- Pro limits are not defined. The `plans` table seeds only `free`. Add the Pro row in M5.
- The spec's "signed-in users may only SELECT profiles and usage" was read as applying to plan and usage data.
  Signed-in users can also SELECT `plans` and `user_plans` (the app shows the plan name), and they can insert and delete
  their own `documents` rows (upload and removal). Confirm this interpretation.
- The build spec was not attached to this workspace. No CLAUDE.md was created. Save the spec as CLAUDE.md to confirm
  that these choices match it.
- Until M3 exists, usage is never counted, so the home screen shows 0 uploads and uploads are not limited.
- CLAUDE.md (build spec) has not been added. The spec was not in the workspace. Once it is on the branch,
  compare the code with it, especially the M1 schema, before any deploy.
- Scanned PDFs yield no text and are marked `failed` with a message.
- `build-apk.yml` downloads the APK with `eas build:list --json` and an inline parser. The JSON shape has not been checked against a real build.

Open errors: none known. CI typecheck is expected to pass on push. The deploy job is manual only.

Next: add CLAUDE.md, check the code against the M1 schema, then M3 (generate: study material from `document_chunks`; counts a free-user upload after success).

User must run: GitHub secrets (EXPO_TOKEN, SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF,
SUPABASE_DB_PASSWORD, EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY;
EXPO_PUBLIC_REVENUECAT_ANDROID_KEY can wait until M5). One-time EAS Android credentials setup in Codespaces
(`eas init` then `credentials`, commit `app.json`). Run "CI and Supabase deploy" only after the review items are accepted.
Run "Build APK" when an APK is wanted.
