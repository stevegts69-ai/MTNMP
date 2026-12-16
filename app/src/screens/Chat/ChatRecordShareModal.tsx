import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PatientPickerList, { type PatientPickerOption } from "../../components/PatientPickerList";
import type { ChatRecordReferenceType } from "../../lib/chat";
import {
  CHAT_RECORD_TYPES,
  loadChatRecordOptions,
  type ChatRecordOption,
} from "../../lib/chatRecords";
import { supabase } from "../../lib/supabase";

interface Props {
  visible: boolean;
  initialPatientId: string | null;
  onCancel: () => void;
  onShare: (referenceType: ChatRecordReferenceType, referenceId: string, body: string) => Promise<void>;
}

type ShareStage = "patient" | "type" | "record" | "confirm";

export default function ChatRecordShareModal({
  visible,
  initialPatientId,
  onCancel,
  onShare,
}: Props) {
  const insets = useSafeAreaInsets();
  const [stage, setStage] = useState<ShareStage>("patient");
  const [patients, setPatients] = useState<PatientPickerOption[]>([]);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [referenceType, setReferenceType] = useState<ChatRecordReferenceType | null>(null);
  const [records, setRecords] = useState<ChatRecordOption[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<ChatRecordOption | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedType = useMemo(
    () => CHAT_RECORD_TYPES.find((item) => item.type === referenceType) ?? null,
    [referenceType]
  );

  useEffect(() => {
    if (!visible) return;
    setStage(initialPatientId ? "type" : "patient");
    setPatientId(initialPatientId);
    setReferenceType(null);
    setRecords([]);
    setSelectedRecord(null);
    setError(null);
    if (initialPatientId) return;

    let cancelled = false;
    setLoading(true);
    void supabase
      .from("patients")
      .select("id, full_name, mrn")
      .order("full_name", { ascending: true })
      .then(({ data, error: queryError }) => {
        if (cancelled) return;
        if (queryError) setError("Unable to load patient records.");
        else setPatients((data ?? []) as PatientPickerOption[]);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialPatientId, visible]);

  const loadRecords = async (type: ChatRecordReferenceType, selectedPatientId: string) => {
    setLoading(true);
    setError(null);
    setRecords([]);
    setSelectedRecord(null);
    setReferenceType(type);
    setStage("record");
    try {
      setRecords(await loadChatRecordOptions(type, selectedPatientId));
    } catch {
      setError("Unable to load records. They may be unavailable to your account.");
    } finally {
      setLoading(false);
    }
  };

  const confirmShare = async () => {
    if (!selectedType || !selectedRecord) return;
    setSubmitting(true);
    setError(null);
    try {
      await onShare(selectedType.type, selectedRecord.id, selectedType.body);
      onCancel();
    } catch {
      setError("Unable to share this record. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const goBack = () => {
    if (stage === "confirm") setStage("record");
    else if (stage === "record") setStage("type");
    else if (stage === "type" && !initialPatientId) setStage("patient");
    else onCancel();
  };

  const loadType = async (type: ChatRecordReferenceType) => {
    if (!patientId) return;
    await loadRecords(type, patientId);
  };

  const renderBody = () => {
    if (stage === "patient") {
      if (loading) {
        return <ThemedActivityIndicator />;
      }
      return (
        <PatientPickerList
          patients={patients}
          onSelect={(patient) => {
            setPatientId(patient.id);
            setStage("type");
          }}
        />
      );
    }

    if (stage === "type") {
      return (
        <View>
          {CHAT_RECORD_TYPES.map((item) => (
            <Pressable
              key={item.type}
              onPress={() => void loadType(item.type)}
              className="border-b border-clinical-border-soft px-4 py-4"
            >
              <Text className="text-sm font-medium text-clinical-text-strong">{item.label}</Text>
            </Pressable>
          ))}
        </View>
      );
    }

    if (stage === "record") {
      if (loading) {
        return (
          <View className="items-center py-6">
            <ThemedActivityIndicator />
            <Text className="mt-2 text-xs text-clinical-text-muted">Loading records…</Text>
          </View>
        );
      }
      return (
        <ScrollView
          className="max-h-96"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 12) }}
        >
          {records.map((record) => (
            <Pressable
              key={record.id}
              onPress={() => {
                setSelectedRecord(record);
                setStage("confirm");
              }}
              className="border-b border-clinical-border-soft px-4 py-3"
            >
              <Text className="text-sm font-medium text-clinical-text-strong">{record.title}</Text>
              {record.detail ? <Text className="mt-1 text-xs text-clinical-text-muted">{record.detail}</Text> : null}
            </Pressable>
          ))}
          {records.length === 0 ? (
            <Text className="px-4 py-5 text-center text-sm text-clinical-text-muted">No records available to share.</Text>
          ) : null}
        </ScrollView>
      );
    }

    return (
      <View className="px-4 py-5">
        <Text className="text-sm text-clinical-text-muted">Message</Text>
        <Text className="mt-1 text-base font-semibold text-clinical-primary">{selectedType?.body}</Text>
        <Text className="mt-4 text-sm text-clinical-text-body">{selectedRecord?.title}</Text>
        {selectedRecord?.detail ? (
          <Text className="mt-1 text-xs text-clinical-text-muted">{selectedRecord.detail}</Text>
        ) : null}
        <Pressable
          disabled={submitting}
          onPress={() => void confirmShare()}
          className="mt-5 items-center rounded-lg bg-clinical-primary py-3"
        >
          {submitting ? <ThemedActivityIndicator colorToken="primaryContrast" /> : <Text className="font-semibold text-clinical-primary-contrast">Share record</Text>}
        </Pressable>
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View className="flex-1 justify-end bg-clinical-overlay">
        <View
          className="max-h-[85%] rounded-t-2xl bg-clinical-card"
          style={{ paddingBottom: Math.max(insets.bottom, 24) }}
        >
          <View className="flex-row items-center border-b border-clinical-border-soft px-4 py-3">
            <Pressable onPress={goBack} className="mr-3">
              <Text className="text-sm font-semibold text-clinical-primary">
                {stage === "patient" ? "Cancel" : "Back"}
              </Text>
            </Pressable>
            <Text className="flex-1 text-base font-semibold text-clinical-text-strongest">
              {stage === "patient" ? "Choose patient" : stage === "type" ? "Choose record type" : stage === "record" ? "Choose record" : "Confirm share"}
            </Text>
          </View>
          {error ? <Text className="px-4 pt-3 text-sm text-clinical-danger">{error}</Text> : null}
          {renderBody()}
        </View>
      </View>
    </Modal>
  );
}
