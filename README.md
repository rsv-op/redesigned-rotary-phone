# StudyForge

Expo (SDK 54) + Supabase app for turning uploaded notes and documents into study material.

## Local setup

```bash
cp .env.example .env      # fill in your Supabase URL and anon key
npm install
npx expo install --fix
npm start
```

Typecheck: `npm run typecheck`.

## Supabase setup

Migrations live in `supabase/migrations/` (`0001_init.sql` core schema, `0002_storage.sql` private `documents` bucket). Apply them and deploy the ingest edge function with:

```bash
supabase link --project-ref "$SUPABASE_PROJECT_REF"
supabase db push
supabase functions deploy ingest
```

`plans`, `user_plans`, and `usage` are read-only to the app. Quota checks, text extraction, chunking, and usage increments happen in `supabase/functions/ingest/index.ts` using the service role key.

## GitHub Actions

### CI and Supabase deploy (`.github/workflows/ci-supabase.yml`)
- Runs `tsc --noEmit` on every push.
- When triggered manually (`Actions → CI and Supabase deploy → Run workflow`), also pushes migrations and deploys Edge Functions.

Required secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`.

### Build APK (`.github/workflows/build-apk.yml`)
- Manual workflow that runs `eas build --platform android --profile preview`, then downloads the finished APK and uploads it as a downloadable workflow artifact (`studyforge-android-apk`).
- Required secrets: `EXPO_TOKEN`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (`EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` is optional until M5).

One-time setup before the first APK build (in GitHub Codespaces or a local terminal with EAS login):

```bash
npm install
npx expo install --fix
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest credentials -p android   # choose `preview`, set up a new keystore
git add package.json package-lock.json eas.json
git commit -m "Link EAS project"
git push
```

Then run **Build APK** from the Actions tab and download `studyforge-android-apk` from the run summary (or from expo.dev/EAS).

See `PROGRESS.md` for milestone status and assumptions.
