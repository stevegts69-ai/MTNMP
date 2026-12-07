import type { LabType } from "../types";
import { supabase } from "./supabase";

export interface LatestLabReading {
  type: LabType;
  value: number;
  loggedAt: string;
}

const LAB_TYPES: LabType[] = ["platelets", "hemoglobin", "creatinine", "egfr", "wbc"];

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
