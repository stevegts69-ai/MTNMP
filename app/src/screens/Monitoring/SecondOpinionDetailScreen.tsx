import React, { useCallback, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "../../components/AppTextInput";
import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import ChatSharedRecordCard, { type SharedRecordData } from "../Chat/ChatSharedRecordCard";
import { logAudit } from "../../lib/audit";
import {
  cancelSecondOpinion,
  claimSecondOpinion,
  closeSecondOpinion,
  getSecondOpinion,
  isClinicalRole,
  postSecondOpinionMessage,
  releaseSecondOpinion,
  roleLabel,
  statusLabel,
  type SecondOpinionDetails,
} from "../../lib/secondOpinions";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useAuthStore } from "../../store/authStore";
import type { SecondOpinionMessageKind, SecondOpinionStatus, SecondOpinionUrgency } from "../../types";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<PatientsStackParamList, "SecondOpinionDetail">;

function formatTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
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

export default function SecondOpinionDetailScreen({ route, navigation }: Props) {
  const { requestId } = route.params;
  const profile = useAuthStore((state) => state.profile);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [detail, setDetail] = useState<SecondOpinionDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [kind, setKind] = useState<SecondOpinionMessageKind>("opinion");
  const [draft, setDraft] = useState("");

  const loadDetail = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      setDetail(await getSecondOpinion(requestId));
    } catch (loadProblem) {
      setLoadError(loadProblem instanceof Error ? loadProblem.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [requestId]);

  useFocusEffect(useCallback(() => {
    void loadDetail();
  }, [loadDetail]));

  const isClinical = Boolean(
    profile?.credential_verified && profile.is_active && isClinicalRole(profile.role)
  );
  const isRequester = Boolean(profile && detail?.requested_by === profile.id);
  const isAssignee = Boolean(profile && detail?.assigned_to === profile.id);
  const canClaim = Boolean(
    isClinical
    && profile
    && detail?.status === "open"
    && detail.requested_by !== profile.id
    && (detail.target_role === null || detail.target_role === profile.role)
  );
  const canRelease = Boolean(isClinical && isAssignee && detail?.status === "claimed");
  const canClose = Boolean(isClinical && isRequester && detail?.status === "answered");
  const canCancel = Boolean(
    isClinical && isRequester && detail && (detail.status === "open" || detail.status === "claimed")
  );
  const activeThread = detail?.status === "claimed" || detail?.status === "answered";
  const canPostOpinion = Boolean(isClinical && isAssignee && activeThread);
  const canPostFollowup = Boolean(isClinical && (isRequester || isAssignee) && activeThread);
  const availableKinds = useMemo(() => {
    const kinds: SecondOpinionMessageKind[] = [];
    if (canPostOpinion) kinds.push("opinion");
    if (canPostFollowup) kinds.push("followup");
    return kinds;
  }, [canPostFollowup, canPostOpinion]);
  const composerKind = availableKinds.includes(kind) ? kind : availableKinds[0] ?? "followup";
  const isReadOnly = detail?.status === "closed" || detail?.status === "cancelled";

  const writeAudit = useCallback(async (
    action: "create" | "update",
    operation: string
  ) => {
    if (!profile) return;
    await logAudit({
      userId: profile.id,
      institutionId: profile.institution_id,
      action,
      tableName: operation,
      recordId: requestId,
    });
  }, [profile, requestId]);

  const performAction = async (operation: "claim" | "release" | "close" | "cancel") => {
    if (!detail) return;
    setActionBusy(true);
    setActionError(null);
    try {
      if (operation === "claim") await claimSecondOpinion(requestId);
      else if (operation === "release") await releaseSecondOpinion(requestId);
      else if (operation === "close") await closeSecondOpinion(requestId);
      else await cancelSecondOpinion(requestId);
      await writeAudit("update", `second_opinion_requests_${operation}`);
      await loadDetail(true);
    } catch (writeError) {
      setActionError(writeError instanceof Error ? writeError.message : "Something went wrong. Please try again.");
    } finally {
      setActionBusy(false);
    }
  };

  const postMessage = async () => {
    if (!profile || !draft.trim()) {
      setActionError("Enter a message before posting.");
      return;
    }
    setActionBusy(true);
    setActionError(null);
    try {
      await postSecondOpinionMessage(requestId, composerKind, draft.trim());
      await writeAudit("create", `second_opinion_messages_${composerKind}`);
      setDraft("");
      await loadDetail(true);
    } catch (postError) {
      setActionError(postError instanceof Error ? postError.message : "Something went wrong. Please try again.");
    } finally {
      setActionBusy(false);
    }
  };

  const confirmCancel = () => {
    Alert.alert("Cancel this request?", "This request will no longer be active.", [
      { text: "Keep request", style: "cancel" },
      { text: "Cancel request", style: "destructive", onPress: () => void performAction("cancel") },
    ]);
  };

  const openAttachedRecord = (record: SharedRecordData, referenceId: string) => {
    if (record.type === "toxicity_alert") {
      navigation.navigate("PatientDetail", { patientId: record.patientId });
    } else if (record.type === "lab_trend") {
      navigation.navigate("PatientMetabolic", { patientId: record.patientId });
    } else if (record.type === "treatment_cycle") {
      navigation.navigate("TreatmentLogDetail", { treatmentLogId: referenceId });
    } else {
      navigation.navigate("DischargeChecklist", { patientId: record.patientId });
    }
  };

  if (loading && !detail) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg">
        <ThemedActivityIndicator />
      </View>
    );
  }

  if (!detail) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg px-8">
        <Text className="text-center text-sm text-clinical-danger-text">
          {loadError ?? "This request is unavailable."}
        </Text>
        <Pressable onPress={() => void loadDetail()} className="mt-4 rounded-lg bg-clinical-primary px-5 py-3">
          <Text className="font-semibold text-clinical-primary-contrast">Try again</Text>
        </Pressable>
      </View>
    );
  }

  const urgency = urgencyStyle(detail.urgency, tokens);
  const status = statusStyle(detail.status, tokens);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-clinical-bg"
      style={{ paddingBottom: insets.bottom }}
    >
      <ScrollView
        className="flex-1 px-4 pt-4"
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadDetail(true)}
            tintColor={tokens.primary}
            colors={[tokens.primary]}
            progressBackgroundColor={tokens.surface}
          />
        }
        contentContainerStyle={{ paddingBottom: 20 }}
      >
        {loadError ? (
          <View className="mb-3 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
            <Text className="text-sm text-clinical-danger-text">{loadError}</Text>
          </View>
        ) : null}
        <View className="rounded-xl border border-clinical-border-soft bg-clinical-card p-4">
          <Text className="text-lg font-semibold text-clinical-text-strongest">{detail.subject}</Text>
          <View className="mt-3 flex-row flex-wrap">
            <View className="mr-2 rounded-full border px-2.5 py-1" style={{ backgroundColor: urgency.backgroundColor, borderColor: urgency.borderColor }}>
              <Text className="text-xs font-semibold capitalize" style={{ color: urgency.color }}>{detail.urgency}</Text>
            </View>
            <View className="rounded-full border px-2.5 py-1" style={{ backgroundColor: status.backgroundColor, borderColor: status.borderColor }}>
              <Text className="text-xs font-semibold" style={{ color: status.color }}>{statusLabel(detail.status)}</Text>
            </View>
          </View>
          {detail.patient ? (
            <Pressable
              onPress={() => navigation.navigate("PatientDetail", { patientId: detail.patient!.id })}
              className="mt-4"
            >
              <Text className="text-xs font-medium text-clinical-text-muted">Patient</Text>
              <Text className="mt-1 text-sm font-medium text-clinical-primary">
                {detail.patient.full_name}{detail.patient.mrn ? ` · ${detail.patient.mrn}` : ""}
              </Text>
            </Pressable>
          ) : (
            <Text className="mt-4 text-sm text-clinical-text-muted">Patient unavailable</Text>
          )}
          <View className="mt-4 border-t border-clinical-border-soft pt-3">
            <Text className="text-xs text-clinical-text-muted">Requester</Text>
            <Text className="mt-1 text-sm text-clinical-text-body">
              {detail.requester ? `${detail.requester.full_name} · ${roleLabel(detail.requester.role)}` : "Requester unavailable"}
            </Text>
            <Text className="mt-3 text-xs text-clinical-text-muted">Assignee</Text>
            <Text className="mt-1 text-sm text-clinical-text-body">
              {detail.assignee ? `${detail.assignee.full_name} · ${roleLabel(detail.assignee.role)}` : "Unassigned"}
            </Text>
            <Text className="mt-3 text-xs text-clinical-text-muted">Requested {formatTime(detail.created_at)}</Text>
            {detail.claimed_at ? <Text className="mt-1 text-xs text-clinical-text-muted">Claimed {formatTime(detail.claimed_at)}</Text> : null}
            {detail.answered_at ? <Text className="mt-1 text-xs text-clinical-text-muted">Answered {formatTime(detail.answered_at)}</Text> : null}
            {detail.closed_at ? <Text className="mt-1 text-xs text-clinical-text-muted">Closed {formatTime(detail.closed_at)}</Text> : null}
            <Text className="mt-3 text-xs text-clinical-text-muted">Target role: {roleLabel(detail.target_role)}</Text>
          </View>
        </View>

        <View className="mt-4 rounded-xl border border-clinical-border-soft bg-clinical-card p-4">
          <Text className="text-sm font-semibold text-clinical-text-strongest">Question</Text>
          <Text selectable className="mt-2 text-sm leading-6 text-clinical-text-body">{detail.question}</Text>
        </View>

        {detail.items.length > 0 ? (
          <View className="mt-4">
            <Text className="mb-2 text-sm font-semibold text-clinical-text-strongest">Attached records</Text>
            {detail.items.map((item) => {
              const label = item.ref_type === "toxicity_alert"
                ? "Toxicity alert"
                : item.ref_type === "lab_trend"
                  ? "Lab trend"
                  : item.ref_type === "treatment_cycle"
                    ? "Treatment cycle"
                    : "Discharge checklist";
              return (
                <ChatSharedRecordCard
                  key={item.id}
                  referenceType={item.ref_type}
                  referenceId={item.ref_id}
                  viewerId={profile?.id ?? ""}
                  body={label}
                  onOpen={openAttachedRecord}
                />
              );
            })}
          </View>
        ) : null}

        <View className="mt-4">
          <Text className="mb-2 text-sm font-semibold text-clinical-text-strongest">Thread</Text>
          {detail.messages.length > 0 ? detail.messages.map((message) => (
            <View key={message.id} className="mb-2 rounded-xl border border-clinical-border-soft bg-clinical-card p-4">
              <View className="flex-row items-start justify-between">
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-clinical-text-strong">
                    {message.author ? `${message.author.full_name} · ${roleLabel(message.author.role)}` : "Colleague"}
                  </Text>
                  <Text className="mt-1 text-xs text-clinical-text-muted">
                    {message.kind === "opinion" ? "Opinion" : "Follow-up"} · {formatTime(message.created_at)}
                  </Text>
                </View>
              </View>
              <Text selectable className="mt-3 text-sm leading-6 text-clinical-text-body">{message.body}</Text>
            </View>
          )) : (
            <View className="rounded-lg border border-clinical-border-soft bg-clinical-card px-4 py-4">
              <Text className="text-sm text-clinical-text-muted">No messages yet.</Text>
              <Text className="mt-1 text-sm text-clinical-text-muted">Messages will appear here.</Text>
            </View>
          )}
        </View>

        {isReadOnly ? (
          <View className="mt-4 rounded-lg border border-clinical-border bg-clinical-surface px-4 py-3">
            <Text className="text-sm text-clinical-text-muted">This request is read-only.</Text>
          </View>
        ) : null}

        {actionError ? (
          <View className="mt-4 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
            <Text className="text-sm text-clinical-danger-text">{actionError}</Text>
          </View>
        ) : null}

        {(canClaim || canRelease || canClose || canCancel) ? (
          <View className="mt-4 flex-row flex-wrap">
            {canClaim ? (
              <Pressable disabled={actionBusy} onPress={() => void performAction("claim")} className="mb-2 mr-2 rounded-lg bg-clinical-primary px-4 py-3">
                <Text className="font-semibold text-clinical-primary-contrast">Claim</Text>
              </Pressable>
            ) : null}
            {canRelease ? (
              <Pressable disabled={actionBusy} onPress={() => void performAction("release")} className="mb-2 mr-2 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3">
                <Text className="font-semibold text-clinical-text-strong">Release</Text>
              </Pressable>
            ) : null}
            {canClose ? (
              <Pressable disabled={actionBusy} onPress={() => void performAction("close")} className="mb-2 mr-2 rounded-lg bg-clinical-primary px-4 py-3">
                <Text className="font-semibold text-clinical-primary-contrast">Close</Text>
              </Pressable>
            ) : null}
            {canCancel ? (
              <Pressable disabled={actionBusy} onPress={confirmCancel} className="mb-2 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface px-4 py-3">
                <Text className="font-semibold text-clinical-danger-text">Cancel request</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {availableKinds.length > 0 && !isReadOnly ? (
        <View className="border-t border-clinical-border-soft bg-clinical-card px-4 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
          {availableKinds.length > 1 ? (
            <View className="mb-2 flex-row">
              {availableKinds.map((availableKind) => {
                const selected = kind === availableKind;
                return (
                  <Pressable
                    key={availableKind}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setKind(availableKind)}
                    className={`mr-2 rounded-full border px-3 py-1.5 ${selected ? "border-clinical-primary bg-clinical-primary-surface" : "border-clinical-border bg-clinical-card"}`}
                  >
                    <Text className={selected ? "text-xs font-semibold text-clinical-primary" : "text-xs text-clinical-text-muted"}>
                      {availableKind === "opinion" ? "Opinion" : "Follow-up"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <View className="flex-row items-end">
            <AppTextInput
              value={draft}
              onChangeText={setDraft}
              maxLength={4000}
              multiline
              textAlignVertical="top"
              placeholder={composerKind === "opinion" ? "Write an opinion" : "Write a follow-up"}
              className="max-h-28 min-h-12 flex-1 rounded-xl border border-clinical-border-strong bg-clinical-input px-4 py-3"
            />
            <Pressable
              accessibilityRole="button"
              disabled={actionBusy || !draft.trim()}
              onPress={() => void postMessage()}
              className="ml-2 items-center justify-center rounded-xl bg-clinical-primary px-4 py-3"
            >
              <Text className="font-semibold text-clinical-primary-contrast">Post</Text>
            </Pressable>
          </View>
          <Text className="mt-2 text-center text-xs text-clinical-text-muted">
            Opinions are written by your colleagues, not generated by the app.
          </Text>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
