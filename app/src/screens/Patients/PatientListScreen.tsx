import React, { useEffect, useState, useCallback, useMemo } from "react";
import { View, Text, FlatList, Pressable, RefreshControl, Alert } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "../../components/AppTextInput";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../../lib/supabase";
import { useAuthStore } from "../../store/authStore";
import { countOpenSecondOpinions } from "../../lib/secondOpinions";
import type { Patient } from "../../types";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { PatientsStackParamList } from "../../navigation/PatientsStack";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<PatientsStackParamList, "PatientList">;

const PATIENTS_CACHE_KEY = "cached_patients_list";

export default function PatientListScreen({ navigation }: Props) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const signOut = useAuthStore((s) => s.signOut);
  const profile = useAuthStore((s) => s.profile);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [isOffline, setIsOffline] = useState(false);
  const [openSecondOpinionCount, setOpenSecondOpinionCount] = useState(0);
  const [secondOpinionCountError, setSecondOpinionCountError] = useState<string | null>(null);

  const handleSignOut = () => {
    Alert.alert("Sign Out", "Are you sure you want to sign out?", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign Out", style: "destructive", onPress: () => signOut() },
    ]);
  };

  const openPrivacyPolicy = () => {
    WebBrowser.openBrowserAsync("https://stevegts69-ai.github.io/auth-pages/privacy.html");
  };

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View className="flex-row items-center">
          <Pressable onPress={openPrivacyPolicy} className="pr-3">
            <Text className="text-clinical-text-faint text-xs">Legal</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => navigation.navigate("Settings")}
            className="px-2"
          >
            <Ionicons name="settings-outline" size={19} color={tokens.primary} />
          </Pressable>
          <Pressable onPress={handleSignOut} className="pr-1">
            <Text className="text-clinical-primary text-sm">Sign Out</Text>
          </Pressable>
        </View>
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  const loadPatients = useCallback(async () => {
    const { data, error } = await supabase
      .from("patients")
      .select("*")
      .order("created_at", { ascending: false });

    if (!error && data) {
      setPatients(data as Patient[]);
      setIsOffline(false);
      // Best-effort cache write — failure here shouldn't affect the live view.
      AsyncStorage.setItem(PATIENTS_CACHE_KEY, JSON.stringify(data)).catch(() => {});
    } else {
      // Fetch failed — most likely no connectivity. Fall back to whatever
      // we last successfully cached, so the list isn't just blank offline.
      try {
        const cached = await AsyncStorage.getItem(PATIENTS_CACHE_KEY);
        if (cached) {
          setPatients(JSON.parse(cached) as Patient[]);
          setIsOffline(true);
        }
      } catch {
        // No cache available either — patients stays as whatever it was.
      }
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  const loadSecondOpinionCount = useCallback(async () => {
    if (!profile) {
      setOpenSecondOpinionCount(0);
      setSecondOpinionCountError(null);
      return;
    }
    setSecondOpinionCountError(null);
    try {
      setOpenSecondOpinionCount(await countOpenSecondOpinions(profile));
    } catch (countError) {
      setSecondOpinionCountError(
        countError instanceof Error ? countError.message : "Something went wrong. Please try again."
      );
    }
  }, [profile]);

  useFocusEffect(useCallback(() => {
    void loadPatients();
    void loadSecondOpinionCount();
  }, [loadPatients, loadSecondOpinionCount]));

  const onRefresh = () => {
    setRefreshing(true);
    loadPatients();
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter(
      (p) =>
        p.full_name.toLowerCase().includes(q) ||
        p.mrn.toLowerCase().includes(q) ||
        (p.cancer_type ?? "").toLowerCase().includes(q)
    );
  }, [patients, query]);

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg">
        <Text className="text-clinical-text-faint">Loading patients…</Text>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-clinical-bg px-4 pt-4">
      {isOffline ? (
        <View className="bg-clinical-warning-tint border border-clinical-warn rounded-lg px-3 py-2 mb-3">
          <Text className="text-xs text-clinical-warn text-center">
            Offline — showing last cached patient list
          </Text>
        </View>
      ) : null}

      <AppTextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search patients"
        className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-3 bg-clinical-card"
      />

      <View className="mb-3 flex-row">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tumor Boards"
          onPress={() => navigation.navigate("TumorBoards")}
          className="mr-2 flex-1 items-center justify-center rounded-lg border border-clinical-border-strong bg-clinical-card px-2 py-3"
        >
          <Ionicons name="people-outline" size={22} color={tokens.primary} />
          <Text
            numberOfLines={2}
            className="mt-1 text-center text-sm font-medium text-clinical-primary"
          >
            Tumor Boards
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Second Opinions, ${openSecondOpinionCount} open for me`}
          onPress={() => navigation.navigate("SecondOpinions")}
          className="flex-1 items-center justify-center rounded-lg border border-clinical-border-strong bg-clinical-card px-2 py-3"
        >
          <Ionicons name="chatbox-ellipses-outline" size={22} color={tokens.primary} />
          <Text
            numberOfLines={2}
            className="mt-1 text-center text-sm font-medium text-clinical-primary"
          >
            Second Opinions
          </Text>
          {!secondOpinionCountError && openSecondOpinionCount > 0 ? (
            <View className="absolute right-2 top-2 min-w-5 items-center rounded-full bg-clinical-primary px-1.5 py-0.5">
              <Text className="text-[10px] font-semibold text-clinical-primary-contrast">
                {openSecondOpinionCount > 99 ? "99+" : openSecondOpinionCount}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>
      {secondOpinionCountError ? (
        <Text className="mb-3 text-center text-xs text-clinical-text-muted">
          Open request count unavailable.
        </Text>
      ) : null}

      <Pressable
        onPress={() => navigation.navigate("NewPatient")}
        className="bg-clinical-primary rounded-lg py-3 items-center mb-4"
      >
        <Text className="text-clinical-primary-contrast font-medium">+ New Patient</Text>
      </Pressable>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={tokens.primary}
            colors={[tokens.primary]}
            progressBackgroundColor={tokens.surface}
          />
        }
        ListEmptyComponent={
          <View className="items-center mt-16">
            <Text className="text-clinical-text-faint text-center">
              {patients.length === 0
                ? 'No patients yet. Tap "+ New Patient" to create the first record.'
                : "No patients match your search."}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => navigation.navigate("PatientDetail", { patientId: item.id })}
            className="bg-clinical-card rounded-xl p-4 mb-3 border border-clinical-border-soft"
          >
            <Text className="text-base font-medium text-clinical-primary">
              {item.full_name}
            </Text>
            <Text className="text-xs text-clinical-text-muted mt-1">
              MRN: {item.mrn} {item.cancer_type ? `· ${item.cancer_type}` : ""}
            </Text>
          </Pressable>
        )}
      />
    </View>
  );
}