import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useState } from "react";
import { View, Text, Pressable, ScrollView, Alert } from "react-native";
import AppTextInput from "../../components/AppTextInput";
import { supabase } from "../../lib/supabase";
import { useAuthStore } from "../../store/authStore";
import { logAudit } from "../../lib/audit";
import { useOfflineQueueStore } from "../../store/offlineQueueStore";
import NetInfo from "@react-native-community/netinfo";
import { calculateNextCycleDueDate } from "../../lib/cycleSchedule";
import type { IsotopeType, DoseUnit } from "../../types";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";

type Props = NativeStackScreenProps<PatientsStackParamList, "NewTreatmentLog">;

const ISOTOPES: IsotopeType[] = ["Lu177", "Y90", "I131", "Ra223", "other"];
const DOSE_UNITS: DoseUnit[] = ["mCi", "GBq"];

export default function NewTreatmentLogScreen({ route, navigation }: Props) {
  const { patientId } = route.params;
  const profile = useAuthStore((s) => s.profile);
  const enqueue = useOfflineQueueStore((s) => s.enqueue);

  const [isotope, setIsotope] = useState<IsotopeType>("Lu177");
  const [targetTissue, setTargetTissue] = useState("");
  const [doseAdministered, setDoseAdministered] = useState("");
  const [doseUnit, setDoseUnit] = useState<DoseUnit>("mCi");
  const [dosimetrySource, setDosimetrySource] = useState("");
  const [administeredDate, setAdministeredDate] = useState("");
  const [cycleNumber, setCycleNumber] = useState("");
  const [totalPlannedCycles, setTotalPlannedCycles] = useState("");
  const [cycleIntervalDays, setCycleIntervalDays] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const validate = (): string | null => {
    const dose = doseAdministered.trim();
    if (dose) {
      const doseNum = parseFloat(dose);
      if (Number.isNaN(doseNum) || doseNum <= 0) {
        return "Dose administered must be a positive number.";
      }
      // Core PRD rule: a dose value is never accepted without attribution to
      // where it came from. This app logs clinical decisions, it doesn't make them.
      if (!dosimetrySource.trim()) {
        return "A dosimetry source reference is required whenever a dose value is entered.";
      }
    }
    if (administeredDate.trim()) {
      const pattern = /^\d{4}-\d{2}-\d{2}$/;
      if (!pattern.test(administeredDate.trim())) {
        return "Administered date must be in YYYY-MM-DD format.";
      }
    }
    for (const [label, value] of [
      ["Cycle number", cycleNumber],
      ["Total planned cycles", totalPlannedCycles],
      ["Cycle interval", cycleIntervalDays],
    ]) {
      if (value.trim() && (!Number.isInteger(Number(value)) || Number(value) < 1)) {
        return `${label} must be a positive whole number.`;
      }
    }
    if (
      cycleNumber.trim() &&
      totalPlannedCycles.trim() &&
      Number(cycleNumber) > Number(totalPlannedCycles)
    ) {
      return "Cycle number cannot exceed total planned cycles.";
    }
    return null;
  };

  const handleSubmit = async () => {
    setError(null);
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!profile?.institution_id) return;

    const netState = await NetInfo.fetch();
    const isOnline = netState.isConnected && netState.isInternetReachable !== false;

    const payload = {
      patient_id: patientId,
      institution_id: profile.institution_id,
      isotope,
      target_receptor_or_tissue: targetTissue.trim() || null,
      dose_administered: doseAdministered.trim() ? parseFloat(doseAdministered) : null,
      dose_unit: doseAdministered.trim() ? doseUnit : null,
      dosimetry_source: dosimetrySource.trim() || null,
      administered_date: administeredDate.trim() || null,
      cycle_number: cycleNumber.trim() ? Number(cycleNumber) : null,
      total_planned_cycles: totalPlannedCycles.trim() ? Number(totalPlannedCycles) : null,
      cycle_interval_days: cycleIntervalDays.trim() ? Number(cycleIntervalDays) : null,
      administered_by: profile.id,
      notes: notes.trim() || null,
    };

    if (!isOnline) {
      enqueue("treatment_logs", payload);
      Alert.alert(
        "Saved offline",
        "This treatment record will sync automatically once you're back online."
      );
      navigation.goBack();
      return;
    }

    setSubmitting(true);
    const { data: inserted, error: insertError } = await supabase
      .from("treatment_logs")
      .insert(payload)
      .select()
      .single();
    setSubmitting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    await logAudit({
      userId: profile.id,
      institutionId: profile.institution_id,
      action: "create",
      tableName: "treatment_logs",
      recordId: inserted?.id,
    });

    Alert.alert("Treatment logged", "The treatment record has been saved.");
    navigation.goBack();
  };

  return (
    <ScrollView className="flex-1 bg-clinical-bg px-5 pt-4" keyboardShouldPersistTaps="handled">
      <Text className="text-lg font-semibold text-clinical-primary mb-4">Log Treatment</Text>

      <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Isotope</Text>
      <View className="flex-row flex-wrap mb-4">
        {ISOTOPES.map((iso) => (
          <Pressable
            key={iso}
            onPress={() => setIsotope(iso)}
            className={`px-4 py-2 rounded-lg mr-2 mb-2 border ${
              isotope === iso
                ? "bg-clinical-primary border-clinical-primary"
                : "bg-clinical-card border-clinical-border-strong"
            }`}
          >
            <Text className={isotope === iso ? "text-clinical-primary-contrast" : "text-clinical-text-body"}>{iso}</Text>
          </Pressable>
        ))}
      </View>

      <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Target Receptor / Tissue</Text>
      <AppTextInput
        value={targetTissue}
        onChangeText={setTargetTissue}
        placeholder="e.g. Somatostatin receptor, thyroid"
        className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-4 bg-clinical-card"
      />

      <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Dose Administered</Text>
      <View className="flex-row mb-1">
        <AppTextInput
          value={doseAdministered}
          onChangeText={setDoseAdministered}
          keyboardType="decimal-pad"
          placeholder="e.g. 100"
          className="border border-clinical-border-strong rounded-lg px-4 py-3 bg-clinical-card flex-1 mr-2"
        />
        <View className="flex-row">
          {DOSE_UNITS.map((unit) => (
            <Pressable
              key={unit}
              onPress={() => setDoseUnit(unit)}
              className={`px-4 py-3 rounded-lg ml-1 border ${
                doseUnit === unit
                  ? "bg-clinical-primary border-clinical-primary"
                  : "bg-clinical-card border-clinical-border-strong"
              }`}
            >
              <Text className={doseUnit === unit ? "text-clinical-primary-contrast" : "text-clinical-text-body"}>{unit}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Text className="text-xs text-clinical-text-faint mb-4">
        This app does not calculate dose — enter the value determined through your
        institution's own dosimetry process.
      </Text>

      <Text className="text-xs font-medium text-clinical-text-secondary mb-1">
        Dosimetry Source {doseAdministered.trim() ? "*" : ""}
      </Text>
      <AppTextInput
        value={dosimetrySource}
        onChangeText={setDosimetrySource}
        placeholder="e.g. Dr. Njoroge, Nuclear Medicine Physics, ref #2026-014"
        className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-4 bg-clinical-card"
      />

      <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Administered Date</Text>
      <AppTextInput
        value={administeredDate}
        onChangeText={setAdministeredDate}
        placeholder="YYYY-MM-DD"
        className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-4 bg-clinical-card"
      />

      <Text className="text-sm font-semibold text-clinical-text-body mb-2">Cycle Scheduling (Optional)</Text>
      <Text className="text-xs text-clinical-text-faint mb-3">
        Enter protocol cycle details when applicable. The next-cycle date is displayed by simple date arithmetic only.
      </Text>
      <View className="flex-row">
        <View className="flex-1 mr-2">
          <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Cycle Number</Text>
          <AppTextInput
            value={cycleNumber}
            onChangeText={setCycleNumber}
            keyboardType="number-pad"
            placeholder="e.g. 1"
            className="border border-clinical-border-strong rounded-lg px-3 py-3 mb-3 bg-clinical-card"
          />
        </View>
        <View className="flex-1 ml-2">
          <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Total Planned</Text>
          <AppTextInput
            value={totalPlannedCycles}
            onChangeText={setTotalPlannedCycles}
            keyboardType="number-pad"
            placeholder="Optional"
            className="border border-clinical-border-strong rounded-lg px-3 py-3 mb-3 bg-clinical-card"
          />
        </View>
      </View>
      <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Cycle Interval (days)</Text>
      <AppTextInput
        value={cycleIntervalDays}
        onChangeText={setCycleIntervalDays}
        keyboardType="number-pad"
        placeholder="Optional"
        className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-2 bg-clinical-card"
      />
      {calculateNextCycleDueDate(
        administeredDate.trim() || null,
        cycleIntervalDays.trim() ? Number(cycleIntervalDays) : null
      ) ? (
        <Text className="text-sm text-clinical-primary mb-4">
          Next cycle due (display only): {calculateNextCycleDueDate(
            administeredDate.trim() || null,
            cycleIntervalDays.trim() ? Number(cycleIntervalDays) : null
          )}
        </Text>
      ) : (
        <View className="mb-4" />
      )}

      <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Notes</Text>
      <AppTextInput
        value={notes}
        onChangeText={setNotes}
        placeholder="Optional"
        multiline
        className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-4 bg-clinical-card h-20"
      />

      {error ? <Text className="text-clinical-danger text-sm mb-3">{error}</Text> : null}

      <Pressable
        onPress={handleSubmit}
        disabled={submitting}
        className="bg-clinical-primary rounded-lg py-3 items-center mb-10"
      >
        {submitting ? (
          <ThemedActivityIndicator colorToken="primaryContrast" />
        ) : (
          <Text className="text-clinical-primary-contrast font-medium">Save Treatment Log</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}