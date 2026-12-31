import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";

import { config } from "../src/config";
import { supabase } from "../src/lib/supabase";
import { currentWeekStart, remainingUploads } from "../src/lib/usage";

type DocumentRow = {
  id: string;
  title: string;
  created_at: string;
};

export default function Home() {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [plan, setPlan] = useState<"free" | "pro">("free");
  const [used, setUsed] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setError("Your session has expired. Please sign in again.");
      setLoading(false);
      setRefreshing(false);
      return;
    }
    const userId = userData.user.id;

    // profiles.plan and usage are read-only for the app.
    const [profileResult, usageResult, docsResult] = await Promise.all([
      supabase.from("profiles").select("plan").eq("id", userId).maybeSingle(),
      supabase
        .from("usage")
        .select("count")
        .eq("user_id", userId)
        .eq("week", currentWeekStart())
        .maybeSingle(),
      supabase
        .from("documents")
        .select("id, title, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
    ]);

    if (docsResult.error) {
      setError(docsResult.error.message);
    } else {
      setDocuments((docsResult.data ?? []) as DocumentRow[]);
    }
    if (profileResult.data?.plan === "pro") setPlan("pro");
    else setPlan("free");
    setUsed(usageResult.data?.count ?? 0);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load]),
  );

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const remaining = remainingUploads(plan, used);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load();
          }}
          tintColor="#A5B4FC"
        />
      }
    >
      <View style={styles.header}>
        <Text style={styles.title}>{config.appName}</Text>
        <Pressable onPress={signOut}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>

      <View style={styles.quota}>
        <Text style={styles.quotaLabel}>
          {plan === "pro" ? "Pro plan" : "Free plan · this week"}
        </Text>
        <Text style={styles.quotaValue}>
          {plan === "pro"
            ? "Unlimited uploads"
            : `${remaining} of ${config.freeWeeklyUploadLimit} uploads left`}
        </Text>
      </View>

      <Pressable style={styles.button} onPress={() => router.push("/upload")}>
        <Text style={styles.buttonText}>Upload notes</Text>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Text style={styles.sectionTitle}>Your notes</Text>
      {loading ? (
        <ActivityIndicator color="#A5B4FC" style={styles.spinner} />
      ) : documents.length === 0 ? (
        <Text style={styles.empty}>
          No notes yet. Paste text or pick a .txt or PDF file to get started.
        </Text>
      ) : (
        documents.map((doc) => (
          <View key={doc.id} style={styles.card}>
            <Text style={styles.docTitle}>{doc.title}</Text>
            <Text style={styles.docMeta}>
              Added {new Date(doc.created_at).toLocaleDateString()}
            </Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0F172A",
  },
  content: {
    padding: 24,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 24,
  },
  title: {
    color: "#F8FAFC",
    fontSize: 28,
    fontWeight: "700",
  },
  link: {
    color: "#A5B4FC",
    fontSize: 14,
  },
  quota: {
    backgroundColor: "#1E293B",
    borderRadius: 12,
    padding: 16,
  },
  quotaLabel: {
    color: "#94A3B8",
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  quotaValue: {
    color: "#F8FAFC",
    fontSize: 18,
    fontWeight: "600",
    marginTop: 6,
  },
  button: {
    backgroundColor: "#6366F1",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  sectionTitle: {
    color: "#E2E8F0",
    fontSize: 16,
    fontWeight: "600",
    marginTop: 12,
  },
  spinner: {
    marginTop: 16,
  },
  empty: {
    color: "#94A3B8",
    fontSize: 14,
    lineHeight: 20,
    marginTop: 8,
  },
  card: {
    backgroundColor: "#1E293B",
    borderRadius: 12,
    padding: 14,
  },
  docTitle: {
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "600",
  },
  docMeta: {
    color: "#94A3B8",
    fontSize: 12,
    marginTop: 4,
  },
  error: {
    color: "#FCA5A5",
    fontSize: 14,
  },
});
