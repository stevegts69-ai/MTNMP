import React, { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "./AppTextInput";
import ThemedActivityIndicator from "./ThemedActivityIndicator";
import { supabase } from "../lib/supabase";
import { useAuthStore } from "../store/authStore";
import { useTheme } from "../theme/useTheme";

export interface ColleagueOption {
  id: string;
  full_name: string;
  role: string;
}

const EMPTY_IDS: string[] = [];

interface Props {
  visible: boolean;
  title: string;
  multiSelect?: boolean;
  includeSelf?: boolean;
  excludedIds?: string[];
  initialSelectedIds?: string[];
  onCancel: () => void;
  onConfirm: (selectedIds: string[]) => void;
}

function roleLabel(role: string): string {
  const labels: Record<string, string> = {
    physician: "Physician",
    radiologist: "Radiologist",
    nuclear_med_physicist: "Nuclear medicine physicist",
    admin: "Administrator",
  };
  return labels[role] ?? role.replaceAll("_", " ");
}

export default function ColleaguePickerModal({
  visible,
  title,
  multiSelect = true,
  includeSelf = false,
  excludedIds = EMPTY_IDS,
  initialSelectedIds = EMPTY_IDS,
  onCancel,
  onConfirm,
}: Props) {
  const profile = useAuthStore((state) => state.profile);
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [colleagues, setColleagues] = useState<ColleagueOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setQuery("");
    setSelectedIds(initialSelectedIds);
    setError(null);
  }, [initialSelectedIds, visible]);

  useEffect(() => {
    if (!visible) return;
    if (!profile?.credential_verified || !profile.is_active) {
      setColleagues([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    let request = supabase
      .from("profiles")
      .select("id, full_name, role")
      .eq("institution_id", profile.institution_id)
      .eq("credential_verified", true)
      .eq("is_active", true)
      .order("full_name", { ascending: true })
      .limit(100);
    if (!includeSelf) request = request.neq("id", profile.id);
    const trimmedQuery = query.trim();
    if (trimmedQuery) request = request.ilike("full_name", `%${trimmedQuery}%`);
    void request.then(({ data, error: queryError }) => {
      if (cancelled) return;
      if (queryError) {
        setError("Colleague list is unavailable. Please try again.");
        setColleagues([]);
      } else {
        setColleagues((data ?? []) as ColleagueOption[]);
      }
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [includeSelf, profile, query, visible]);

  const excluded = useMemo(() => new Set(excludedIds), [excludedIds]);
  const options = colleagues.filter((item) => !excluded.has(item.id));

  const toggleSelection = (id: string) => {
    if (!multiSelect) {
      setSelectedIds([id]);
      return;
    }
    setSelectedIds((current) => current.includes(id)
      ? current.filter((selectedId) => selectedId !== id)
      : [...current, id]);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View className="flex-1 justify-end bg-clinical-overlay">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          className="max-h-[88%] rounded-t-2xl bg-clinical-card"
          style={{ paddingBottom: Math.max(insets.bottom, 24) }}
        >
          <View className="flex-row items-center border-b border-clinical-border-soft px-4 py-4">
            <Text className="flex-1 text-base font-semibold text-clinical-text-strongest">{title}</Text>
            <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel="Close colleague picker">
              <Ionicons name="close" size={22} color={tokens.textMuted} />
            </Pressable>
          </View>
          <View className="px-4 pt-3">
            <AppTextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search colleagues by name"
              autoCapitalize="words"
              autoCorrect={false}
              className="rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
            />
            {error ? <Text className="mt-2 text-sm text-clinical-danger">{error}</Text> : null}
          </View>
          {loading ? (
            <View className="min-h-40 items-center justify-center"><ThemedActivityIndicator /></View>
          ) : (
            <FlatList
              data={options}
              keyExtractor={(item) => item.id}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 24) }}
              ListEmptyComponent={
                <Text className="py-6 text-center text-sm text-clinical-text-muted">
                  {error ? "" : "No colleagues found."}
                </Text>
              }
              renderItem={({ item }) => {
                const selected = selectedIds.includes(item.id);
                return (
                  <Pressable
                    onPress={() => toggleSelection(item.id)}
                    className="mb-2 min-h-16 flex-row items-center rounded-lg border border-clinical-border bg-clinical-card px-4 py-3"
                  >
                    <View className="flex-1">
                      <Text className="text-sm font-semibold text-clinical-text-strongest">{item.full_name}</Text>
                      <Text className="mt-1 text-xs text-clinical-text-muted">{roleLabel(item.role)}</Text>
                    </View>
                    <Ionicons
                      name={selected ? "checkmark-circle" : "ellipse-outline"}
                      size={22}
                      color={selected ? tokens.primary : tokens.textFaint}
                    />
                  </Pressable>
                );
              }}
            />
          )}
          <View className="flex-row border-t border-clinical-border-soft px-4 pt-3">
            <Pressable onPress={onCancel} className="mr-3 flex-1 items-center rounded-lg border border-clinical-border-strong py-3">
              <Text className="font-medium text-clinical-text-body">Cancel</Text>
            </Pressable>
            <Pressable
              disabled={selectedIds.length === 0}
              onPress={() => onConfirm(selectedIds)}
              className={`flex-1 items-center rounded-lg py-3 ${selectedIds.length ? "bg-clinical-primary" : "bg-clinical-surface-alt"}`}
            >
              <Text className={selectedIds.length ? "font-semibold text-clinical-primary-contrast" : "font-semibold text-clinical-text-muted"}>
                {multiSelect ? `Select (${selectedIds.length})` : "Select colleague"}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}
