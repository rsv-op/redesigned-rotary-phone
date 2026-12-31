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

export const config = {
  supabaseUrl: parsed.data.EXPO_PUBLIC_SUPABASE_URL,
  supabaseAnonKey: parsed.data.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  maxUploadBytes: 10 * 1024 * 1024,
  allowedMimeTypes: [
    "application/pdf",
    "text/plain",
    "text/markdown",
    "application/octet-stream",
  ],
} as const;
