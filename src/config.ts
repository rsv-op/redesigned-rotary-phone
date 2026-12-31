import { z } from "zod";

const envSchema = z.object({
  EXPO_PUBLIC_SUPABASE_URL: z.url(),
  EXPO_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

const parsed = envSchema.safeParse({
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
});

if (!parsed.success) {
  throw new Error(
    `Invalid StudyForge environment configuration:\n${z.prettifyError(parsed.error)}\n` +
      "Copy .env.example to .env and set your Supabase URL and anon key.",
  );
}

// Audience for generated study material (CLAUDE.md section 3).
export const NICHE = "nursing students";

// Free tier: 3 uploads per ISO week. Pro is unlimited.
export const FREE_WEEKLY_UPLOAD_LIMIT = 3;

export const config = {
  appName: "StudyForge",
  supabaseUrl: parsed.data.EXPO_PUBLIC_SUPABASE_URL,
  supabaseAnonKey: parsed.data.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  niche: NICHE,
  freeWeeklyUploadLimit: FREE_WEEKLY_UPLOAD_LIMIT,
  maxUploadBytes: 10 * 1024 * 1024,
  maxTextChars: 24_000,
} as const;
