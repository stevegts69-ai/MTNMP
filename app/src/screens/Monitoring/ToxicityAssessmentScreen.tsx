import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import AppTextInput from "../../components/AppTextInput";
import { createToxicityAssessmentWithAlerts } from "../../lib/toxicityAssessment";
import { useAuthStore } from "../../store/authStore";
import type { ToxicityAssessmentType, ToxicityEvent } from "../../types";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<PatientsStackParamList, "ToxicityAssessment">;

const COMMON_EVENTS: { category: string; term: string }[] = [
  { category: "Hematologic", term: "Anemia" },
  { category: "Hematologic", term: "Neutrophil count decreased" },
  { category: "Hematologic", term: "Platelet count decreased" },
  { category: "Hematologic", term: "White blood cell decreased" },
  { category: "Renal", term: "Creatinine increased" },
  { category: "Renal", term: "Acute kidney injury" },
  { category: "Renal", term: "Proteinuria" },
  { category: "Renal", term: "Renal failure" },
  { category: "Hepatic", term: "Alanine aminotransferase increased" },
  { category: "Hepatic", term: "Aspartate aminotransferase increased" },
  { category: "Hepatic", term: "Blood bilirubin increased" },
  { category: "Hepatic", term: "Hepatic failure" },
  { category: "GI", term: "Nausea" },
  { category: "GI", term: "Vomiting" },
  { category: "GI", term: "Diarrhea" },
  { category: "GI", term: "Constipation" },
  { category: "Constitutional", term: "Fatigue" },
  { category: "Constitutional", term: "Fever" },
  { category: "Constitutional", term: "Weight loss" },
  { category: "Constitutional", term: "Anorexia" },
];

const CATEGORIES = ["Hematologic", "Renal", "Hepatic", "GI", "Constitutional"];
const GRADES = [0, 1, 2, 3, 4, 5] as const;

export default function ToxicityAssessmentScreen({ route, navigation }: Props) {
  const { patientId } = route.params;
  const { tokens } = useTheme();
  const gradeColors = [
    tokens.surfaceAlt,
    tokens.grade1,
    tokens.grade2,
    tokens.grade3,
    tokens.grade4,
    tokens.grade5,
  ];
  const gradeTextColors = [
    tokens.textBody,
    tokens.onGrade1,
    tokens.onGrade2,
    tokens.onGrade3,
    tokens.onGrade4,
    tokens.onGrade5,
  ];
  const profile = useAuthStore((state) => state.profile);
  const [assessmentType, setAssessmentType] = useState<ToxicityAssessmentType>("baseline");
  const [cycleNumber, setCycleNumber] = useState("");
  const [search, setSearch] = useState("");
  const [grades, setGrades] = useState<Record<string, ToxicityEvent["grade"]>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredEvents = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return COMMON_EVENTS;
    return COMMON_EVENTS.filter(
      ({ category, term }) =>
        category.toLowerCase().includes(query) || term.toLowerCase().includes(query)
    );
  }, [search]);

  const handleSave = async () => {
    setError(null);
    if (!profile?.institution_id) {
      setError("Your institution profile is unavailable. Sign in again and retry.");
      return;
    }

    let cycle: number | null = null;
    if (assessmentType === "follow_up") {
      cycle = Number(cycleNumber);
      if (!Number.isInteger(cycle) || cycle < 1) {
        setError("Enter a positive whole-number cycle for a follow-up assessment.");
        return;
      }
    }

    const events: ToxicityEvent[] = COMMON_EVENTS.flatMap(({ category, term }) => {
      const grade = grades[term];
      return grade === undefined ? [] : [{ category, term, grade }];
    });
    if (events.length === 0) {
      setError("Select a grade for at least one event before saving.");
      return;
    }

    setSubmitting(true);
    const result = await createToxicityAssessmentWithAlerts({
      patientId,
      institutionId: profile.institution_id,
      assessedBy: profile.id,
      assessmentType,
      cycleNumber: cycle,
      events,
    });
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    navigation.navigate("ToxicityHistory", { patientId });
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-clinical-bg"
    >
      <ScrollView className="flex-1 px-4 pt-4" keyboardShouldPersistTaps="handled">
        <Text className="text-lg font-semibold text-clinical-primary mb-2">
          CTCAE v5.0 Toxicity Assessment
        </Text>
        <Text className="text-xs text-clinical-text-muted mb-4">
          Record clinician-assessed events. This screen does not interpret or recommend care.
        </Text>

        <View className="flex-row mb-4">
          {(["baseline", "follow_up"] as const).map((type) => (
            <Pressable
              key={type}
              onPress={() => setAssessmentType(type)}
              accessibilityRole="radio"
              accessibilityState={{ selected: assessmentType === type }}
              className={`px-4 py-2 mr-2 rounded-lg border ${
                assessmentType === type
                  ? "bg-clinical-primary border-clinical-primary"
                  : "bg-clinical-card border-clinical-border-strong"
              }`}
            >
              <Text className={assessmentType === type ? "text-clinical-primary-contrast" : "text-clinical-text-body"}>
                {type === "baseline" ? "Baseline" : "Follow-up"}
              </Text>
            </Pressable>
          ))}
        </View>

        {assessmentType === "follow_up" ? (
          <>
            <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Cycle Number</Text>
            <AppTextInput
              value={cycleNumber}
              onChangeText={setCycleNumber}
              keyboardType="number-pad"
              placeholder="e.g. 1"
              className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-4 bg-clinical-card"
            />
          </>
        ) : null}

        <AppTextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search categories and events"
          accessibilityLabel="Search CTCAE events"
          className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-4 bg-clinical-card"
        />

        {CATEGORIES.map((category) => {
          const categoryEvents = filteredEvents.filter((event) => event.category === category);
          if (categoryEvents.length === 0) return null;

          return (
            <View key={category} className="mb-4">
              <Text className="text-sm font-semibold text-clinical-text-body mb-2">{category}</Text>
              {categoryEvents.map(({ term }) => (
                <View key={term} className="bg-clinical-card rounded-lg border border-clinical-border-soft p-3 mb-2">
                  <Text className="text-sm text-clinical-text-strong mb-2">{term}</Text>
                  <View className="flex-row justify-between">
                    {GRADES.map((grade) => {
                      const selected = grades[term] === grade;
                      return (
                        <Pressable
                          key={grade}
                          onPress={() => setGrades((current) => ({ ...current, [term]: grade }))}
                          accessibilityRole="radio"
                          accessibilityLabel={`${term}, grade ${grade}`}
                          accessibilityState={{ selected }}
                          className="min-w-[42px] flex-1 items-center justify-center rounded border px-0.5 py-2"
                          style={{
                            backgroundColor: selected ? gradeColors[grade] : tokens.surface,
                            borderColor: selected ? gradeColors[grade] : tokens.borderStrong,
                          }}
                        >
                          <Text
                            className="text-[9px] font-semibold"
                            style={{ color: selected ? gradeTextColors[grade] : tokens.textSecondary }}
                          >
                            Grade {grade}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          );
        })}

        {filteredEvents.length === 0 ? (
          <Text className="text-sm text-clinical-text-muted text-center py-8">No matching CTCAE terms.</Text>
        ) : null}

        {error ? <Text className="text-clinical-danger text-sm mb-3">{error}</Text> : null}

        <Pressable
          onPress={handleSave}
          disabled={submitting}
          className="bg-clinical-primary rounded-lg py-3 items-center mb-10"
        >
          {submitting ? (
            <ThemedActivityIndicator colorToken="primaryContrast" />
          ) : (
            <Text className="text-clinical-primary-contrast font-medium">Save Assessment</Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}