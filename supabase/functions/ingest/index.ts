// StudyForge ingest (M2).
// Reads a PDF the signed-in user uploaded to their own Storage folder, extracts plain
// text with unpdf, and returns at most 24,000 characters. It does not write to the
// database: the app saves the returned text to `documents`.
import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { extractText, getDocumentProxy } from "npm:unpdf@3.1.1";
import { z } from "npm:zod@4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 24_000;

const bodySchema = z.object({
  path: z.string().min(1).max(512),
});

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isPdfMagic(bytes: Uint8Array): boolean {
  // "%PDF-"
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

// Count by Unicode code points so the limit is in characters, not UTF-16 units.
export function capText(raw: string): { text: string; truncated: boolean } {
  const chars = Array.from(raw.replace(/\r\n/g, "\n").trim());
  return {
    text: chars.slice(0, MAX_TEXT_CHARS).join(""),
    truncated: chars.length > MAX_TEXT_CHARS,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    // 1. Verify the caller's JWT and take the user id from it, never from the body.
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Missing authorization token" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Supabase function environment is not configured");
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: authError } = await admin.auth.getUser(token);
    if (authError || !userData.user) return json({ error: "Invalid session" }, 401);
    const userId = userData.user.id;

    // 2. Validate the request and the storage path (must be inside the caller's folder).
    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    const parsed = bodySchema.safeParse(payload);
    if (!parsed.success) return json({ error: "path is required" }, 400);

    const path = parsed.data.path;
    if (!path.startsWith(`${userId}/`) || path.includes("..") || !path.toLowerCase().endsWith(".pdf")) {
      return json({ error: "Invalid file path" }, 403);
    }

    // 3. Download the file. From here on, the PDF is deleted from Storage before this
    //    function returns, whether extraction succeeds or fails, so no copy is kept.
    const { data: file, error: downloadError } = await admin.storage
      .from("documents")
      .download(path);
    if (downloadError || !file) return json({ error: "File not found" }, 404);

    try {
      if (file.size > MAX_FILE_BYTES) return json({ error: "File is larger than 10 MB" }, 413);

      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength > MAX_FILE_BYTES) return json({ error: "File is larger than 10 MB" }, 413);
      if (!isPdfMagic(bytes)) return json({ error: "File is not a valid PDF" }, 415);

      // 4. Extract text with unpdf and cap it at 24,000 characters.
      const pdf = await getDocumentProxy(bytes);
      const { text: rawText } = await extractText(pdf, { mergePages: true });
      const { text, truncated } = capText(rawText);

      if (!text) {
        return json({ error: "No readable text found. The PDF may be scanned." }, 422);
      }

      return json({ text, truncated });
    } finally {
      const { error: removeError } = await admin.storage.from("documents").remove([path]);
      if (removeError) console.error("could not delete uploaded PDF", removeError);
    }
  } catch (err) {
    console.error("ingest failed", err);
    return json({ error: "Could not read this PDF" }, 500);
  }
});
