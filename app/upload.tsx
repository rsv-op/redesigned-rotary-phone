import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";

import { config } from "../src/config";
import { supabase } from "../src/lib/supabase";

function randomUuid(): string {
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Characters, not UTF-16 units, to match the server-side cap.
function capText(raw: string): { text: string; truncated: boolean } {
  const chars = Array.from(raw.replace(/\r\n/g, "\n").trim());
  return {
    text: chars.slice(0, config.maxTextChars).join(""),
    truncated: chars.length > config.maxTextChars,
  };
}

async function currentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Your session has expired. Please sign in again.");
  return data.user.id;
}

async function readPdfText(path: string): Promise<{ text: string; truncated: boolean }> {
  const { data, error } = await supabase.functions.invoke("ingest", { body: { path } });
  if (error) {
    const context = (error as { context?: Response }).context;
    let message: string | null = null;
    if (context) {
      try {
        const body = (await context.json()) as { error?: string };
        message = body.error ?? null;
      } catch {
        // Not JSON; fall back to the generic error below.
      }
    }
    throw new Error(message ?? error.message);
  }
  const result = data as { text?: string; truncated?: boolean; error?: string } | null;
  if (!result || result.error || typeof result.text !== "string") {
    throw new Error(result?.error ?? "Could not read this PDF.");
  }
  return { text: result.text, truncated: result.truncated === true };
}

export default function Upload() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function saveDocument(docTitle: string, rawText: string) {
    const { text, truncated } = capText(rawText);
    if (!text) throw new Error("There is no text to save.");

    const userId = await currentUserId();
    const { error: insertError } = await supabase
      .from("documents")
      .insert({ user_id: userId, title: docTitle, text });
    if (insertError) throw insertError;

    if (truncated) {
      setStatus(`Saved. Only the first ${config.maxTextChars.toLocaleString()} characters were kept.`);
    } else {
      setStatus("Saved to your notes.");
    }
    setTimeout(() => router.replace("/home"), truncated ? 1500 : 600);
  }

  async function savePasted() {
    setError(null);
    setStatus(null);
    if (!pasted.trim()) {
      setError("Paste some text first.");
      return;
    }
    setBusy(true);
    try {
      await saveDocument(title.trim() || "Pasted notes", pasted);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your notes.");
    } finally {
      setBusy(false);
    }
  }

  async function pickFile() {
    setError(null);
    setStatus(null);

    const result = await DocumentPicker.getDocumentAsync({
      type: ["application/pdf", "text/plain"],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled) return;

    const picked = result.assets[0];
    const lower = picked.name.toLowerCase();
    const isPdf = lower.endsWith(".pdf") || picked.mimeType === "application/pdf";
    const isTxt = lower.endsWith(".txt") || picked.mimeType === "text/plain";
    if (!isPdf && !isTxt) {
      setError("Choose a PDF or .txt file.");
      return;
    }
    if (picked.size != null && picked.size > config.maxUploadBytes) {
      setError("That file is larger than 10 MB.");
      return;
    }

    const baseName = picked.name.replace(/\.(pdf|txt)$/i, "");
    setBusy(true);
    try {
      const docTitle = title.trim() || baseName || "Untitled notes";

      if (isTxt) {
        const text = await new File(picked.uri).text();
        await saveDocument(docTitle, text);
        return;
      }

      // PDF: upload to the user's Storage folder, then ask ingest for the text.
      const userId = await currentUserId();
      const bytes = await new File(picked.uri).bytes();
      if (bytes.byteLength > config.maxUploadBytes) {
        throw new Error("That file is larger than 10 MB.");
      }

      setStatus("Uploading…");
      const path = `${userId}/${randomUuid()}.pdf`;
      const { error: uploadError } = await supabase.storage
        .from("documents")
        .upload(path, bytes, { contentType: "application/pdf", upsert: false });
      if (uploadError) throw uploadError;

      setStatus("Reading PDF…");
      const { text } = await readPdfText(path);
      await saveDocument(docTitle, text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read this file.");
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Upload notes</Text>
      <Text style={styles.subtitle}>
        Paste text, or choose a .txt or PDF file up to 10 MB. Only the first 24,000 characters are kept.
      </Text>

      <Text style={styles.label}>Title (optional)</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        placeholder="e.g. Cardiac cycle lecture"
        placeholderTextColor="#64748B"
        editable={!busy}
      />

      <Text style={styles.label}>Paste text</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        value={pasted}
        onChangeText={setPasted}
        placeholder="Paste your notes here"
        placeholderTextColor="#64748B"
        multiline
        textAlignVertical="top"
        editable={!busy}
      />
      <Pressable
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={savePasted}
        disabled={busy}
      >
        <Text style={styles.buttonText}>Save pasted text</Text>
      </Pressable>

      <Text style={styles.or}>or</Text>

      <Pressable
        style={[styles.buttonSecondary, busy && styles.buttonDisabled]}
        onPress={pickFile}
        disabled={busy}
      >
        {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.buttonText}>Choose .txt or PDF</Text>}
      </Pressable>

      {status ? <Text style={styles.status}>{status}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.footer}>
        <Pressable onPress={() => router.replace("/home")} disabled={busy}>
          <Text style={styles.backText}>Back to notes</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 24,
    backgroundColor: "#0F172A",
    gap: 10,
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
  label: {
    color: "#CBD5E1",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 4,
  },
  input: {
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 10,
    color: "#F8FAFC",
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  multiline: {
    minHeight: 160,
  },
  button: {
    backgroundColor: "#6366F1",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonSecondary: {
    backgroundColor: "#334155",
    borderRadius: 10,
    paddingVertical: 14,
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
  or: {
    color: "#94A3B8",
    textAlign: "center",
    marginVertical: 4,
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
  footer: {
    marginTop: 16,
  },
  backText: {
    color: "#94A3B8",
    fontSize: 14,
  },
});
