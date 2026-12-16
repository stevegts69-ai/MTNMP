import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useEffect, useState } from "react";
import { FlatList, KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useHeaderHeight } from "@react-navigation/elements";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "../../components/AppTextInput";
import {
  addChatMember,
  createDirectChannel,
  findDirectChannelWithMember,
  type ChatChannel,
  type ChatProfile,
  type ChatStackParamList,
} from "../../lib/chat";
import { supabase } from "../../lib/supabase";
import { useAuthStore } from "../../store/authStore";
import { useChatStore } from "../../store/chatStore";
import { useTheme } from "../../theme/useTheme";

type Props = NativeStackScreenProps<ChatStackParamList, "ChatColleaguePicker">;

interface Colleague {
  id: string;
  full_name: string;
  role: string;
}

function displayRole(role: string): string {
  const labels: Record<string, string> = {
    physician: "Physician",
    radiologist: "Radiologist",
    nuclear_med_physicist: "Nuclear medicine physicist",
    admin: "Administrator",
  };
  return labels[role] ?? role.replaceAll("_", " ");
}

export default function ChatColleaguePickerScreen({ route, navigation }: Props) {
  const { channelId } = route.params;
  const { tokens } = useTheme();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const profile = useAuthStore((state) => state.profile);
  const startUnreadTracking = useChatStore((state) => state.startUnreadTracking);
  const onlineUserIds = useChatStore((state) => state.onlineUserIds);
  const [query, setQuery] = useState("");
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!profile?.credential_verified || !profile.is_active) {
      setLoading(false);
      return () => { cancelled = true; };
    }

    setLoading(true);
    setError(null);
    let request = supabase
      .from("profiles")
      .select("id, full_name, role")
      .eq("institution_id", profile.institution_id)
      .eq("credential_verified", true)
      .eq("is_active", true)
      .neq("id", profile.id)
      .order("full_name", { ascending: true })
      .limit(50);
    const trimmedQuery = query.trim();
    if (trimmedQuery) request = request.ilike("full_name", `%${trimmedQuery}%`);

    void request.then(({ data, error: queryError }) => {
      if (cancelled) return;
      if (queryError) {
        setError("Colleague names are unavailable under the current profile access policy.");
        setColleagues([]);
      } else {
        setColleagues((data ?? []) as Colleague[]);
      }
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [profile, query]);

  const selectColleague = async (colleague: Colleague) => {
    if (!profile) return;
    setBusyId(colleague.id);
    setError(null);
    try {
      let channel: ChatChannel;
      if (channelId) {
        const { data, error: channelError } = await supabase
          .from("chat_channels")
          .select("*")
          .eq("id", channelId)
          .single();
        if (channelError || !data) throw new Error("Unable to load this channel.");
        channel = data as ChatChannel;
        await addChatMember(channel, colleague.id, profile as ChatProfile);
        await startUnreadTracking(profile as ChatProfile);
        navigation.goBack();
      } else {
        channel = await findDirectChannelWithMember(profile as ChatProfile, colleague.id)
          ?? await createDirectChannel(profile as ChatProfile, colleague.id);
        await startUnreadTracking(profile as ChatProfile);
        navigation.replace("ChatThread", { channelId: channel.id });
      }
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to open this conversation.");
    } finally {
      setBusyId(null);
    }
  };

  if (!profile?.credential_verified || !profile.is_active) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg px-8">
        <Text className="text-center text-base font-semibold text-clinical-primary">
          Chat is available after credential verification.
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-clinical-bg px-4 pt-4"
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
      style={{ paddingBottom: insets.bottom }}
    >
      <AppTextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search colleagues by name"
        autoCapitalize="words"
        autoCorrect={false}
        className="mb-3 rounded-lg border border-clinical-border-strong bg-clinical-card px-4 py-3"
      />
      {error ? (
        <View className="mb-3 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
          <Text className="text-sm text-clinical-danger-text">{error}</Text>
        </View>
      ) : null}
      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ThemedActivityIndicator />
        </View>
      ) : (
        <FlatList
          data={colleagues}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text className="mt-8 text-center text-sm text-clinical-text-muted">
              {error ? "" : "No colleagues found."}
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              disabled={busyId !== null}
              onPress={() => void selectColleague(item)}
              className="mb-2 min-h-16 flex-row items-center rounded-lg border border-clinical-border bg-clinical-card px-4 py-3"
            >
              <View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-clinical-primary-surface">
                {busyId === item.id ? (
                  <ThemedActivityIndicator size="small" />
                ) : (
                  <Ionicons name="person-outline" size={19} color={tokens.primary} />
                )}
              </View>
              <View className="flex-1">
                <View className="flex-row items-center">
                  <Text className="text-sm font-semibold text-clinical-text-strongest">{item.full_name}</Text>
                  {onlineUserIds.includes(item.id) ? (
                    <View className="ml-2 h-2 w-2 rounded-full bg-clinical-online" />
                  ) : null}
                </View>
                <Text className="mt-1 text-xs text-clinical-text-muted">{displayRole(item.role)}</Text>
              </View>
              <Ionicons name="chevron-forward" size={17} color={tokens.textFaint} />
            </Pressable>
          )}
          contentContainerStyle={{ paddingBottom: 24 }}
        />
      )}
    </KeyboardAvoidingView>
  );
}