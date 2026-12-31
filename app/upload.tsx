import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";

import { config } from "../src/config";
import { supabase } from "../src/lib/supabase";

type Stage = "idle" | "uploading" | "ingesting";

function randomObjectId(): string {
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normalizeMime(mimeType: string | null | undefined, name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "text/markdown";
  if (lower.endsWith(".txt")) return "text/plain";
  return mimeType || "application/octet-stream";
}

async function invokeIngest(documentId: string): Promise<number> {
  const { data, error } = await supabase.functions.invoke("ingest", {
    body: { documentId },
  });

  if (error) {
    const context = (error as { context?: Response }).context;
    let message: string | null = null;
    if (context) {
      try {
        const body = (await context.json()) as { error?: string };
        message = body.error ?? null;
      } catch {
        // Error response was not JSON; fall back to the Supabase error below.
      }
    }
    throw new Error(message ?? error.message);
  }

  const result = data as { error?: string; chunkCount?: number } | null;
  if (!result || result.error) {
    throw new Error(result?.error ?? "Ingestion failed.");
  }
  return result.chunkCount ?? 0;
}

export default function Upload() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("idle");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chunks, setChunks] = useState<number | null>(null);
  const [failedDocumentId, setFailedDocumentId] = useState<string | null>(null);

  async function ingestExisting(documentId: string) {
    setStage("ingesting");
    setError(null);
    setStatus("Processing document...");
    try {
      const count = await invokeIngest(documentId);
      setChunks(count);
      setFailedDocumentId(null);
      setStatus(`Document ready — ${count} chunk${count === 1 ? "" : "s"} indexed.`);
    } catch (err) {
      setFailedDocumentId(documentId);
      setError(err instanceof Error ? err.message : "Ingestion failed.");
      setStatus(null);
    } finally {
      setStage("idle");
    }
  }

  async function pickAndUpload() {
    setError(null);
    setStatus(null);
    setChunks(null);
    setFailedDocumentId(null);

    const result = await DocumentPicker.getDocumentAsync({
      type: ["application/pdf", "text/plain", "text/markdown", "*/*"],
      copyToCacheDirectory: true,
      multiple: false,
    });

    if (result.canceled) return;
    const picked = result.assets[0];
    const mimeType = normalizeMime(picked.mimeType, picked.name);

    if (!config.allowedMimeTypes.includes(mimeType as (typeof config.allowedMimeTypes)[number])) {
      setError("Unsupported file type. Please choose a PDF, TXT, or Markdown file.");
      return;
    }
    if (picked.size != null && picked.size > config.maxUploadBytes) {
      setError("File is too large. The maximum size is 10 MB.");
      return;
    }

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("Your session has expired. Please sign in again.");

      setStage("uploading");
      setStatus("Reading file...");
      const bytes = await new File(picked.uri).bytes();
      if (bytes.byteLength > config.maxUploadBytes) {
        throw new Error("File is too large. The maximum size is 10 MB.");
      }

      const safeName = picked.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `${userData.user.id}/${randomObjectId()}/${safeName}`;

      setStatus("Uploading...");
      const { error: uploadError } = await supabase.storage
        .from("documents")
        .upload(storagePath, bytes, { contentType: mimeType, upsert: false });
      if (uploadError) throw uploadError;

      setStatus("Saving document...");
      const { data: doc, error: insertError } = await supabase
        .from("documents")
        .insert({
          user_id: userData.user.id,
          title: picked.name.replace(/\.[^.]+$/, ""),
          file_name: picked.name,
          mime_type: mimeType,
          byte_size: bytes.byteLength,
          storage_path: storagePath,
        })
        .select("id")
        .single();

      if (insertError || !doc) {
        await supabase.storage.from("documents").remove([storagePath]);
        throw insertError ?? new Error("Could not save document metadata.");
      }

      await ingestExisting(doc.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setStatus(null);
      setStage("idle");
    }
  }

  const busy = stage !== "idle";

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Upload study material</Text>
      <Text style={styles.subtitle}>
        PDF, TXT, or Markdown up to 10 MB. Your file is stored privately and indexed for study.
      </Text>

      <Pressable style={[styles.button, busy && styles.buttonDisabled]} onPress={pickAndUpload} disabled={busy}>
        {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Choose document</Text>}
      </Pressable>

      {status ? <Text style={styles.status}>{status}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {chunks !== null ? (
        <View style={styles.success}>
          <Text style={styles.successText}>Ingestion complete — {chunks} chunks ready.</Text>
        </View>
      ) : null}
      {failedDocumentId ? (
        <Pressable style={styles.retry} onPress={() => ingestExisting(failedDocumentId)} disabled={busy}>
          <Text style={styles.retryText}>Retry ingestion</Text>
        </Pressable>
      ) : null}

      <Pressable style={styles.back} onPress={() => router.replace("/home")}>
        <Text style={styles.backText}>Back to library</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 24,
    backgroundColor: "#0F172A",
    gap: 12,
  },
  title: {
    color: "#F8FAFC",
    fontSize: 28,
    fontWeight: "700",
    marginTop: 24,
  },
  subtitle: {
    color: "#94A3B8",
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  button: {
    backgroundColor: "#6366F1",
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: "center",
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  status: {
    color: "#CBD5E1",
    fontSize: 14,
  },
  error: {
    color: "#FCA5A5",
    fontSize: 14,
    lineHeight: 20,
  },
  success: {
    backgroundColor: "#14532D",
    borderRadius: 10,
    padding: 12,
  },
  successText: {
    color: "#DCFCE7",
    fontSize: 14,
  },
  retry: {
    alignSelf: "flex-start",
    paddingVertical: 8,
  },
  retryText: {
    color: "#A5B4FC",
    fontSize: 14,
    fontWeight: "600",
  },
  back: {
    alignSelf: "flex-start",
    marginTop: 24,
  },
  backText: {
    color: "#94A3B8",
    fontSize: 14,
  },
});
