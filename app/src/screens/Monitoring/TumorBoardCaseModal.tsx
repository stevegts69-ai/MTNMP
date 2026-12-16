import React, { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "../../components/AppTextInput";
import ColleaguePickerModal from "../../components/ColleaguePickerModal";
import PatientPickerList, { type PatientPickerOption } from "../../components/PatientPickerList";
import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import { logAudit } from "../../lib/audit";
import { addTumorBoardCase, updateTumorBoardCase, type CaseFields, type TumorBoardCaseDetails } from "../../lib/tumorBoards";
import { supabase } from "../../lib/supabase";
import { useAuthStore } from "../../store/authStore";
import { useTheme } from "../../theme/useTheme";

interface Props {
  visible: boolean;
  boardId: string;
  existingCase?: TumorBoardCaseDetails | null;
  outcomeOnly?: boolean;
  defaultSortOrder: number;
  onCancel: () => void;
  onSaved: () => void;
}

export default function TumorBoardCaseModal({
  visible,
  boardId,
  existingCase = null,
  outcomeOnly = false,
  defaultSortOrder,
  onCancel,
  onSaved,
}: Props) {
  const profile = useAuthStore((state) => state.profile);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<"form" | "patient">("form");
  const [patients, setPatients] = useState<PatientPickerOption[]>([]);
  const [patient, setPatient] = useState<PatientPickerOption | null>(null);
  const [question, setQuestion] = useState("");
  const [outcome, setOutcome] = useState("");
  const [presenterId, setPresenterId] = useState<string | null>(null);
  const [presenterName, setPresenterName] = useState<string | null>(null);
  const [presenterPickerVisible, setPresenterPickerVisible] = useState(false);
  const [loadingPatients, setLoadingPatients] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setStage("form");
    setPatient(existingCase?.patient ?? null);
    setQuestion(existingCase?.question_for_board ?? "");
    setOutcome(existingCase?.outcome_note ?? "");
    setPresenterId(existingCase?.presenter_id ?? null);
    setPresenterName(existingCase?.presenter?.full_name ?? null);
    setError(null);
  }, [existingCase, visible]);

  useEffect(() => {
    if (!visible || existingCase || !profile?.institution_id) return;
    let cancelled = false;
    setLoadingPatients(true);
    void supabase
      .from("patients")
      .select("id, full_name, mrn")
      .eq("institution_id", profile.institution_id)
      .order("full_name", { ascending: true })
      .limit(500)
      .then(({ data, error: queryError }) => {
        if (cancelled) return;
        if (queryError) setError("Patient records are unavailable. Please try again.");
        else setPatients((data ?? []) as PatientPickerOption[]);
        setLoadingPatients(false);
      });
    return () => { cancelled = true; };
  }, [existingCase, profile?.institution_id, visible]);

  const save = async () => {
    setError(null);
    if (!profile) {
      setError("Your account profile is unavailable.");
      return;
    }
    if (!existingCase && !patient) {
      setError("Choose a patient for this case.");
      return;
    }
    setSaving(true);
    const fields: CaseFields = {
      presenter_id: outcomeOnly ? existingCase?.presenter_id ?? null : presenterId,
      question_for_board: outcomeOnly
        ? existingCase?.question_for_board ?? null
        : question.trim() || null,
      outcome_note: outcome.trim() || null,
      sort_order: existingCase?.sort_order ?? defaultSortOrder,
    };
    try {
      let caseId = existingCase?.id;
      if (existingCase) {
        await updateTumorBoardCase(existingCase.id, fields);
      } else {
        caseId = await addTumorBoardCase(profile, boardId, patient!.id, fields);
      }
      await logAudit({
        userId: profile.id,
        institutionId: profile.institution_id,
        action: existingCase ? "update" : "create",
        tableName: "tumor_board_cases",
        recordId: caseId,
      });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save this case.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View className="flex-1 justify-end bg-clinical-overlay">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="max-h-[90%] rounded-t-2xl bg-clinical-card"
          style={{ paddingBottom: Math.max(insets.bottom, 24) }}
        >
          <View className="flex-row items-center border-b border-clinical-border-soft px-4 py-4">
            {stage === "patient" ? (
              <Pressable onPress={() => setStage("form")} className="mr-3">
                <Ionicons name="arrow-back" size={21} color={tokens.primary} />
              </Pressable>
            ) : null}
            <Text className="flex-1 text-base font-semibold text-clinical-text-strongest">
              {stage === "patient" ? "Choose patient" : outcomeOnly ? "Edit board notes" : existingCase ? "Edit case" : "Add case"}
            </Text>
            <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel="Close case editor">
              <Ionicons name="close" size={22} color={tokens.textMuted} />
            </Pressable>
          </View>

          {stage === "patient" ? (
            loadingPatients ? (
              <View className="min-h-40 items-center justify-center"><ThemedActivityIndicator /></View>
            ) : (
              <PatientPickerList
                patients={patients}
                onSelect={(selectedPatient) => { setPatient(selectedPatient); setStage("form"); }}
                emptyMessage="No patient records available."
              />
            )
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}>
              {!existingCase ? (
                <>
                  <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Patient</Text>
                  <Pressable
                    onPress={() => setStage("patient")}
                    className="mb-4 flex-row items-center rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
                  >
                    <Text className="flex-1 text-sm text-clinical-text-strongest">
                      {patient ? `${patient.full_name} · ${patient.mrn}` : "Choose patient"}
                    </Text>
                    <Ionicons name="chevron-forward" size={18} color={tokens.textFaint} />
                  </Pressable>
                </>
              ) : null}

              {!outcomeOnly ? (
                <>
                  <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Question for the board</Text>
                  <AppTextInput
                    value={question}
                    onChangeText={setQuestion}
                    maxLength={500}
                    multiline
                    textAlignVertical="top"
                    placeholder="Add a question"
                    className="min-h-24 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
                  />
                  <Text className="mb-4 mt-1 text-right text-xs text-clinical-text-muted">{question.length}/500</Text>

                  <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Presenter (optional)</Text>
                  <Pressable onPress={() => setPresenterPickerVisible(true)} className="mb-4 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3">
                    <Text className="text-sm text-clinical-text-strongest">{presenterName ?? "Choose presenter"}</Text>
                  </Pressable>
                </>
              ) : null}

              <Text className="mb-1 text-xs font-medium text-clinical-text-secondary">Board notes (recorded by your team)</Text>
              <AppTextInput
                value={outcome}
                onChangeText={setOutcome}
                maxLength={2000}
                multiline
                textAlignVertical="top"
                placeholder="Add notes"
                className="min-h-28 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
              />
              <Text className="mb-4 mt-1 text-right text-xs text-clinical-text-muted">{outcome.length}/2000</Text>
              {error ? <Text className="mb-3 text-sm text-clinical-danger">{error}</Text> : null}
              <Pressable disabled={saving} onPress={() => void save()} className="items-center rounded-lg bg-clinical-primary py-3">
                {saving ? <ThemedActivityIndicator colorToken="primaryContrast" /> : <Text className="font-semibold text-clinical-primary-contrast">Save case</Text>}
              </Pressable>
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </View>
      <ColleaguePickerModal
        visible={presenterPickerVisible}
        title="Choose presenter"
        multiSelect={false}
        includeSelf
        initialSelectedIds={presenterId ? [presenterId] : []}
        onCancel={() => setPresenterPickerVisible(false)}
        onConfirm={(ids) => {
          const selected = ids[0] ?? null;
          setPresenterId(selected);
          setPresenterName(selected ? null : null);
          setPresenterPickerVisible(false);
          if (selected) {
            void supabase.from("profiles").select("full_name").eq("id", selected).maybeSingle().then(({ data }) => {
              if (data) setPresenterName(data.full_name);
            });
          }
        }}
      />
    </Modal>
  );
}
