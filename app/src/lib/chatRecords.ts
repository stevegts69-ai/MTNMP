import type { LabType } from "../types";
import type { ChatRecordReferenceType } from "./chat";
import { supabase } from "./supabase";

export interface LatestLabReading {
  type: LabType;
  value: number;
  loggedAt: string;
}

export interface ChatRecordOption {
  id: string;
  title: string;
  detail: string;
}

export const CHAT_RECORD_TYPES: {
  type: ChatRecordReferenceType;
  label: string;
  body: string;
}[] = [
  { type: "toxicity_alert", label: "Toxicity alert", body: "Shared a toxicity alert" },
  { type: "lab_trend", label: "Lab trend", body: "Shared a lab trend" },
  { type: "treatment_cycle", label: "Treatment cycle", body: "Shared a treatment cycle" },
  { type: "discharge_checklist", label: "Discharge checklist", body: "Shared a discharge checklist" },
];

const LAB_TYPES: LabType[] = ["platelets", "hemoglobin", "creatinine", "egfr", "wbc"];

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString();
}

export async function loadLatestLabReadings(patientId: string): Promise<LatestLabReading[]> {
  const results = await Promise.all(
    LAB_TYPES.map(async (type) => {
      const { data, error } = await supabase
        .from("metabolic_logs")
        .select("logged_at, platelets, hemoglobin, creatinine, egfr, wbc")
        .eq("patient_id", patientId)
        .not(type, "is", null)
        .order("logged_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw new Error("Unable to load recorded lab values.");
      const value = data?.[type];
      if (value == null || !data) return null;
      return { type, value: Number(value), loggedAt: data.logged_at as string };
    })
  );
  return results.filter((reading): reading is LatestLabReading => reading !== null);
}

export async function loadChatRecordOptions(
  type: ChatRecordReferenceType,
  patientId: string
): Promise<ChatRecordOption[]> {
  if (type === "toxicity_alert") {
    const { data, error } = await supabase
      .from("toxicity_alerts")
      .select("id, event_summary, acknowledged, created_at")
      .eq("patient_id", patientId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error("Unable to load records. They may be unavailable to your account.");
    return (data ?? []).map((item) => ({
      id: item.id,
      title: item.event_summary,
      detail: `${item.acknowledged ? "Acknowledged" : "Not acknowledged"} · ${formatDate(item.created_at)}`,
    }));
  }

  if (type === "lab_trend") {
    const latestLabs = await loadLatestLabReadings(patientId);
    if (latestLabs.length === 0) return [];
    const latestDate = latestLabs
      .map((reading) => reading.loggedAt)
      .sort((first, second) => second.localeCompare(first))[0];
    return [{
      id: patientId,
      title: "Latest lab values",
      detail: `Updated ${formatDate(latestDate)}`,
    }];
  }

  if (type === "treatment_cycle") {
    const { data, error } = await supabase
      .from("treatment_logs")
      .select("id, isotope, cycle_number, administered_date")
      .eq("patient_id", patientId)
      .not("cycle_number", "is", null)
      .order("administered_date", { ascending: false, nullsFirst: false })
      .limit(100);
    if (error) throw new Error("Unable to load records. They may be unavailable to your account.");
    return (data ?? []).map((item) => ({
      id: item.id,
      title: `${item.isotope} · Cycle ${item.cycle_number}`,
      detail: item.administered_date ? formatDate(item.administered_date) : "",
    }));
  }

  const { data, error } = await supabase
    .from("discharge_checklists")
    .select("id, completed_by, completed_at")
    .eq("patient_id", patientId)
    .order("completed_at", { ascending: false })
    .limit(100);
  if (error) throw new Error("Unable to load records. They may be unavailable to your account.");
  return (data ?? []).map((item) => ({
    id: item.id,
    title: `Completed by ${item.completed_by}`,
    detail: formatDate(item.completed_at),
  }));
}
