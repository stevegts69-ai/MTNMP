import React from "react";
import { Pressable, ScrollView, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export interface PatientPickerOption {
  id: string;
  full_name: string;
  mrn?: string;
}

interface Props {
  patients: PatientPickerOption[];
  onSelect: (patient: PatientPickerOption) => void;
  emptyMessage?: string;
}

export default function PatientPickerList({
  patients,
  onSelect,
  emptyMessage = "No patient records available.",
}: Props) {
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      className="max-h-96"
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 12) }}
    >
      {patients.map((patient) => (
        <Pressable
          key={patient.id}
          onPress={() => onSelect(patient)}
          className="border-b border-clinical-border-soft px-4 py-3"
        >
          <Text className="text-sm font-medium text-clinical-text-strong">{patient.full_name}</Text>
          {patient.mrn ? (
            <Text className="mt-1 text-xs text-clinical-text-muted">MRN: {patient.mrn}</Text>
          ) : null}
        </Pressable>
      ))}
      {patients.length === 0 ? (
        <Text className="px-4 py-5 text-center text-sm text-clinical-text-muted">{emptyMessage}</Text>
      ) : null}
    </ScrollView>
  );
}
