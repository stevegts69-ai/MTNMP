import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "../../components/AppTextInput";
import ColleaguePickerModal from "../../components/ColleaguePickerModal";
import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import { logAudit } from "../../lib/audit";
import {
  createTumorBoard,
  getTumorBoard,
  inviteTumorBoardAttendees,
  updateTumorBoard,
  type BoardFields,
} from "../../lib/tumorBoards";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useAuthStore } from "../../store/authStore";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<PatientsStackParamList, "TumorBoardForm">;

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240] as const;
type PickerMode = "date" | "time";

function formatDate(value: Date): string {
  return value.toLocaleDateString(undefined, { weekday: "short", month: "long", day: "numeric", year: "numeric" });
}

function formatTime(value: Date): string {
  return value.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export default function TumorBoardFormScreen({ route, navigation }: Props) {
  const boardId = route.params?.boardId;
  const profile = useAuthStore((state) => state.profile);
  const { isDark, tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState("");
  const [agenda, setAgenda] = useState("");
  const [scheduledAt, setScheduledAt] = useState(() => new Date(Date.now() + 60 * 60 * 1000));
  const [duration, setDuration] = useState<number>(60);
  const [pickerMode, setPickerMode] = useState<PickerMode | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [invitePickerVisible, setInvitePickerVisible] = useState(false);
  const [selectedInvites, setSelectedInvites] = useState<string[]>([]);
  const [existingAttendeeIds, setExistingAttendeeIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(Boolean(boardId));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedBoardCreator, setLoadedBoardCreator] = useState<string | null>(null);
  const [loadedStatus, setLoadedStatus] = useState<string | null>(null);

  const hasSchedulingRole = Boolean(profile?.credential_verified && profile.is_active &&
    (profile.role === "physician" || profile.role === "admin"));
  const canEdit = useMemo(() => {
    if (!boardId) return hasSchedulingRole;
    return hasSchedulingRole && (profile?.role === "admin" || loadedBoardCreator === profile?.id) &&
      (loadedStatus === "scheduled" || loadedStatus === "in_progress");
  }, [boardId, hasSchedulingRole, loadedBoardCreator, loadedStatus, profile?.id, profile?.role]);

  useEffect(() => {
    if (!boardId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    void getTumorBoard(boardId).then((board) => {
      if (cancelled) return;
      setTitle(board.title);
      setAgenda(board.agenda ?? "");
      setScheduledAt(new Date(board.scheduled_at));
      setDuration(board.duration_minutes);
      setLoadedBoardCreator(board.created_by);
      setLoadedStatus(board.status);
      setExistingAttendeeIds(board.attendees.map((attendee) => attendee.user_id));
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(loadError instanceof Error ? loadError.message : "Unable to load this board.");
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [boardId]);

  const handleDateChange = (event: DateTimePickerEvent, pickedDate?: Date) => {
    if (Platform.OS === "android") {
      setPickerVisible(false);
      setPickerMode(null);
    }
    if (event.type !== "set" || !pickedDate || !pickerMode) return;
    setScheduledAt((current) => {
      const next = new Date(current);
      if (pickerMode === "date") {
        next.setFullYear(pickedDate.getFullYear(), pickedDate.getMonth(), pickedDate.getDate());
      } else {
        next.setHours(pickedDate.getHours(), pickedDate.getMinutes(), 0, 0);
      }
      return next;
    });
  };

  const showPicker = (mode: PickerMode) => {
    setPickerMode(mode);
    setPickerVisible(true);
  };

  const save = async () => {
    setError(null);
    if (!profile || !canEdit) {
      setError("You do not have permission to schedule or edit this board.");
      return;
    }
    if (title.trim().length < 3) {
      setError("Enter a title with at least 3 characters.");
      return;
    }
    if (!boardId && scheduledAt.getTime() < Date.now() - 5 * 60 * 1000) {
      setError("A new board cannot start more than 5 minutes in the past.");
      return;
    }

    const fields: BoardFields = {
      title: title.trim(),
      agenda: agenda.trim() || null,
      scheduled_at: scheduledAt.toISOString(),
      duration_minutes: duration,
    };
    setSubmitting(true);
    let savedBoardId = boardId;
    try {
      if (boardId) {
        await updateTumorBoard(boardId, fields);
        await logAudit({
          userId: profile.id,
          institutionId: profile.institution_id,
          action: "update",
          tableName: "tumor_boards",
          recordId: boardId,
        });
      } else {
        savedBoardId = await createTumorBoard(profile, fields);
        await logAudit({
          userId: profile.id,
          institutionId: profile.institution_id,
          action: "create",
          tableName: "tumor_boards",
          recordId: savedBoardId,
        });
      }

      if (selectedInvites.length && savedBoardId) {
        try {
          await inviteTumorBoardAttendees(profile, savedBoardId, selectedInvites);
          await Promise.all(selectedInvites.map(() => logAudit({
            userId: profile.id,
            institutionId: profile.institution_id,
            action: "create",
            tableName: "tumor_board_attendees",
            recordId: savedBoardId,
          })));
        } catch {
          Alert.alert("Board saved", "Some invitations could not be sent. You can invite colleagues from the board.");
          navigation.replace("TumorBoardDetail", { boardId: savedBoardId });
          return;
        }
      }
      if (savedBoardId) navigation.replace("TumorBoardDetail", { boardId: savedBoardId });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save this board.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <View className="flex-1 items-center justify-center bg-clinical-bg"><ThemedActivityIndicator /></View>;
  }

  if (!canEdit) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg px-8">
        <Text className="text-center text-sm text-clinical-text-muted">
          This board is unavailable for editing.
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-clinical-bg"
      style={{ paddingBottom: insets.bottom }}
    >
      <ScrollView
        className="flex-1 px-4 pt-4"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}
      >
        <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Title</Text>
        <AppTextInput
          value={title}
          onChangeText={setTitle}
          maxLength={120}
          placeholder="Board title"
          className="rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
        />
        <Text className="mt-1 text-right text-xs text-clinical-text-muted">{title.length}/120</Text>
        <Text className="mb-4 text-xs text-clinical-text-muted">Avoid patient names in the title</Text>

        <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Agenda</Text>
        <AppTextInput
          value={agenda}
          onChangeText={setAgenda}
          maxLength={2000}
          multiline
          textAlignVertical="top"
          placeholder="Add an agenda"
          className="min-h-28 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
        />
        <Text className="mb-4 mt-1 text-right text-xs text-clinical-text-muted">{agenda.length}/2000</Text>

        <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Date and time</Text>
        <View className="mb-4 flex-row">
          <Pressable onPress={() => showPicker("date")} className="mr-2 flex-1 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3">
            <Text className="text-sm text-clinical-text-strongest">{formatDate(scheduledAt)}</Text>
          </Pressable>
          <Pressable onPress={() => showPicker("time")} className="flex-1 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3">
            <Text className="text-sm text-clinical-text-strongest">{formatTime(scheduledAt)}</Text>
          </Pressable>
        </View>
        {pickerVisible && pickerMode ? (
          <View className="mb-4 rounded-lg border border-clinical-border-soft bg-clinical-card p-2">
            <DateTimePicker
              value={scheduledAt}
              mode={pickerMode}
              display={Platform.OS === "ios" ? "spinner" : "default"}
              themeVariant={isDark ? "dark" : "light"}
              accentColor={tokens.primary}
              onChange={handleDateChange}
              minimumDate={pickerMode === "date" && !boardId ? new Date(Date.now() - 5 * 60 * 1000) : undefined}
            />
            {Platform.OS === "ios" ? (
              <Pressable onPress={() => { setPickerVisible(false); setPickerMode(null); }} className="items-end px-3 py-2">
                <Text className="font-semibold text-clinical-primary">Done</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Text className="mb-2 text-xs font-medium text-clinical-text-secondary">Duration</Text>
        <View className="mb-5 flex-row flex-wrap">
          {DURATIONS.map((minutes) => {
            const selected = duration === minutes;
            return (
              <Pressable
                key={minutes}
                onPress={() => setDuration(minutes)}
                className={`mb-2 mr-2 rounded-lg border px-3 py-2 ${selected ? "border-clinical-primary bg-clinical-primary" : "border-clinical-border-strong bg-clinical-card"}`}
              >
                <Text className={selected ? "text-sm font-semibold text-clinical-primary-contrast" : "text-sm text-clinical-text-body"}>{minutes} min</Text>
              </Pressable>
            );
          })}
        </View>

        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-sm font-semibold text-clinical-text-strongest">Invitations (optional)</Text>
          <Pressable onPress={() => setInvitePickerVisible(true)} className="px-2 py-1">
            <Text className="text-sm font-medium text-clinical-primary">Choose</Text>
          </Pressable>
        </View>
        {selectedInvites.length ? (
          <Text className="mb-4 text-xs text-clinical-text-muted">{selectedInvites.length} colleague{selectedInvites.length === 1 ? "" : "s"} selected</Text>
        ) : (
          <Text className="mb-4 text-xs text-clinical-text-muted">No colleagues selected</Text>
        )}

        {error ? <Text className="mb-3 text-sm text-clinical-danger">{error}</Text> : null}
        <Pressable disabled={submitting} onPress={() => void save()} className="mb-2 items-center rounded-lg bg-clinical-primary py-3">
          {submitting ? <ThemedActivityIndicator colorToken="primaryContrast" /> : <Text className="font-semibold text-clinical-primary-contrast">{boardId ? "Save changes" : "Schedule board"}</Text>}
        </Pressable>
      </ScrollView>
      <ColleaguePickerModal
        visible={invitePickerVisible}
        title="Invite colleagues"
        excludedIds={existingAttendeeIds}
        initialSelectedIds={selectedInvites}
        onCancel={() => setInvitePickerVisible(false)}
        onConfirm={(ids) => { setSelectedInvites(ids); setInvitePickerVisible(false); }}
      />
    </KeyboardAvoidingView>
  );
}
