# BUILD SPEC: StudyForge (AI Study Assistant, Android-first, Expo)

## OVERRIDES (these win over anything below)
- Build and ship through Claude + GitHub; no local terminal. EAS builds are manual only.
- Never rewrite unchanged files.
- Users may insert and delete their own documents. `profiles.plan` and `usage` are read-only to the app.
- Count usage only in `generate`, after success, for free users.

## 0. HOW YOU MUST WORK (read first, obey always)
- Ask ZERO clarifying questions. Use the defaults in Section 3 and log assumptions in PROGRESS.md.
- Output only: a 1-line status, the files, the PROGRESS.md block, and the user's next action.
- Write every file COMPLETE, once. No "rest unchanged", no "...", no partial snippets.
- No prose explanations unless a command needs one. No restating this spec.
- Max 6 files per reply. If more remain, end with `NEXT: CONTINUE M#` and stop.
- Never put API keys in the app. They live in Supabase secrets only.
- Use only packages included with Expo SDK or the listed dependencies.
- If the user pastes PROGRESS.md, resume from its `Next:` line. Do not rebuild finished milestones.
- If the user pastes an error, fix only the affected file and reply with that file only.

## 1. OUTPUT FORMAT PER REPLY
```
STATUS: M<n> <name> | files: <count> | done: <yes/partial>
<file blocks: path as heading, then code block>
PROGRESS.md (full, updated)
USER ACTION: <exact command or "none">
NEXT: <milestone or step>
```

## 2. PRODUCT (keep scope tight)
Upload notes (paste text, .txt, or PDF) -> AI generates flashcards, a 10-question quiz, and a summary -> user studies with flip cards (SM-2 spacing) and takes the quiz -> free tier has 3 uploads/week, Pro is unlimited via RevenueCat.

Out of scope for v1: social features, video/audio, teacher dashboards, custom chat, iOS build (keep code cross-platform anyway).

## 3. DEFAULTS (use these, do not ask)
- Niche constant in `src/config.ts`: `NICHE = "nursing students"` (user can change).
- App name: StudyForge. Package: `com.studyforge.app`.
- Auth: Supabase email + password (MVP). Apple/Google sign-in is optional later.
- LLM: OpenAI `gpt-4o-mini` via Supabase Edge Function. Key in secret `OPENAI_API_KEY`.
- Max input text sent to LLM: 24,000 characters (truncate, note truncation in summary).
- Free limit: 3 uploads per ISO week. Pro: unlimited.
- Quiz: 10 questions, 4 options each.
- Flashcards: 15 per upload.

## 4. STACK
- Expo SDK (latest stable), TypeScript, expo-router, Expo Document Picker, AsyncStorage (session).
- `@supabase/supabase-js`, `zod` (validate LLM JSON), `react-native-purchases` (RevenueCat).
- Backend: Supabase (Postgres, Auth, Storage, Edge Functions in Deno).
- Build: EAS Build. Android APK for testing, AAB for Play Store.

## 5. FOLDER STRUCTURE
```
app/
  _layout.tsx        (auth gate + providers)
  index.tsx          (redirect to /login or /home)
  login.tsx
  home.tsx           (list of decks + "New" button)
  upload.tsx         (paste text / pick file / submit)
  deck/[id].tsx      (summary + tabs: Cards | Quiz)
  study/[id].tsx     (flip cards with SM-2 grading)
  quiz/[id].tsx      (take quiz, show score)
  paywall.tsx
src/
  config.ts
  lib/supabase.ts
  lib/purchases.ts
  lib/sm2.ts
  lib/schema.ts      (zod schemas for LLM output)
  lib/usage.ts       (client display of remaining uploads)
supabase/
  migrations/0001_init.sql
  functions/ingest/index.ts      (extract text from PDF)
  functions/generate/index.ts    (limit check, LLM call, save)
app.json
eas.json
PROGRESS.md
```

## 6. MILESTONES (complete in order, each has an acceptance check)

**M0 Setup:** Create Expo TS project, install deps, write `app.json` (android.package, versionCode 1), `eas.json` (profiles: `preview` with `android.buildType: "apk"`, `production` with `"app-bundle"`), `src/config.ts`, `PROGRESS.md`.
- Check: `npx expo start` runs with a placeholder home screen.
- User action: `npx expo install ...` for listed deps if the assistant provides the command.

