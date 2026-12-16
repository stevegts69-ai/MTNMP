import React, { useCallback, useRef, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import ColleaguePickerModal from "../../components/ColleaguePickerModal";
import { logAudit } from "../../lib/audit";
import {
  changeTumorBoardStatus,
  getTumorBoard,
  inviteTumorBoardAttendees,
  removeTumorBoardAttendee,
  removeTumorBoardCase,
  setMyTumorBoardRsvp,
  type TumorBoardDetails,
  type TumorBoardCaseDetails,
} from "../../lib/tumorBoards";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useAuthStore } from "../../store/authStore";
import { useTheme } from "../../theme/useTheme";
import TumorBoardCaseModal from "./TumorBoardCaseModal";

type Props = NativeStackScreenProps<PatientsStackParamList, "TumorBoardDetail">;

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function statusText(status: TumorBoardDetails["status"]): string {
  return status === "in_progress" ? "In progress" : status[0].toUpperCase() + status.slice(1);
}

export default function TumorBoardDetailScreen({ route, navigation }: Props) {
  const { boardId } = route.params;
  const profile = useAuthStore((state) => state.profile);
  const insets = useSafeAreaInsets();
  const { tokens } = useTheme();
  const [board, setBoard] = useState<TumorBoardDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [caseModalVisible, setCaseModalVisible] = useState(false);
  const [editingCase, setEditingCase] = useState<TumorBoardCaseDetails | null>(null);
  const [outcomeOnly, setOutcomeOnly] = useState(false);
  const [invitePickerVisible, setInvitePickerVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const viewLoggedFor = useRef<string | null>(null);

  const loadBoard = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const loaded = await getTumorBoard(boardId);
      setBoard(loaded);
      if (profile && viewLoggedFor.current !== boardId) {
        viewLoggedFor.current = boardId;
        await logAudit({
          userId: profile.id,
          institutionId: profile.institution_id,
          action: "view",
          tableName: "tumor_boards",
          recordId: boardId,
        });
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load this board.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [boardId, profile]);

  useFocusEffect(useCallback(() => {
    void loadBoard();
  }, [loadBoard]));

  const isManager = Boolean(board && profile?.credential_verified && profile.is_active &&
    (profile.role === "physician" || profile.role === "admin") &&
    (profile.role === "admin" || board.created_by === profile.id));
  const boardActive = board?.status === "scheduled" || board?.status === "in_progress";
  const myRsvp = board?.attendees.find((attendee) => attendee.user_id === profile?.id)?.rsvp ?? null;
  const acceptedCount = board?.attendees.filter((attendee) => attendee.rsvp === "accepted").length ?? 0;
  const declinedCount = board?.attendees.filter((attendee) => attendee.rsvp === "declined").length ?? 0;
  const invitedCount = board?.attendees.filter((attendee) => attendee.rsvp === "invited").length ?? 0;

  const openCaseEditor = (item: TumorBoardCaseDetails | null, onlyOutcome = false) => {
    setEditingCase(item);
    setOutcomeOnly(onlyOutcome);
    setCaseModalVisible(true);
  };

  const handleStatus = async (nextStatus: "in_progress" | "completed" | "cancelled") => {
    if (!board || !profile) return;
    const applyChange = async () => {
      setBusy(true);
      setError(null);
      try {
        await changeTumorBoardStatus(board.id, board.status, nextStatus);
        await logAudit({
          userId: profile.id,
          institutionId: profile.institution_id,
          action: "update",
          tableName: "tumor_boards",
          recordId: board.id,
        });
        await loadBoard(true);
      } catch (statusError) {
        setError(statusError instanceof Error ? statusError.message : "Unable to change this board's status.");
      } finally {
        setBusy(false);
      }
    };
    if (nextStatus === "cancelled") {
      Alert.alert("Cancel this board?", "Attendees will see that this board was cancelled.", [
        { text: "Keep board", style: "cancel" },
        { text: "Cancel board", style: "destructive", onPress: () => void applyChange() },
      ]);
    } else {
      await applyChange();
    }
  };

  const handleRsvp = async (rsvp: "accepted" | "declined") => {
    if (!profile || !board) return;
    setBusy(true);
    setError(null);
    try {
      await setMyTumorBoardRsvp(profile, board.id, rsvp);
      await loadBoard(true);
    } catch (rsvpError) {
      setError(rsvpError instanceof Error ? rsvpError.message : "Unable to save your response.");
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async (userIds: string[]) => {
    if (!profile || !board) return;
    setInvitePickerVisible(false);
    setBusy(true);
    setError(null);
    try {
      await inviteTumorBoardAttendees(profile, board.id, userIds);
      await Promise.all(userIds.map(() => logAudit({
        userId: profile.id,
        institutionId: profile.institution_id,
        action: "create",
        tableName: "tumor_board_attendees",
        recordId: board.id,
      })));
      await loadBoard(true);
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "Unable to invite colleagues.");
    } finally {
      setBusy(false);
    }
  };

  const confirmRemoveAttendee = (userId: string) => {
    if (!board || !profile) return;
    Alert.alert("Remove attendee?", "This person will be removed from the board.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          void removeTumorBoardAttendee(board.id, userId).then(async () => {
            await logAudit({
              userId: profile.id,
              institutionId: profile.institution_id,
              action: "delete",
              tableName: "tumor_board_attendees",
              recordId: board.id,
            });
            await loadBoard(true);
          }).catch((removeError: unknown) => {
            setError(removeError instanceof Error ? removeError.message : "Unable to remove this attendee.");
          }).finally(() => setBusy(false));
        },
      },
    ]);
  };

  const confirmRemoveCase = (item: TumorBoardCaseDetails) => {
    if (!profile) return;
    Alert.alert("Remove case?", "This case will be removed from the board.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          void removeTumorBoardCase(item.id).then(async () => {
            await logAudit({
              userId: profile.id,
              institutionId: profile.institution_id,
              action: "delete",
              tableName: "tumor_board_cases",
              recordId: item.id,
            });
            await loadBoard(true);
          }).catch((removeError: unknown) => {
            setError(removeError instanceof Error ? removeError.message : "Unable to remove this case.");
          }).finally(() => setBusy(false));
        },
      },
    ]);
  };

  if (loading) {
    return <View className="flex-1 items-center justify-center bg-clinical-bg"><ThemedActivityIndicator /></View>;
  }

  if (!board) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg px-6">
        <Text className="text-center text-sm text-clinical-danger">{error ?? "This board is unavailable."}</Text>
        <Pressable onPress={() => void loadBoard()} className="mt-4 rounded-lg bg-clinical-primary px-5 py-3">
          <Text className="font-semibold text-clinical-primary-contrast">Try again</Text>
        </Pressable>
      </View>
    );
  }

  const statusColor = board.status === "completed"
    ? tokens.success
    : board.status === "cancelled"
      ? tokens.danger
      : board.status === "in_progress"
        ? tokens.info
        : tokens.textMuted;

  return (
    <View className="flex-1 bg-clinical-bg" style={{ paddingBottom: insets.bottom }}>
      <ScrollView
        className="flex-1 px-4 pt-4"
        contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadBoard(true)}
            tintColor={tokens.primary}
            colors={[tokens.primary]}
            progressBackgroundColor={tokens.surface}
          />
        }
      >
        <View className="mb-5 border-b border-clinical-border-soft pb-5">
          <View className="flex-row items-start justify-between">
            <Text className="mr-3 flex-1 text-xl font-semibold text-clinical-text-strongest">{board.title}</Text>
            <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: `${statusColor}20` }}>
              <Text className="text-xs font-semibold" style={{ color: statusColor }}>{statusText(board.status)}</Text>
            </View>
          </View>
          <Text className="mt-3 text-sm text-clinical-text-body">{formatDate(board.scheduled_at)}</Text>
          <Text className="mt-1 text-sm text-clinical-text-body">{formatTime(board.scheduled_at)} · {board.duration_minutes} min</Text>
          <Text className="mt-2 text-xs text-clinical-text-muted">Scheduled by {board.createdBy?.full_name ?? "Institution staff"}</Text>
          {isManager && boardActive ? (
            <Pressable onPress={() => navigation.navigate("TumorBoardForm", { boardId: board.id })} className="mt-3 self-start rounded-lg border border-clinical-border-strong px-3 py-2">
              <Text className="text-sm font-medium text-clinical-primary">Edit board</Text>
            </Pressable>
          ) : null}
        </View>

        {board.agenda ? (
          <View className="mb-5">
            <Text className="mb-2 text-sm font-semibold text-clinical-text-strongest">Agenda</Text>
            <Text className="text-sm leading-5 text-clinical-text-body">{board.agenda}</Text>
          </View>
        ) : null}

        {error ? (
          <View className="mb-4 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
            <Text className="text-sm text-clinical-danger-text">{error}</Text>
          </View>
        ) : null}

        <View className="mb-5">
          <View className="mb-3 flex-row items-center justify-between">
            <Text className="text-base font-semibold text-clinical-text-strongest">Cases ({board.cases.length})</Text>
            {isManager && boardActive ? (
              <Pressable onPress={() => openCaseEditor(null)} className="flex-row items-center rounded-lg bg-clinical-primary px-3 py-2">
                <Ionicons name="add" size={17} color={tokens.primaryContrast} />
                <Text className="ml-1 text-sm font-semibold text-clinical-primary-contrast">Add case</Text>
              </Pressable>
            ) : null}
          </View>
          {board.cases.length === 0 ? (
            <Text className="py-3 text-sm text-clinical-text-muted">No cases have been added to this board.</Text>
          ) : board.cases.map((item) => (
            <View key={item.id} className="mb-3 border-b border-clinical-border-soft pb-4">
              <Pressable onPress={() => item.patient && navigation.navigate("PatientDetail", { patientId: item.patient.id })}>
                <Text className="text-sm font-semibold text-clinical-primary">
                  {item.patient ? `${item.patient.full_name} · ${item.patient.mrn}` : "Patient record unavailable"}
                </Text>
              </Pressable>
              {item.question_for_board ? (
                <Text className="mt-2 text-sm leading-5 text-clinical-text-body">{item.question_for_board}</Text>
              ) : null}
              {item.presenter ? <Text className="mt-2 text-xs text-clinical-text-muted">Presenter: {item.presenter.full_name}</Text> : null}
              <Text className="mt-3 text-xs font-semibold text-clinical-text-secondary">Board notes (recorded by your team)</Text>
              <Text className="mt-1 text-sm leading-5 text-clinical-text-body">{item.outcome_note || "No notes recorded."}</Text>
              {item.patient ? (
                <Pressable onPress={() => navigation.navigate("TumorBoardReport", { patientId: item.patient!.id })} className="mt-2 self-start py-1">
                  <Text className="text-xs font-medium text-clinical-primary">Open report</Text>
                </Pressable>
              ) : null}
              {isManager && board.status !== "cancelled" ? (
                <View className="mt-2 flex-row">
                  {board.status === "completed" ? (
                    <Pressable onPress={() => openCaseEditor(item, true)} className="mr-4 py-1">
                      <Text className="text-xs font-medium text-clinical-primary">Edit board notes</Text>
                    </Pressable>
                  ) : (
                    <Pressable onPress={() => openCaseEditor(item)} className="mr-4 py-1">
                      <Text className="text-xs font-medium text-clinical-primary">Edit case</Text>
                    </Pressable>
                  )}
                  {boardActive ? (
                    <Pressable onPress={() => confirmRemoveCase(item)} className="py-1">
                      <Text className="text-xs font-medium text-clinical-danger">Remove</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          ))}
        </View>

        <View className="mb-5">
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="text-base font-semibold text-clinical-text-strongest">Attendees</Text>
            {isManager ? (
              <Pressable onPress={() => setInvitePickerVisible(true)} className="px-2 py-1">
                <Text className="text-sm font-medium text-clinical-primary">Invite</Text>
              </Pressable>
            ) : null}
          </View>
          <Text className="mb-3 text-xs text-clinical-text-muted">{acceptedCount} accepted · {declinedCount} declined · {invitedCount} invited</Text>
          {board.attendees.length === 0 ? (
            <Text className="py-2 text-sm text-clinical-text-muted">No attendees yet.</Text>
          ) : board.attendees.map((attendee) => (
            <View key={attendee.user_id} className="mb-2 flex-row items-center border-b border-clinical-border-soft py-2">
              <View className="flex-1">
                <Text className="text-sm text-clinical-text-strong">{attendee.profile?.full_name ?? "Institution staff"}</Text>
              </View>
              <View className="rounded-full bg-clinical-surface-alt px-2.5 py-1">
                <Text className="text-xs text-clinical-text-muted">{attendee.rsvp[0].toUpperCase() + attendee.rsvp.slice(1)}</Text>
              </View>
              {isManager ? (
                <Pressable onPress={() => confirmRemoveAttendee(attendee.user_id)} className="ml-3 p-1" accessibilityRole="button" accessibilityLabel="Remove attendee">
                  <Ionicons name="close-circle-outline" size={20} color={tokens.danger} />
                </Pressable>
              ) : null}
            </View>
          ))}
          {boardActive ? (
            <View className="mt-3 flex-row">
              <Pressable disabled={busy} onPress={() => void handleRsvp("accepted")} className={`mr-2 flex-1 items-center rounded-lg border py-3 ${myRsvp === "accepted" ? "border-clinical-primary bg-clinical-primary" : "border-clinical-border-strong bg-clinical-card"}`}>
                <Text className={myRsvp === "accepted" ? "text-sm font-semibold text-clinical-primary-contrast" : "text-sm font-medium text-clinical-text-body"}>Accept</Text>
              </Pressable>
              <Pressable disabled={busy} onPress={() => void handleRsvp("declined")} className={`flex-1 items-center rounded-lg border py-3 ${myRsvp === "declined" ? "border-clinical-primary bg-clinical-primary" : "border-clinical-border-strong bg-clinical-card"}`}>
                <Text className={myRsvp === "declined" ? "text-sm font-semibold text-clinical-primary-contrast" : "text-sm font-medium text-clinical-text-body"}>Decline</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {isManager && board.status === "scheduled" ? (
          <Pressable disabled={busy} onPress={() => void handleStatus("in_progress")} className="mb-2 items-center rounded-lg bg-clinical-primary py-3">
            <Text className="font-semibold text-clinical-primary-contrast">Start</Text>
          </Pressable>
        ) : null}
        {isManager && board.status === "in_progress" ? (
          <Pressable disabled={busy} onPress={() => void handleStatus("completed")} className="mb-2 items-center rounded-lg bg-clinical-primary py-3">
            <Text className="font-semibold text-clinical-primary-contrast">Complete</Text>
          </Pressable>
        ) : null}
        {isManager && boardActive ? (
          <Pressable disabled={busy} onPress={() => void handleStatus("cancelled")} className="mb-4 items-center rounded-lg border border-clinical-danger-border py-3">
            <Text className="font-semibold text-clinical-danger">Cancel board</Text>
          </Pressable>
        ) : null}
        <Pressable disabled className="mb-4 items-center rounded-lg border border-clinical-border-strong bg-clinical-surface-alt py-3">
          <Text className="font-medium text-clinical-text-muted">Join (coming soon)</Text>
        </Pressable>
        <Pressable disabled={refreshing} onPress={() => void loadBoard(true)} className="mb-2 items-center py-2">
          <Text className="text-sm font-medium text-clinical-primary">{refreshing ? "Refreshing…" : "Refresh"}</Text>
        </Pressable>
      </ScrollView>

      <TumorBoardCaseModal
        visible={caseModalVisible}
        boardId={board.id}
        existingCase={editingCase}
        outcomeOnly={outcomeOnly}
        defaultSortOrder={board.cases.length}
        onCancel={() => setCaseModalVisible(false)}
        onSaved={() => { setCaseModalVisible(false); void loadBoard(true); }}
      />
      <ColleaguePickerModal
        visible={invitePickerVisible}
        title="Invite colleagues"
        excludedIds={board.attendees.map((attendee) => attendee.user_id)}
        onCancel={() => setInvitePickerVisible(false)}
        onConfirm={(ids) => void handleInvite(ids)}
      />
    </View>
  );
}
