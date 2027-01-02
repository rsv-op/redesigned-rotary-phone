# PROGRESS
Done: M0 [x] M1 [x] M2 [x] M3 [ ] M4 [ ] M5 [ ] M6 [ ]
Files written: CLAUDE.md, app.json, eas.json, .env.example, README.md, PROGRESS.md, package.json, tsconfig.json, .gitignore, supabase/config.toml, supabase/migrations/0001_init.sql, supabase/migrations/0002_storage.sql, supabase/functions/ingest/index.ts, src/config.ts, src/lib/supabase.ts, src/lib/usage.ts, app/_layout.tsx, app/index.tsx, app/login.tsx, app/home.tsx, app/upload.tsx, .github/workflows/ci-supabase.yml, .github/workflows/build-apk.yml
Assumptions:
- Expo SDK 54 stays until M3 works on a phone. Spec says "latest stable"; npm shows SDK 58 is latest.
- Plan lives in profiles.plan (check: free or pro). No plans or user_plans tables.
- Env var is EXPO_PUBLIC_REVENUECAT_ANDROID_KEY (EXPO_PUBLIC prefix needed in the app; spec name is REVENUECAT_ANDROID_KEY).
- ingest deletes each uploaded PDF from Storage before it returns, whether extraction succeeds or fails. The text is returned in the response, and the app saves it to documents.
- Pasted and .txt text is capped at 24,000 characters before saving to documents.
- ingest does not write to the database. It returns text and truncated flag only.
- Policies: every read and write rule is limited to auth.uid(). quiz_attempts insert also requires the deck to belong to the user.
- home.tsx lists documents until decks exist (M3/M4).
- usage is never written yet (generate is M3), so the home screen shows full weekly quota.
Open errors: EAS project not linked (no projectId in app.json). Build APK run 53258825988 failed at the EAS build step; logs were unavailable, so the cause is unconfirmed. No manual "CI and Supabase deploy" run has happened, so migrations are not applied to a database. generate not built. PR #1 merged.
Next: M3 Generate (supabase/functions/generate/index.ts, src/lib/schema.ts). Needs OPENAI_API_KEY secret. generate may use only the caller's own documents; the free limit must hold under parallel requests.
User must run: deploy via "CI and Supabase deploy" after review; set OPENAI_API_KEY in Supabase function secrets before M3 testing.