**M1 Database + Auth:** Write `0001_init.sql`:
- `profiles(id uuid pk -> auth.users, plan text default 'free', created_at)`
- `documents(id uuid pk, user_id, title, text, created_at)`
- `usage(user_id, week date, count int default 0, primary key(user_id, week))`
- `decks(id uuid pk, user_id, document_id, summary text, created_at)`
- `cards(id uuid pk, deck_id, user_id, front, back, ease float default 2.5, interval int default 0, reps int default 0, due date default current_date)`
- `quiz_questions(id uuid pk, deck_id, user_id, question, options jsonb, answer_index int, explanation text)`
- `quiz_attempts(id uuid pk, user_id, deck_id, score int, total int, created_at)`
- RLS enabled on all tables: `user_id = auth.uid()`. Trigger creates a `profiles` row on signup.
- Build login/signup screen and auth gate in `_layout.tsx`.
- Check: sign up, log in, session persists after app restart.

**M2 Ingest:** `ingest` Edge Function accepts PDF bytes from Storage, extracts text (use `unpdf`), returns plain text, max 24,000 chars. `upload.tsx` supports paste text, `.txt`, or `.pdf`, then calls `ingest` (for PDF) and inserts into `documents`.
- Check: uploading a 5-page PDF returns readable text.

**M3 Generate:** `generate` Edge Function:
1. Read user's `profiles.plan`.
2. If free, check `usage` for this week; if count >= 3, return HTTP 402 `{error:"LIMIT"}`.
3. Call OpenAI with the prompt in Section 7 and `response_format: {type:"json_object"}`.
4. Validate with zod schema (`src/lib/schema.ts` mirror in function). On failure, retry once, then return 422.
5. Insert deck, cards, quiz_questions. Increment usage (free only).
- Check: one upload creates 15 cards and 10 quiz questions visible in `deck/[id].tsx`.

**M4 Study:** `study/[id].tsx` flip cards; buttons "Knew it" / "Didn't". `src/lib/sm2.ts` implements SM-2 (quality 5 or 1). Update `ease`, `interval`, `reps`, `due`. `home.tsx` shows cards due today. `quiz/[id].tsx` takes quiz, saves `quiz_attempts`.
- Check: grading a card changes its `due` date in the DB.

**M5 Paywall:** `purchases.ts` configures RevenueCat with `REVENUECAT_ANDROID_KEY` (public key, safe in app). `paywall.tsx` shows Pro ($7.99/mo, $39.99/yr). On purchase, set `profiles.plan='pro'` via RevenueCat webhook or edge function. `upload.tsx` shows remaining uploads and opens paywall on LIMIT.
- Check: free user hits limit, sees paywall. Test with RevenueCat sandbox.

**M6 Polish + Build:** Loading and error states on every screen, empty states, disclaimer ("Study aid, not medical advice" when NICHE is medical), privacy line. Final `README.md` under 40 lines.
- Check: `eas build -p android --profile preview` produces an APK.

## 7. LLM PROMPT (used inside `generate`, copy exactly)
System: "You create study material. Output JSON only, no prose. Audience: {NICHE}. Base everything strictly on the provided text. Never invent facts. If text is insufficient, return fewer items."
User: "Return JSON with keys: summary (string, max 150 words), flashcards (array of 15 objects {front, back}, front max 20 words, back max 40 words), quiz (array of 10 objects {question, options (exactly 4 strings), answer_index (0-3), explanation}). TEXT:\n{text}"

## 8. SECURITY RULES
- Edge Functions verify the JWT (`Authorization` header) and use the user's id from it, never from the request body.
- Service role key stays server-side only.
- Validate file type and size (max 10 MB) in `ingest`.
- Sanitize nothing client-side that is trusted; RLS is the real guard.

## 9. PROGRESS.md TEMPLATE (update every reply, keep under 25 lines)
```
# PROGRESS
Done: M0 [ ] M1 [ ] M2 [ ] M3 [ ] M4 [ ] M5 [ ] M6 [ ]
Files written: <list paths>
Assumptions: <only deviations from Section 3>
Open errors: <none or short list>
Next: <exact next file or milestone>
User must run: <exact commands>
```

## 10. DEFINITION OF DONE
- User can sign up, upload text or PDF, get flashcards and a quiz, study with SM-2, and see the paywall after 3 free uploads per week.
- `eas build -p android --profile preview` yields an installable APK.
- PROGRESS.md shows all milestones checked.
