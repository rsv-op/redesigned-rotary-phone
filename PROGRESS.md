# PROGRESS
Done: M0 [x] M1 [x] M2 [x] M3 [ ] M4 [ ] M5 [ ] M6 [ ]
Files written: package.json, tsconfig.json, .gitignore, app.json, eas.json, .env.example,
src/config.ts, src/lib/supabase.ts, app/{_layout,index,login,home,upload}.tsx,
supabase/{config.toml,migrations/0001_init.sql,migrations/0002_storage.sql,functions/ingest/index.ts},
.github/workflows/{ci-supabase,build-apk}.yml, PROGRESS.md, README.md

Assumptions:
- This repo contained only the generic CI scaffold from PR #1 when M2 started, so the M0/M1
  files listed in the handoff that were not pasted verbatim were reconstructed from the spec.
- StudyForge lets signed-in users privately upload PDF/TXT/Markdown notes, ingests them into
  text chunks, and displays plan + monthly usage (both read-only to the app; enforced in ingest).
- Plan quotas: Free = 10 docs/month, 10 MB/file; Pro = 500 docs/month, 50 MB/file.
  Subscription changes (M5 / RevenueCat) will update user_plans server-side.
- PDF text extraction is best-effort for text-based PDFs (uncompressed / FlateDecode);
  scanned PDFs and custom-font CMaps are not supported yet.
- EAS preview profile builds an Android APK; build-apk.yml downloads it from EAS and uploads
  it as a GitHub Actions artifact so the build can be downloaded from the run summary.
- Expo SDK 54 and dependency versions are as specified in the handoff; `npm run typecheck`
  passes against installed packages.

Open errors: none known (GitHub Actions typecheck to be verified on push; EAS and Supabase
secrets/credentials not configured yet, so no live deploy or EAS build has been run)

Next: M3 (confirm against the original build spec; expected: generate study material from
document_chunks, e.g. summaries/flashcards/quizzes)

User must run: GitHub secrets (EXPO_TOKEN, SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF,
SUPABASE_DB_PASSWORD, EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY;
EXPO_PUBLIC_REVENUECAT_ANDROID_KEY can wait until M5), one-time EAS Android credentials
setup in Codespaces, run "CI and Supabase deploy" to push migrations + functions,
run "Build APK" when an APK is wanted.
