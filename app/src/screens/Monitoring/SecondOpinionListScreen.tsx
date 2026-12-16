import React, { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import {
  isClinicalRole,
  listSecondOpinions,
  roleLabel,
  statusLabel,
  type SecondOpinionListItem,
  type SecondOpinionView,
} from "../../lib/secondOpinions";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useAuthStore } from "../../store/authStore";
import type { SecondOpinionStatus, SecondOpinionUrgency } from "../../types";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<PatientsStackParamList, "SecondOpinions">;

const SEGMENTS: { value: SecondOpinionView; label: string }[] = [
  { value: "open", label: "Open for me" },
  { value: "mine", label: "My requests" },
  { value: "assigned", label: "Assigned to me" },
];

function relativeTime(value: string): string {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function urgencyStyle(urgency: SecondOpinionUrgency, tokens: ReturnType<typeof useTheme>["tokens"]) {
  if (urgency === "urgent") {
    return { backgroundColor: tokens.dangerSurface, borderColor: tokens.dangerBorder, color: tokens.dangerText };
  }
  if (urgency === "priority") {
    return { backgroundColor: tokens.warningSurface, borderColor: tokens.warningBorder, color: tokens.warningText };
  }
  return { backgroundColor: tokens.infoSurface, borderColor: tokens.infoBorder, color: tokens.infoText };
}

function statusStyle(status: SecondOpinionStatus, tokens: ReturnType<typeof useTheme>["tokens"]) {
  if (status === "answered" || status === "closed") {
    return { backgroundColor: tokens.successSurface, borderColor: tokens.successBorder, color: tokens.successText };
  }
  if (status === "claimed") {
    return { backgroundColor: tokens.warningSurface, borderColor: tokens.warningBorder, color: tokens.warningText };
  }
  if (status === "cancelled") {
    return { backgroundColor: tokens.dangerSurface, borderColor: tokens.dangerBorder, color: tokens.dangerText };
  }
  return { backgroundColor: tokens.infoSurface, borderColor: tokens.infoBorder, color: tokens.infoText };
}

export default function SecondOpinionListScreen({ navigation }: Props) {
  const profile = useAuthStore((state) => state.profile);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const isAdmin = profile?.role === "admin";
  const [segment, setSegment] = useState<SecondOpinionView>("open");
  const [requests, setRequests] = useState<SecondOpinionListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRequests = useCallback(async (refresh = false) => {
    if (!profile) {
      setRequests([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setRequests(await listSecondOpinions(profile, isAdmin ? "all" : segment));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdmin, profile, segment]);

  useFocusEffect(useCallback(() => {
    void loadRequests();
  }, [loadRequests]));

  const canCreate = Boolean(
    profile?.credential_verified && profile.is_active && isClinicalRole(profile.role)
  );

  const renderRequest = ({ item }: { item: SecondOpinionListItem }) => {
    const urgency = urgencyStyle(item.urgency, tokens);
    const status = statusStyle(item.status, tokens);
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => navigation.navigate("SecondOpinionDetail", { requestId: item.id })}
        className="mb-3 rounded-xl border border-clinical-border-soft bg-clinical-card p-4"
      >
        <View className="flex-row items-start justify-between">
          <Text numberOfLines={2} className="mr-3 flex-1 text-base font-semibold text-clinical-text-strongest">
            {item.subject}
          </Text>
          <View className="flex-row">
            <View className="mr-1 rounded-full border px-2 py-1" style={{ backgroundColor: urgency.backgroundColor, borderColor: urgency.borderColor }}>
              <Text className="text-xs font-semibold capitalize" style={{ color: urgency.color }}>{item.urgency}</Text>
            </View>
            <View className="rounded-full border px-2 py-1" style={{ backgroundColor: status.backgroundColor, borderColor: status.borderColor }}>
              <Text className="text-xs font-semibold" style={{ color: status.color }}>{statusLabel(item.status)}</Text>
            </View>
          </View>
        </View>
        <Text className="mt-2 text-sm text-clinical-text-body">
          {item.patient?.full_name ?? "Patient unavailable"}
          {item.patient?.mrn ? ` · ${item.patient.mrn}` : ""}
        </Text>
        <View className="mt-2 flex-row flex-wrap items-center">
          <Text className="mr-3 text-xs text-clinical-text-muted">{relativeTime(item.created_at)}</Text>
          <Text className="mr-3 text-xs text-clinical-text-muted">{roleLabel(item.target_role)}</Text>
          {item.assignee ? (
            <Text className="text-xs text-clinical-text-muted">Assigned to {item.assignee.full_name}</Text>
          ) : null}
        </View>
      </Pressable>
    );
  };

  return (
    <View className="flex-1 bg-clinical-bg px-4 pt-4" style={{ paddingBottom: insets.bottom }}>
      {!isAdmin ? (
        <View className="mb-4 flex-row rounded-lg border border-clinical-border bg-clinical-surface p-1">
          {SEGMENTS.map((option) => {
            const selected = segment === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setSegment(option.value)}
                className={`flex-1 items-center rounded-md px-1 py-2.5 ${selected ? "bg-clinical-primary" : ""}`}
              >
                <Text className={selected ? "text-center text-xs font-semibold text-clinical-primary-contrast" : "text-center text-xs font-medium text-clinical-text-muted"}>
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Text className="mb-4 text-base font-semibold text-clinical-text-strongest">All requests</Text>
      )}

      {canCreate ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate("SecondOpinionNew")}
          className="mb-3 items-center rounded-lg bg-clinical-primary py-3"
        >
          <Text className="font-semibold text-clinical-primary-contrast">New request</Text>
        </Pressable>
      ) : null}

      {error ? (
        <View className="mb-3 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
          <Text className="text-sm text-clinical-danger-text">{error}</Text>
        </View>
      ) : null}

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ThemedActivityIndicator />
        </View>
      ) : (
        <FlatList
          data={requests}
          keyExtractor={(item) => item.id}
          renderItem={renderRequest}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadRequests(true)}
              tintColor={tokens.primary}
              colors={[tokens.primary]}
              progressBackgroundColor={tokens.surface}
            />
          }
          contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center px-8 py-12">
              <Text className="text-center text-sm text-clinical-text-muted">No requests in this view.</Text>
              <Text className="mt-1 text-center text-sm text-clinical-text-muted">New requests will appear here.</Text>
            </View>
          }
        />
      )}
    </View>
  );
}
