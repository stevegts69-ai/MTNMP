import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../../lib/supabase";
import { useAuthStore } from "../../store/authStore";
import { logAudit } from "../../lib/audit";
import { getOrCreatePatientChannel, type ChatProfile } from "../../lib/chat";
import { useChatStore } from "../../store/chatStore";
import type { Patient, ToxicityAlert } from "../../types";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";

type Props = NativeStackScreenProps<PatientsStackParamList, "PatientDetail">;

const PATIENTS_CACHE_KEY = "cached_patients_list";

export default function PatientDetailScreen({ route, navigation }: Props) {
  const { patientId } = route.params;
  const profile = useAuthStore((s) => s.profile);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [toxicityAlerts, setToxicityAlerts] = useState<ToxicityAlert[]>([]);
  const [toxicityAlertError, setToxicityAlertError] = useState<string | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [openingChat, setOpeningChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const loadToxicityAlerts = useCallback(async () => {
    const { data, error: alertQueryError } = await supabase
      .from("toxicity_alerts")
      .select("*")
      .eq("patient_id", patientId)
      .eq("acknowledged", false)
      .order("created_at", { ascending: false });

    if (alertQueryError) {
      setToxicityAlertError(alertQueryError.message);
      return;
    }
    setToxicityAlerts((data ?? []) as ToxicityAlert[]);
    setToxicityAlertError(null);
  }, [patientId]);

  useEffect(() => {
    loadToxicityAlerts();
    const unsubscribe = navigation.addListener("focus", loadToxicityAlerts);
    return unsubscribe;
  }, [navigation, loadToxicityAlerts]);

  const canAcknowledgeToxicity =
    profile?.credential_verified === true &&
    (profile.role === "admin" || profile.role === "physician");

  const acknowledgeToxicityAlert = async (alert: ToxicityAlert) => {
    if (!profile || !canAcknowledgeToxicity) return;
    setAcknowledgingId(alert.id);
    setToxicityAlertError(null);
    const { error: updateError } = await supabase
      .from("toxicity_alerts")
      .update({
        acknowledged: true,
        acknowledged_by: profile.id,
        acknowledged_at: new Date().toISOString(),
      })
      .eq("id", alert.id)
      .eq("acknowledged", false);
    setAcknowledgingId(null);

    if (updateError) {
      setToxicityAlertError(updateError.message);
      return;
    }

    await logAudit({
      userId: profile.id,
      institutionId: profile.institution_id,
      action: "update",
      tableName: "toxicity_alerts",
      recordId: alert.id,
    });
    setToxicityAlerts((current) => current.filter((item) => item.id !== alert.id));
  };

  const openTeamDiscussion = async () => {
    if (!profile?.credential_verified || !profile.is_active || !patient) return;
    setOpeningChat(true);
    setChatError(null);
    try {
      const channel = await getOrCreatePatientChannel(profile as ChatProfile, patient.id);
      await useChatStore.getState().startUnreadTracking(profile as ChatProfile);
      navigation.getParent()?.navigate("Chat", {
        screen: "ChatThread",
        params: { channelId: channel.id },
      });
    } catch (openError) {
      setChatError(openError instanceof Error ? openError.message : "Unable to open the patient thread.");
    } finally {
      setOpeningChat(false);
    }
  };

  useEffect(() => {
    (async () => {
      const { data, error: fetchError } = await supabase
        .from("patients")
        .select("*")
        .eq("id", patientId)
        .single();

      if (!fetchError && data) {
        setPatient(data as Patient);
        setIsOffline(false);
        setLoading(false);
        return;
      }

      // Fetch failed — most likely no connectivity. Fall back to the
      // patient list's cache (written by PatientListScreen) rather than
      // blocking navigation entirely, since imaging/metabolic/treatment
      // screens beyond this one only need the patientId to function.
      try {
        const cached = await AsyncStorage.getItem(PATIENTS_CACHE_KEY);
        if (cached) {
          const cachedPatients = JSON.parse(cached) as Patient[];
          const match = cachedPatients.find((p) => p.id === patientId);
          if (match) {
            setPatient(match);
            setIsOffline(true);
            setLoading(false);
            return;
          }
        }
      } catch {
        // No usable cache either — fall through to the error state below.
      }

      setError(fetchError?.message ?? "Patient not found.");
      setLoading(false);
    })();
  }, [patientId]);

  // Log a "view" event once per screen visit — this is the core clinical
  // audit trail entry: who looked at which patient record, and when.
  useEffect(() => {
    if (profile) {
      logAudit({
        userId: profile.id,
        institutionId: profile.institution_id,
        action: "view",
        tableName: "patients",
        recordId: patientId,
      });
    }
  }, [profile, patientId]);

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg">
        <ThemedActivityIndicator />
      </View>
    );
  }

  if (error || !patient) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg px-6">
        <Text className="text-clinical-danger text-center">
          {error ?? "Patient not found."}
        </Text>
      </View>
    );
  }

  const featureLinks = [
    { label: "Imaging", onPress: () => navigation.navigate("PatientImaging", { patientId: patient.id }) },
    { label: "Metabolic Monitoring", onPress: () => navigation.navigate("PatientMetabolic", { patientId: patient.id }) },
    { label: "Treatment Log", onPress: () => navigation.navigate("PatientTreatment", { patientId: patient.id }) },
    { label: "Dosimetry Records", onPress: () => navigation.navigate("DosimetryHistory", { patientId: patient.id }) },
    { label: "Toxicity Assessments", onPress: () => navigation.navigate("ToxicityHistory", { patientId: patient.id }) },
    { label: "Response Assessment", onPress: () => navigation.navigate("ResponseAssessment", { patientId: patient.id }) },
    { label: "Discharge Checklist", onPress: () => navigation.navigate("DischargeChecklist", { patientId: patient.id }) },
    { label: "Patient-Reported Exposure Log", onPress: () => navigation.navigate("ExposureLog", { patientId: patient.id }) },
    { label: "Patient Instructions", onPress: () => navigation.navigate("PatientInstructions", { patientId: patient.id }) },
    { label: "Institution Cycle Calendar", onPress: () => navigation.navigate("CycleSchedule") },
    { label: "Tumor Board Report", onPress: () => navigation.navigate("TumorBoardReport", { patientId: patient.id }) },
  ];

  return (
    <View className="flex-1 bg-clinical-bg">
      <View className="px-5 pt-5 pb-6 bg-clinical-card border-b border-clinical-border">
        {isOffline ? (
          <View className="bg-clinical-warning-tint border border-clinical-warn rounded-lg px-3 py-2 mb-3">
            <Text className="text-xs text-clinical-warn text-center">
              Offline — showing cached patient details
            </Text>
          </View>
        ) : null}
        <Text className="text-2xl font-bold text-clinical-primary mb-1">
          {patient.full_name}
        </Text>
        <Text className="text-xs text-clinical-text-muted mb-3">MRN: {patient.mrn}</Text>
        <View className="h-px bg-clinical-border mb-1" />
        <InfoRow label="Date of Birth" value={patient.date_of_birth ?? "—"} />
        <InfoRow label="Sex" value={patient.sex ?? "—"} />
        <InfoRow label="Cancer Type" value={patient.cancer_type ?? "—"} />
        <InfoRow label="Cancer Stage" value={patient.cancer_stage ?? "—"} />
        <InfoRow label="Record Created" value={new Date(patient.created_at).toLocaleDateString()} />
      </View>

      <ScrollView
        className="flex-1 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: 28 }}
        showsVerticalScrollIndicator
      >
        {toxicityAlertError ? (
          <Text className="text-clinical-danger text-xs mb-3">{toxicityAlertError}</Text>
        ) : null}
        {chatError ? <Text className="mb-3 text-xs text-clinical-danger">{chatError}</Text> : null}
        {toxicityAlerts.map((alert) => (
          <View key={alert.id} className="bg-clinical-danger-surface border border-clinical-danger-border-strong rounded-lg p-4 mb-3">
            <Text className="text-sm font-semibold text-clinical-danger-text">CTCAE toxicity alert</Text>
            <Text className="text-xs text-clinical-danger-text mt-1">{alert.event_summary}</Text>
            {canAcknowledgeToxicity ? (
              <Pressable
                onPress={() => acknowledgeToxicityAlert(alert)}
                disabled={acknowledgingId === alert.id}
                className="self-start border border-clinical-danger-text-strong rounded-md px-3 py-2 mt-3"
              >
                <Text className="text-xs font-semibold text-clinical-danger-text">
                  {acknowledgingId === alert.id ? "Saving..." : "Acknowledge"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ))}

        <Pressable
          onPress={() => void openTeamDiscussion()}
          disabled={openingChat || profile?.credential_verified !== true || !profile.is_active}
          accessibilityRole="button"
          className={`mb-4 min-h-14 flex-row items-center justify-between rounded-lg border px-4 py-4 ${profile?.credential_verified && profile.is_active ? "border-clinical-primary bg-clinical-primary" : "border-clinical-border-strong bg-clinical-surface-alt"}`}
        >
          <Text className={`flex-1 text-sm font-semibold ${profile?.credential_verified && profile.is_active ? "text-clinical-primary-contrast" : "text-clinical-text-muted"}`}>
            {openingChat ? "Opening..." : "Team Discussion"}
          </Text>
          <Text className={`text-lg ${profile?.credential_verified && profile.is_active ? "text-clinical-primary-contrast-muted" : "text-clinical-text-faint"}`}>›</Text>
        </Pressable>
        {!profile?.credential_verified ? (
          <Text className="mb-4 text-xs text-clinical-text-muted">Chat is available after credential verification.</Text>
        ) : null}

        <Text className="text-sm font-semibold text-clinical-text-secondary mb-2">Patient workspace</Text>
        {featureLinks.map((feature) => (
          <Pressable
            key={feature.label}
            onPress={feature.onPress}
            accessibilityRole="button"
            className="w-full min-h-14 flex-row items-center justify-between px-4 py-4 mb-2 bg-clinical-card border border-clinical-border rounded-lg"
          >
            <Text className="text-sm font-medium text-clinical-primary flex-1">
              {feature.label}
            </Text>
            <Text className="text-lg text-clinical-text-faint ml-3">›</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="min-h-11 flex-row items-center border-b border-clinical-border-soft py-3">
      <Text className="w-2/5 text-xs text-clinical-text-muted">{label}</Text>
      <Text className="flex-1 text-right text-sm text-clinical-text-strongest font-medium">{value}</Text>
    </View>
  );
}