import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { loadLatestLabReadings } from "../../lib/chatRecords";
import { getGrade3LabEvents } from "../../lib/labToxicity";
import type { ChatRecordReferenceType } from "../../lib/chat";
import { supabase } from "../../lib/supabase";
import type { LabReferenceRange, LabType } from "../../types";
import { useTheme } from "../../theme/useTheme";

type LabFact = {
  type: LabType;
  value: number;
  unit: string;
  date: string;
  grade3Plus: boolean;
};

export type SharedRecordData =
  | {
      type: "toxicity_alert";
      patientId: string;
      eventSummary: string;
      acknowledged: boolean;
      createdAt: string;
    }
  | { type: "lab_trend"; patientId: string; labs: LabFact[] }
  | {
      type: "treatment_cycle";
      patientId: string;
      isotope: string;
      cycleNumber: number | null;
      administeredDate: string | null;
    }
  | {
      type: "discharge_checklist";
      patientId: string;
      completedBy: string;
      completedAt: string;
      doseRate: number | null;
      doseRateUnit: string | null;
    };

interface Props {
  referenceType: ChatRecordReferenceType;
  referenceId: string;
  viewerId: string;
  body: string;
  onOpen: (record: SharedRecordData, referenceId: string) => void;
}

const LAB_LABELS: Record<LabType, string> = {
  platelets: "Platelets",
  hemoglobin: "Hemoglobin",
  creatinine: "Creatinine",
  egfr: "eGFR",
  wbc: "WBC",
};

const recordCache = new Map<string, Promise<SharedRecordData | null>>();

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString();
}

async function loadSharedRecord(
  referenceType: ChatRecordReferenceType,
  referenceId: string,
  viewerId: string
): Promise<SharedRecordData | null> {
  const cacheKey = `${viewerId}:${referenceType}:${referenceId}`;
  const cached = recordCache.get(cacheKey);
  if (cached) return cached;

  const request = (async (): Promise<SharedRecordData | null> => {
    if (referenceType === "toxicity_alert") {
      const { data, error } = await supabase
        .from("toxicity_alerts")
        .select("id, patient_id, event_summary, acknowledged, created_at")
        .eq("id", referenceId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        type: referenceType,
        patientId: data.patient_id as string,
        eventSummary: data.event_summary as string,
        acknowledged: data.acknowledged as boolean,
        createdAt: data.created_at as string,
      };
    }

    if (referenceType === "lab_trend") {
      const [latestReadings, { data: rangeRows, error: rangesError }] =
        await Promise.all([
          loadLatestLabReadings(referenceId),
          supabase.from("lab_reference_ranges").select("*"),
        ]);
      if (rangesError || latestReadings.length === 0) return null;
      const ranges = (rangeRows ?? []) as LabReferenceRange[];
      const latestValues: Partial<Record<LabType, number | null>> = Object.fromEntries(
        latestReadings.map((reading) => [reading.type, reading.value])
      );
      const grade3Plus = new Set(
        getGrade3LabEvents(latestValues, ranges).map((event) => event.labType)
      );
      const rangeByType = new Map(ranges.map((range) => [range.lab_type, range]));
      const labs = latestReadings.map((reading) => ({
        type: reading.type,
        value: reading.value,
        unit: rangeByType.get(reading.type)?.unit ?? "",
        date: reading.loggedAt,
        grade3Plus: grade3Plus.has(reading.type),
      }));
      return { type: referenceType, patientId: referenceId, labs };
    }

    if (referenceType === "treatment_cycle") {
      const { data, error } = await supabase
        .from("treatment_logs")
        .select("id, patient_id, isotope, cycle_number, administered_date")
        .eq("id", referenceId)
        .maybeSingle();
      if (error || !data) return null;
      return {
        type: referenceType,
        patientId: data.patient_id as string,
        isotope: data.isotope as string,
        cycleNumber: data.cycle_number as number | null,
        administeredDate: data.administered_date as string | null,
      };
    }

    const { data, error } = await supabase
      .from("discharge_checklists")
      .select("id, patient_id, completed_by, completed_at, dose_rate_at_discharge, dose_rate_unit")
      .eq("id", referenceId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      type: referenceType,
      patientId: data.patient_id as string,
      completedBy: data.completed_by as string,
      completedAt: data.completed_at as string,
      doseRate: data.dose_rate_at_discharge as number | null,
      doseRateUnit: data.dose_rate_unit as string | null,
    };
  })().catch(() => null);

  recordCache.set(cacheKey, request);
  return request;
}

