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

import { supabase } from "../src/lib/supabase";

type DocumentRow = {
  id: string;
  title: string;
  file_name: string;
  status: "uploaded" | "processing" | "ready" | "failed";
  chunk_count: number;
  error: string | null;
  created_at: string;
};

type PlanRow = {
  plan_id: string;
  plans: { name: string; monthly_document_limit: number } | null;
};

type UsageRow = { documents_ingested: number } | null;

export default function Home() {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [planName, setPlanName] = useState("Free");
  const [used, setUsed] = useState(0);
  const [limit, setLimit] = useState(10);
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
    const month = new Date().toISOString().slice(0, 7);

    // plan and usage are read-only views for the client
    const [docsResult, planResult, usageResult] = await Promise.all([
      supabase
        .from("documents")
        .select("id, title, file_name, status, chunk_count, error, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("user_plans")
        .select("plan_id, plans ( name, monthly_document_limit )")
        .eq("user_id", userId)
        .maybeSingle(),
      supabase
        .from("usage")
        .select("documents_ingested")
        .eq("user_id", userId)
        .eq("period_month", month)
        .maybeSingle(),
    ]);

    if (docsResult.error) {
      setError(docsResult.error.message);
    } else {
      setDocuments((docsResult.data ?? []) as DocumentRow[]);
    }

    const plan = planResult.data as PlanRow | null;
    if (plan?.plans) {
      setPlanName(plan.plans.name);
      setLimit(plan.plans.monthly_document_limit);
    }
    setUsed(((usageResult.data as UsageRow)?.documents_ingested) ?? 0);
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
        <Text style={styles.title}>StudyForge</Text>
        <Pressable onPress={signOut}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>

      <View style={styles.quota}>
        <Text style={styles.quotaLabel}>{planName} plan · this month</Text>
        <Text style={styles.quotaValue}>{used} / {limit} documents ingested</Text>
      </View>

      <Pressable style={styles.button} onPress={() => router.push("/upload")}>
        <Text style={styles.buttonText}>Upload document</Text>
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Text style={styles.sectionTitle}>Your documents</Text>
      {loading ? (
        <ActivityIndicator color="#A5B4FC" style={styles.spinner} />
      ) : documents.length === 0 ? (
        <Text style={styles.empty}>No documents yet. Upload a PDF, TXT, or Markdown file to get started.</Text>
      ) : (
        documents.map((doc) => (
          <View key={doc.id} style={styles.card}>
            <Text style={styles.docTitle}>{doc.title}</Text>
            <Text style={styles.docMeta}>
              {doc.file_name} · {doc.status}
              {doc.status === "ready" ? ` · ${doc.chunk_count} chunks` : ""}
            </Text>
            {doc.error ? <Text style={styles.docError}>{doc.error}</Text> : null}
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
  docError: {
    color: "#FCA5A5",
    fontSize: 12,
    marginTop: 6,
  },
  error: {
    color: "#FCA5A5",
    fontSize: 14,
  },
});
