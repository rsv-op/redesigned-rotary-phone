# StudyForge

AI study assistant (Expo + Supabase). Upload notes, get flashcards, a quiz, and a summary.

## Setup
1. Copy `.env.example` to `.env` and set your Supabase URL and anon key.
2. `npm install`, then `npm start`. Typecheck with `npm run typecheck`.

## Database
Migrations are in `supabase/migrations/`:
- `0001_init.sql`: tables `profiles`, `documents`, `usage`, `decks`, `cards`, `quiz_questions`, `quiz_attempts`, with RLS on every table.
- `0002_storage.sql`: private `documents` bucket for uploaded PDFs (10 MB, one folder per user).

The app can read `profiles.plan` and `usage` but cannot change them. Users can insert and delete their own `documents`. Usage is counted only by `generate` (M3), after success, for free users.

## Edge functions
- `ingest`: takes a PDF path in the user's Storage folder and returns text (max 24,000 characters).
- `generate` (M3): checks the weekly limit, calls OpenAI, saves the deck. Needs the `OPENAI_API_KEY` secret.

Deploy with the GitHub Action "CI and Supabase deploy" (needs `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`).

## Android build
The "Build APK" action runs an EAS preview build and attaches the APK to the run. Needs `EXPO_TOKEN`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.

One-time EAS setup (Codespaces or a local terminal):

```bash
npx eas-cli@latest login
npx eas-cli@latest init                   # writes the project ID into app.json
npx eas-cli@latest credentials -p android # choose preview, create a keystore
git add app.json eas.json package.json package-lock.json
git commit -m "Link EAS project" && git push
```

See `PROGRESS.md` for milestone status.
