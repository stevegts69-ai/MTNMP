import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "../../components/AppTextInput";
import PatientPickerList, { type PatientPickerOption } from "../../components/PatientPickerList";
import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import { logAudit } from "../../lib/audit";
import type { ChatRecordReferenceType } from "../../lib/chat";
import {
  CHAT_RECORD_TYPES,
  loadChatRecordOptions,
  type ChatRecordOption,
} from "../../lib/chatRecords";
import {
  createSecondOpinion,
  isClinicalRole,
} from "../../lib/secondOpinions";
import { supabase } from "../../lib/supabase";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useAuthStore } from "../../store/authStore";
import type {
  ClinicalUserRole,
  SecondOpinionItemInput,
  SecondOpinionUrgency,
} from "../../types";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<PatientsStackParamList, "SecondOpinionNew">;

interface SelectedAttachment extends SecondOpinionItemInput {
  title: string;
  typeLabel: string;
}

const URGENCIES: SecondOpinionUrgency[] = ["routine", "priority", "urgent"];
const TARGET_ROLES: { value: ClinicalUserRole | null; label: string }[] = [
  { value: null, label: "Any clinical role" },
  { value: "physician", label: "Physician" },
  { value: "radiologist", label: "Radiologist" },
  { value: "nuclear_med_physicist", label: "Nuclear medicine physicist" },
];

