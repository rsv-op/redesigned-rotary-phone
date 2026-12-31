// StudyForge document ingest edge function (M2)
// Authenticates the caller, downloads their private file from Storage, extracts
// text (PDF via unpdf; TXT/Markdown as UTF-8), caps the text at 24,000 characters,
// chunks it into document_chunks, and records the upload in the current ISO week.
// The weekly upload limit is NOT enforced here; generate (M3) enforces it.
import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { extractText, getDocumentProxy } from "npm:unpdf@3.1.1";
import { z } from "npm:zod@4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const requestSchema = z.object({ documentId: z.uuid() });
export const MAX_EXTRACTED_CHARS = 24_000;
export const MAX_CHUNK_CHARS = 1200;
export const CHUNK_OVERLAP = 150;

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// ISO 8601 week key in UTC, e.g. "2026-W53". Matches Postgres to_char(..., 'IYYY-"W"IW').
export function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  d.setUTCDate(d.getUTCDate() + 4 - day); // Thursday of this ISO week
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function isPdf(bytes: Uint8Array, mimeType: string, fileName: string): boolean {
  return (
    mimeType === "application/pdf" ||
    fileName.toLowerCase().endsWith(".pdf") ||
    (bytes.length >= 5 &&
      bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d)
  );
}

export async function extractDocumentText(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
): Promise<string> {
  let raw: string;

  if (isPdf(bytes, mimeType, fileName)) {
    const pdf = await getDocumentProxy(bytes);
    const result = await extractText(pdf, { mergePages: true });
    raw = result.text;
  } else if (
    mimeType.startsWith("text/") ||
    mimeType === "application/octet-stream" ||
    /\.(txt|md|markdown)$/i.test(fileName)
  ) {
    raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/\0/g, "");
  } else {
    throw new Error(`Unsupported file type: ${mimeType || fileName}`);
  }

  // Cap by Unicode code points so the limit is in characters, not UTF-16 units.
  const text = Array.from(raw.replace(/\r\n/g, "\n").trim()).slice(0, MAX_EXTRACTED_CHARS).join("");
  if (!text) {
    throw new Error(
      isPdf(bytes, mimeType, fileName)
        ? "Could not extract text from this PDF (it may be scanned)."
        : "Document contains no readable text",
    );
  }
  return text;
}

export function chunkText(text: string, maxChars = MAX_CHUNK_CHARS, overlap = CHUNK_OVERLAP): string[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!clean) return [];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + maxChars, clean.length);
    if (end < clean.length) {
      const breakAt = Math.max(
        clean.lastIndexOf("\n\n", end),
        clean.lastIndexOf("\n", end),
        clean.lastIndexOf(" ", end),
      );
      if (breakAt > start + maxChars / 2) end = breakAt;
    }
    const chunk = clean.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let documentId: string | undefined;
  let admin: ReturnType<typeof createClient> | undefined;

  try {
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Missing authorization token" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Supabase function environment is not configured");
    }

    admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: authError } = await admin.auth.getUser(token);
    if (authError || !userData.user) return json({ error: "Invalid session" }, 401);
    const userId = userData.user.id;

    let payload: unknown;
    try {
      payload = await req.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    const parsed = requestSchema.safeParse(payload);
    if (!parsed.success) return json({ error: "documentId must be a UUID" }, 400);
    documentId = parsed.data.documentId;

    const { data: doc, error: docError } = await admin
      .from("documents")
      .select("*")
      .eq("id", documentId)
      .eq("user_id", userId)
      .maybeSingle();
    if (docError) throw docError;
    if (!doc) return json({ error: "Document not found" }, 404);
    if (!doc.storage_path.startsWith(`${userId}/`)) {
      return json({ error: "Invalid storage path" }, 403);
    }

    // Per-file size limit from the user's plan. The weekly upload limit is enforced in generate (M3).
    const { data: planRow, error: planError } = await admin
      .from("user_plans")
      .select("plans ( max_file_bytes )")
      .eq("user_id", userId)
      .maybeSingle();
    if (planError) throw planError;
    const plan = Array.isArray(planRow?.plans) ? planRow?.plans[0] : planRow?.plans;
    if (!plan) return json({ error: "No active plan found" }, 403);

    const { data: file, error: downloadError } = await admin.storage
      .from("documents")
      .download(doc.storage_path);
    if (downloadError || !file) {
      return json({ error: "Could not download uploaded file" }, 404);
    }
    if (file.size > plan.max_file_bytes) {
      return json({ error: "File exceeds the size limit for your plan" }, 413);
    }

    const { error: processingError } = await admin
      .from("documents")
      .update({ status: "processing", error: null })
      .eq("id", documentId);
    if (processingError) throw processingError;

    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = await extractDocumentText(bytes, doc.mime_type ?? "", doc.file_name ?? "");
    const chunks = chunkText(text);
    if (chunks.length === 0) throw new Error("Document contains no readable text");

    const { error: deleteError } = await admin
      .from("document_chunks")
      .delete()
      .eq("document_id", documentId);
    if (deleteError) throw deleteError;

    const { error: insertError } = await admin.from("document_chunks").insert(
      chunks.map((content, chunk_index) => ({
        document_id: documentId,
        user_id: userId,
        chunk_index,
        content,
      })),
    );
    if (insertError) throw insertError;

    const { error: readyError } = await admin
      .from("documents")
      .update({
        status: "ready",
        extracted_text: text,
        chunk_count: chunks.length,
        error: null,
      })
      .eq("id", documentId);
    if (readyError) throw readyError;

    const { error: usageError } = await admin.rpc("increment_weekly_uploads", {
      p_user_id: userId,
      p_week: isoWeekKey(new Date()),
    });
    if (usageError) throw usageError;

    return json({ documentId, status: "ready", chunkCount: chunks.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ingestion failed";

    if (admin && documentId) {
      await admin
        .from("documents")
        .update({ status: "failed", error: message })
        .eq("id", documentId);
    }
    return json({ error: message }, 500);
  }
});
