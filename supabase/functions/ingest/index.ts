// StudyForge document ingest edge function (M2)
// Authenticates the caller, downloads their private file from Storage, extracts
// text, chunks it, stores document_chunks, and increments monthly usage.
// Client has read-only access to plan/usage; quota enforcement happens here.
import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { z } from "npm:zod@4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const requestSchema = z.object({ documentId: z.uuid() });
const MAX_CHUNK_CHARS = 1200;
const CHUNK_OVERLAP = 150;

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function decodePdfLiteral(raw: string): string {
  return raw.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_match, esc: string) => {
    if (/^[0-7]/.test(esc)) return String.fromCharCode(parseInt(esc, 8));
    switch (esc) {
      case "n": return "\n";
      case "r": return "\r";
      case "t": return "\t";
      case "b": return "\b";
      case "f": return "\f";
      default: return esc;
    }
  });
}

function decodePdfHex(raw: string): string {
  const hex = raw.replace(/\s+/g, "");
  if (hex.length < 4) return "";
  const bytes = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  if (bytes[0] === 0xfe || bytes[0] === 0xff) {
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  }
  return new TextDecoder("latin1").decode(bytes);
}

function extractTextOperators(content: string): string {
  const parts: string[] = [];
  const tokenRegex = /\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]+>|(Td|TD|T\*|Tj|TJ)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(content)) !== null) {
    const token = match[0];
    if (token === "Td" || token === "TD" || token === "T*") {
      parts.push("\n");
    } else if (token.startsWith("(")) {
      parts.push(decodePdfLiteral(token.slice(1, -1)));
    } else if (token.startsWith("<")) {
      parts.push(decodePdfHex(token.slice(1, -1)));
    }
  }
  return parts
    .join("")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function inflatePdfStream(data: Uint8Array): Promise<Uint8Array | null> {
  for (const format of ["deflate", "deflate-raw"]) {
    try {
      const stream = new Blob([new Uint8Array(data)])
        .stream()
        .pipeThrough(new DecompressionStream(format));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      // Try the other zlib variant.
    }
  }
  return null;
}

// Best-effort extraction for text-based PDFs (FlateDecode or uncompressed).
// Scanned PDFs and custom-font CMaps are not supported yet.
async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const latin1 = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  const pages: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(latin1)) !== null) {
    const raw = new Uint8Array(Array.from(match[1], (ch) => ch.charCodeAt(0)));
    const header = latin1.slice(Math.max(0, match.index - 300), match.index);
    let content: string | null = null;

    if (header.includes("/FlateDecode")) {
      const inflated = await inflatePdfStream(raw);
      if (inflated) content = new TextDecoder("latin1").decode(inflated);
    } else if (!match[1].includes("\0")) {
      content = match[1];
    }

    if (!content) continue;
    const text = extractTextOperators(content);
    if (text) pages.push(text);
  }

  return pages.join("\n").trim();
}

async function extractText(bytes: Uint8Array, mimeType: string, fileName: string): Promise<string> {
  const isPdf =
    mimeType === "application/pdf" ||
    fileName.toLowerCase().endsWith(".pdf") ||
    (bytes.length >= 5 &&
      bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d);

  if (isPdf) {
    const text = await extractPdfText(bytes);
    if (!text) {
      throw new Error("Could not extract text from this PDF (scanned or unsupported font encoding).");
    }
    return text;
  }

  if (
    mimeType.startsWith("text/") ||
    mimeType === "application/octet-stream" ||
    /\.(txt|md|markdown)$/i.test(fileName)
  ) {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/\0/g, "").trim();
  }

  throw new Error(`Unsupported file type: ${mimeType || fileName}`);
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

    // Enforce the user's plan quota server-side.
    const { data: planRow, error: planError } = await admin
      .from("user_plans")
      .select("plans ( monthly_document_limit, max_file_bytes )")
      .eq("user_id", userId)
      .maybeSingle();
    if (planError) throw planError;
    const plan = Array.isArray(planRow?.plans) ? planRow?.plans[0] : planRow?.plans;
    if (!plan) return json({ error: "No active plan found" }, 403);

    const periodMonth = new Date().toISOString().slice(0, 7);
    const { data: usageRow, error: usageError } = await admin
      .from("usage")
      .select("documents_ingested")
      .eq("user_id", userId)
      .eq("period_month", periodMonth)
      .maybeSingle();
    if (usageError) throw usageError;
    if ((usageRow?.documents_ingested ?? 0) >= plan.monthly_document_limit) {
      return json({ error: "Monthly document limit reached for your plan", code: "PLAN_LIMIT" }, 402);
    }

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
    const text = await extractText(bytes, doc.mime_type ?? "", doc.file_name ?? "");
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

    const { error: usageIncrementError } = await admin.rpc("increment_document_usage", {
      p_user_id: userId,
      p_month: periodMonth,
    });
    if (usageIncrementError) throw usageIncrementError;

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
