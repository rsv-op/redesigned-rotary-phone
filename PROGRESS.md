# PROGRESS
Done: M0 [x] M1 [x] M2 [x] M3 [ ] M4 [ ] M5 [ ] M6 [ ]
Files written: CLAUDE.md, app.json, eas.json, .env.example, README.md, PROGRESS.md, package.json, tsconfig.json, .gitignore, supabase/config.toml, supabase/migrations/0001_init.sql, supabase/migrations/0002_storage.sql, supabase/functions/ingest/index.ts, src/config.ts, src/lib/supabase.ts, src/lib/usage.ts, app/_layout.tsx, app/index.tsx, app/login.tsx, app/home.tsx, app/upload.tsx, .github/workflows/ci-supabase.yml, .github/workflows/build-apk.yml
Assumptions:
- Expo SDK 54 kept. Spec says "latest stable"; npm shows SDK 58 is latest. Not upgraded (needs a runtime test).
- Plan lives in profiles.plan (check: free or pro). No plans or user_plans tables.
- Env var is EXPO_PUBLIC_REVENUECAT_ANDROID_KEY (EXPO_PUBLIC prefix needed in the app; spec name is REVENUECAT_ANDROID_KEY).
- Uploaded PDFs stay in Storage at <user_id>/<uuid>.pdf after ingest. Not deleted yet.
- Pasted and .txt text is capped at 24,000 characters before saving to documents.
- ingest does not write to the database. It returns text and truncated flag only.
- home.tsx lists documents until decks exist (M3/M4).
- usage is never written yet (generate is M3), so the home screen shows full weekly quota.
Open errors: none known. Migrations not yet applied to a database. generate not built.
Next: M3 Generate (supabase/functions/generate/index.ts, src/lib/schema.ts). Needs OPENAI_API_KEY secret.
User must run: deploy via "CI and Supabase deploy" after review; set OPENAI_API_KEY in Supabase function secrets before M3 testing.