function getTitle(type: ChatRecordReferenceType): string {
  switch (type) {
    case "toxicity_alert": return "Toxicity alert";
    case "lab_trend": return "Lab trend";
    case "treatment_cycle": return "Treatment cycle";
    case "discharge_checklist": return "Discharge checklist";
  }
}

function getIcon(type: ChatRecordReferenceType): keyof typeof Ionicons.glyphMap {
  switch (type) {
    case "toxicity_alert": return "warning-outline";
    case "lab_trend": return "pulse-outline";
    case "treatment_cycle": return "radio-outline";
    case "discharge_checklist": return "clipboard-outline";
  }
}

export default function ChatSharedRecordCard({
  referenceType,
  referenceId,
  viewerId,
  body,
  onOpen,
}: Props) {
  const { tokens } = useTheme();
  const [record, setRecord] = useState<SharedRecordData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadSharedRecord(referenceType, referenceId, viewerId).then((loaded) => {
      if (!active) return;
      setRecord(loaded);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [referenceId, referenceType, viewerId]);

  return (
    <Pressable
      accessibilityRole={record && !loading ? "button" : undefined}
      disabled={!record || loading}
      onPress={() => record && onOpen(record, referenceId)}
      className="mt-2 min-w-56 rounded-lg border border-clinical-border bg-clinical-card p-3"
    >
      <View className="flex-row items-center">
        <Ionicons name={getIcon(referenceType)} size={18} color={tokens.primary} />
        <Text className="ml-2 flex-1 text-sm font-semibold text-clinical-primary">
          {body || getTitle(referenceType)}
        </Text>
      </View>
      {loading ? (
        <View className="mt-2 flex-row items-center">
          <ThemedActivityIndicator size="small" />
          <Text className="ml-2 text-xs text-clinical-text-muted">Loading record…</Text>
        </View>
      ) : !record ? (
        <Text className="mt-2 text-xs text-clinical-text-muted">Record unavailable</Text>
      ) : (
        <View className="mt-2">
          {record.type === "toxicity_alert" ? (
            <>
              <Text numberOfLines={2} className="text-xs text-clinical-text-body">{record.eventSummary}</Text>
              <Text className="mt-1 text-xs text-clinical-text-muted">
                {record.acknowledged ? "Acknowledged" : "Not acknowledged"} · {formatDate(record.createdAt)}
              </Text>
            </>
          ) : null}
          {record.type === "lab_trend"
            ? record.labs.map((lab) => (
                <Text key={lab.type} className="mb-1 text-xs text-clinical-text-body">
                  {LAB_LABELS[lab.type]}: {lab.value}{lab.unit ? ` ${lab.unit}` : ""} · {formatDate(lab.date)}
                  {lab.grade3Plus ? " · Grade 3+" : ""}
                </Text>
              ))
            : null}
          {record.type === "treatment_cycle" ? (
            <>
              <Text className="text-xs text-clinical-text-body">{record.isotope}</Text>
              {record.cycleNumber != null ? (
                <Text className="mt-1 text-xs text-clinical-text-muted">Cycle {record.cycleNumber}</Text>
              ) : null}
              {record.administeredDate ? (
                <Text className="mt-1 text-xs text-clinical-text-muted">{formatDate(record.administeredDate)}</Text>
              ) : null}
            </>
          ) : null}
          {record.type === "discharge_checklist" ? (
            <>
              <Text className="text-xs text-clinical-text-body">Completed by {record.completedBy}</Text>
              <Text className="mt-1 text-xs text-clinical-text-muted">{formatDate(record.completedAt)}</Text>
              {record.doseRate != null ? (
                <Text className="mt-1 text-xs text-clinical-text-muted">
                  Dose rate: {record.doseRate}{record.doseRateUnit ? ` ${record.doseRateUnit}` : ""}
                </Text>
              ) : null}
            </>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}
