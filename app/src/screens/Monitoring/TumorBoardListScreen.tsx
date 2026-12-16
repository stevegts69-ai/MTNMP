import React, { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import { listTumorBoards, type BoardListItem, type BoardSegment } from "../../lib/tumorBoards";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useAuthStore } from "../../store/authStore";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<PatientsStackParamList, "TumorBoards">;

function statusLabel(status: BoardListItem["status"]): string {
  return status === "in_progress" ? "In progress" : status[0].toUpperCase() + status.slice(1);
}

function formatBoardTime(value: string): string {
  const date = new Date(value);
  return `${date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function rsvpLabel(rsvp: BoardListItem["myRsvp"]): string {
  if (rsvp === "accepted") return "Accepted";
  if (rsvp === "declined") return "Declined";
  if (rsvp === "invited") return "Invited";
  return "No response";
}

export default function TumorBoardListScreen({ navigation }: Props) {
  const profile = useAuthStore((state) => state.profile);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [segment, setSegment] = useState<BoardSegment>("upcoming");
  const [boards, setBoards] = useState<BoardListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBoards = useCallback(async (isRefresh = false) => {
    if (!profile?.institution_id || !profile.id) {
      setBoards([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setBoards(await listTumorBoards(profile.institution_id, profile.id, segment));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load tumor boards.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [profile?.id, profile?.institution_id, segment]);

  useFocusEffect(useCallback(() => {
    void loadBoards();
  }, [loadBoards]));

  const canSchedule = profile?.credential_verified && profile.is_active &&
    (profile.role === "physician" || profile.role === "admin");

  const renderBoard = ({ item }: { item: BoardListItem }) => {
    const statusColor = item.status === "completed"
      ? tokens.success
      : item.status === "cancelled"
        ? tokens.danger
        : item.status === "in_progress"
          ? tokens.info
          : tokens.textMuted;
    const isPastStart = segment === "upcoming" &&
      new Date(item.scheduled_at).getTime() < Date.now() &&
      item.status !== "completed";

    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => navigation.navigate("TumorBoardDetail", { boardId: item.id })}
        className="mb-3 rounded-lg border border-clinical-border-soft bg-clinical-card p-4"
      >
        <View className="flex-row items-start justify-between">
          <Text className="mr-3 flex-1 text-base font-semibold text-clinical-text-strongest">{item.title}</Text>
          <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: `${statusColor}20` }}>
            <Text className="text-xs font-semibold" style={{ color: statusColor }}>{statusLabel(item.status)}</Text>
          </View>
        </View>
        <Text className="mt-2 text-sm text-clinical-text-body">{formatBoardTime(item.scheduled_at)}</Text>
        <View className="mt-3 flex-row flex-wrap items-center">
          <Text className="mr-4 text-xs text-clinical-text-muted">{item.duration_minutes} min</Text>
          <Text className="mr-4 text-xs text-clinical-text-muted">{item.caseCount} {item.caseCount === 1 ? "case" : "cases"}</Text>
          <Text className="text-xs text-clinical-text-muted">My RSVP: {rsvpLabel(item.myRsvp)}</Text>
        </View>
        {isPastStart ? (
          <Text className="mt-2 text-xs font-medium text-clinical-warning">Start time has passed</Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View className="flex-1 bg-clinical-bg px-4 pt-4" style={{ paddingBottom: insets.bottom }}>
      <View className="mb-4 flex-row rounded-lg border border-clinical-border bg-clinical-surface p-1">
        {(["upcoming", "past"] as const).map((value) => {
          const selected = segment === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setSegment(value)}
              className={`flex-1 items-center rounded-md py-2.5 ${selected ? "bg-clinical-primary" : ""}`}
            >
              <Text className={selected ? "text-sm font-semibold text-clinical-primary-contrast" : "text-sm font-medium text-clinical-text-muted"}>
                {value === "upcoming" ? "Upcoming" : "Past"}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {canSchedule ? (
        <Pressable
          onPress={() => navigation.navigate("TumorBoardForm", {})}
          className="mb-3 items-center rounded-lg bg-clinical-primary py-3"
        >
          <Text className="font-semibold text-clinical-primary-contrast">Schedule</Text>
        </Pressable>
      ) : null}

      {error ? (
        <View className="mb-3 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
          <Text className="text-sm text-clinical-danger-text">{error}</Text>
        </View>
      ) : null}

      {loading ? (
        <View className="flex-1 items-center justify-center"><ThemedActivityIndicator /></View>
      ) : (
        <FlatList
          data={boards}
          keyExtractor={(item) => item.id}
          renderItem={renderBoard}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadBoards(true)}
              tintColor={tokens.primary}
              colors={[tokens.primary]}
              progressBackgroundColor={tokens.surface}
            />
          }
          contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center px-8 py-12">
              <Text className="text-center text-sm text-clinical-text-muted">
                {segment === "upcoming" ? "No upcoming boards." : "No past boards."}
              </Text>
              <Text className="mt-1 text-center text-sm text-clinical-text-muted">
                {segment === "upcoming" ? "Scheduled meetings will appear here." : "Completed and cancelled meetings will appear here."}
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}