export default function SecondOpinionNewScreen({ navigation }: Props) {
  const profile = useAuthStore((state) => state.profile);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const canCreate = Boolean(
    profile?.credential_verified && profile.is_active && isClinicalRole(profile.role)
  );
  const [patients, setPatients] = useState<PatientPickerOption[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientPickerOption | null>(null);
  const [patientPickerVisible, setPatientPickerVisible] = useState(true);
  const [patientLoading, setPatientLoading] = useState(true);
  const [patientError, setPatientError] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [question, setQuestion] = useState("");
  const [urgency, setUrgency] = useState<SecondOpinionUrgency>("routine");
  const [targetRole, setTargetRole] = useState<ClinicalUserRole | null>(null);
  const [attachments, setAttachments] = useState<SelectedAttachment[]>([]);
  const [attachVisible, setAttachVisible] = useState(false);
  const [recordType, setRecordType] = useState<ChatRecordReferenceType | null>(null);
  const [records, setRecords] = useState<ChatRecordOption[]>([]);
  const [recordLoading, setRecordLoading] = useState(false);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedRecordType = useMemo(
    () => CHAT_RECORD_TYPES.find((option) => option.type === recordType) ?? null,
    [recordType]
  );

  const loadPatients = useCallback(async () => {
    setPatientLoading(true);
    setPatientError(null);
    try {
      const { data, error: queryError } = await supabase
      .from("patients")
      .select("id, full_name, mrn")
      .order("full_name", { ascending: true });
      if (queryError) {
        setPatientError("Unable to load patient records. Please try again.");
      } else {
        setPatients((data ?? []) as PatientPickerOption[]);
      }
    } catch {
      setPatientError("Unable to load patient records. Please try again.");
    } finally {
      setPatientLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  const loadRecords = async (type: ChatRecordReferenceType) => {
    if (!selectedPatient) return;
    setRecordType(type);
    setRecordLoading(true);
    setRecordError(null);
    setRecords([]);
    try {
      setRecords(await loadChatRecordOptions(type, selectedPatient.id));
    } catch {
      setRecordError("Unable to load records. They may be unavailable to your account.");
    } finally {
      setRecordLoading(false);
    }
  };

  const addAttachment = (record: ChatRecordOption) => {
    if (!selectedRecordType || attachments.length >= 6) return;
    const alreadyAdded = attachments.some(
      (item) => item.ref_type === selectedRecordType.type && item.ref_id === record.id
    );
    if (alreadyAdded) return;
    setAttachments((current) => [
      ...current,
      {
        ref_type: selectedRecordType.type,
        ref_id: record.id,
        title: record.title,
        typeLabel: selectedRecordType.label,
      },
    ]);
  };

  const submit = async () => {
    setError(null);
    if (!profile || !canCreate) {
      setError("Your account cannot create a second-opinion request.");
      return;
    }
    if (!selectedPatient) {
      setError("Choose a patient before creating a request.");
      return;
    }
    const trimmedSubject = subject.trim();
    const trimmedQuestion = question.trim();
    if (trimmedSubject.length < 3 || trimmedSubject.length > 120) {
      setError("Subject must be between 3 and 120 characters.");
      return;
    }
    if (trimmedQuestion.length < 1 || trimmedQuestion.length > 2000) {
      setError("Question must be between 1 and 2000 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const requestId = await createSecondOpinion({
        patientId: selectedPatient.id,
        subject: trimmedSubject,
        question: trimmedQuestion,
        urgency,
        targetRole,
        items: attachments.map(({ ref_type, ref_id }) => ({ ref_type, ref_id })),
      });
      await logAudit({
        userId: profile.id,
        institutionId: profile.institution_id,
        action: "create",
        tableName: "second_opinion_requests",
        recordId: requestId,
      });
      navigation.replace("SecondOpinionDetail", { requestId });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!canCreate) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg px-8">
        <Text className="text-center text-sm text-clinical-text-muted">
          Your account cannot create a second-opinion request.
        </Text>
      </View>
    );
  }

  return (
    <>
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
          <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Patient</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPatientPickerVisible(true)}
            className="mb-4 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
          >
            <Text className={selectedPatient ? "text-sm font-medium text-clinical-text-strong" : "text-sm text-clinical-text-muted"}>
              {selectedPatient
                ? `${selectedPatient.full_name}${selectedPatient.mrn ? ` · ${selectedPatient.mrn}` : ""}`
                : "Choose patient"}
            </Text>
          </Pressable>

          <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Subject</Text>
          <AppTextInput
            value={subject}
            onChangeText={setSubject}
            maxLength={120}
            placeholder="Briefly describe the topic"
            className="rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
          />
          <Text className="mt-1 text-right text-xs text-clinical-text-muted">{subject.length}/120</Text>
          <Text className="mb-4 text-xs text-clinical-text-muted">Avoid patient names in the subject</Text>

          <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Question</Text>
          <AppTextInput
            value={question}
            onChangeText={setQuestion}
            maxLength={2000}
            multiline
            textAlignVertical="top"
            placeholder="Enter your question"
            className="min-h-32 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
          />
          <Text className="mb-4 mt-1 text-right text-xs text-clinical-text-muted">{question.length}/2000</Text>

          <Text className="mb-2 text-xs font-medium text-clinical-text-secondary">Urgency</Text>
          <View className="mb-4 flex-row">
            {URGENCIES.map((value) => {
              const selected = urgency === value;
              const style = value === "urgent"
                ? { backgroundColor: tokens.dangerSurface, borderColor: tokens.dangerBorder, color: tokens.dangerText }
                : value === "priority"
                  ? { backgroundColor: tokens.warningSurface, borderColor: tokens.warningBorder, color: tokens.warningText }
                  : { backgroundColor: tokens.infoSurface, borderColor: tokens.infoBorder, color: tokens.infoText };
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setUrgency(value)}
                  className={`mr-2 rounded-full border px-4 py-2 ${selected ? "" : "border-clinical-border bg-clinical-card"}`}
                  style={selected ? { backgroundColor: style.backgroundColor, borderColor: style.borderColor } : undefined}
                >
                  <Text className="text-sm font-medium capitalize" style={{ color: selected ? style.color : tokens.textMuted }}>
                    {value}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text className="mb-2 text-xs font-medium text-clinical-text-secondary">Target role</Text>
          <View className="mb-4 flex-row flex-wrap">
            {TARGET_ROLES.map((option) => {
              const selected = targetRole === option.value;
              return (
                <Pressable
                  key={option.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setTargetRole(option.value)}
                  className={`mb-2 mr-2 rounded-full border px-3 py-2 ${selected ? "border-clinical-primary bg-clinical-primary-surface" : "border-clinical-border bg-clinical-card"}`}
                >
                  <Text className={selected ? "text-xs font-semibold text-clinical-primary" : "text-xs font-medium text-clinical-text-muted"}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View className="mb-2 flex-row items-center justify-between">
            <Text className="text-xs font-medium text-clinical-text-secondary">Attached records ({attachments.length}/6)</Text>
            <Pressable
              accessibilityRole="button"
              disabled={!selectedPatient || attachments.length >= 6}
              onPress={() => {
                setRecordType(null);
                setRecordError(null);
                setAttachVisible(true);
              }}
              className="rounded-lg border border-clinical-border-strong bg-clinical-card px-3 py-2"
            >
              <Text className={!selectedPatient || attachments.length >= 6 ? "text-xs text-clinical-text-faint" : "text-xs font-semibold text-clinical-primary"}>
                Attach record
              </Text>
            </Pressable>
          </View>
          {attachments.map((item) => (
            <View
              key={`${item.ref_type}:${item.ref_id}`}
              className="mb-2 flex-row items-center rounded-lg border border-clinical-border-soft bg-clinical-card p-3"
            >
              <View className="flex-1">
                <Text className="text-xs text-clinical-text-muted">{item.typeLabel}</Text>
                <Text numberOfLines={2} className="mt-1 text-sm text-clinical-text-strong">{item.title}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.typeLabel}`}
                onPress={() => setAttachments((current) => current.filter(
                  (attachment) => attachment.ref_id !== item.ref_id || attachment.ref_type !== item.ref_type
                ))}
                className="ml-3 px-2 py-1"
              >
                <Text className="text-xs font-medium text-clinical-danger">Remove</Text>
              </Pressable>
            </View>
          ))}

          {error ? (
            <View className="mb-3 mt-2 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
              <Text className="text-sm text-clinical-danger-text">{error}</Text>
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            disabled={submitting}
            onPress={() => void submit()}
            className="mt-4 items-center rounded-lg bg-clinical-primary py-3"
            style={{ opacity: submitting ? 0.65 : 1 }}
          >
            {submitting
              ? <ThemedActivityIndicator colorToken="primaryContrast" />
              : <Text className="font-semibold text-clinical-primary-contrast">Create request</Text>}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={patientPickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPatientPickerVisible(false)}
      >
        <View className="flex-1 justify-end bg-clinical-overlay">
          <View
            className="max-h-[85%] rounded-t-2xl bg-clinical-card"
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          >
            <View className="flex-row items-center border-b border-clinical-border-soft px-4 py-3">
              <Text className="flex-1 text-base font-semibold text-clinical-text-strongest">Choose patient</Text>
              {selectedPatient ? (
                <Pressable onPress={() => setPatientPickerVisible(false)} className="px-2 py-1">
                  <Text className="text-sm font-semibold text-clinical-primary">Done</Text>
                </Pressable>
              ) : null}
            </View>
            {patientError ? (
              <View className="items-center px-4 py-4">
                <Text className="text-center text-sm text-clinical-danger-text">{patientError}</Text>
                <Pressable onPress={() => void loadPatients()} className="mt-3 rounded-lg bg-clinical-primary px-4 py-2">
                  <Text className="font-semibold text-clinical-primary-contrast">Try again</Text>
                </Pressable>
              </View>
            ) : patientLoading ? (
              <View className="items-center py-8"><ThemedActivityIndicator /></View>
            ) : (
              <PatientPickerList
                patients={patients}
                onSelect={(patient) => {
                  setSelectedPatient(patient);
                  setPatientPickerVisible(false);
                }}
              />
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={attachVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAttachVisible(false)}
      >
        <View className="flex-1 justify-end bg-clinical-overlay">
          <View
            className="max-h-[85%] rounded-t-2xl bg-clinical-card"
            style={{ paddingBottom: Math.max(insets.bottom, 16) }}
          >
            <View className="flex-row items-center border-b border-clinical-border-soft px-4 py-3">
              {recordType ? (
                <Pressable onPress={() => setRecordType(null)} className="mr-3">
                  <Text className="text-sm font-semibold text-clinical-primary">Back</Text>
                </Pressable>
              ) : null}
              <Text className="flex-1 text-base font-semibold text-clinical-text-strongest">
                {selectedRecordType?.label ?? "Choose record type"}
              </Text>
              <Pressable onPress={() => setAttachVisible(false)} className="px-2 py-1">
                <Text className="text-sm font-semibold text-clinical-primary">Done</Text>
              </Pressable>
            </View>

            {recordError ? <Text className="px-4 pt-3 text-sm text-clinical-danger-text">{recordError}</Text> : null}
            {!recordType ? (
              <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}>
                {CHAT_RECORD_TYPES.map((option) => (
                  <Pressable
                    key={option.type}
                    onPress={() => void loadRecords(option.type)}
                    className="border-b border-clinical-border-soft px-4 py-4"
                  >
                    <Text className="text-sm font-medium text-clinical-text-strong">{option.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : recordLoading ? (
              <View className="items-center py-8"><ThemedActivityIndicator /></View>
            ) : (
              <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 12 }}>
                {records.map((record) => {
                  const added = attachments.some(
                    (item) => item.ref_type === recordType && item.ref_id === record.id
                  );
                  const atLimit = attachments.length >= 6 && !added;
                  return (
                    <Pressable
                      key={record.id}
                      disabled={added || atLimit}
                      onPress={() => addAttachment(record)}
                      className="border-b border-clinical-border-soft px-4 py-3"
                    >
                      <View className="flex-row items-center">
                        <View className="flex-1">
                          <Text className="text-sm font-medium text-clinical-text-strong">{record.title}</Text>
                          {record.detail ? <Text className="mt-1 text-xs text-clinical-text-muted">{record.detail}</Text> : null}
                        </View>
                        <Text className={added ? "text-xs font-medium text-clinical-success" : atLimit ? "text-xs text-clinical-text-faint" : "text-xs font-semibold text-clinical-primary"}>
                          {added ? "Added" : atLimit ? "Limit reached" : "Add"}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
                {records.length === 0 ? (
                  <View className="px-4 py-5">
                    <Text className="text-center text-sm text-clinical-text-muted">No records available for this patient.</Text>
                    <Text className="mt-1 text-center text-sm text-clinical-text-muted">Choose another record type to continue.</Text>
                  </View>
                ) : null}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}
