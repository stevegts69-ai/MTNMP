import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Image, KeyboardAvoidingView, Keyboard, Modal, Platform, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import * as ImagePicker from "expo-image-picker";
import { decode } from "base64-arraybuffer";
import {
  begin as beginExternalActivity,
  end as endExternalActivity,
} from "../../lib/externalActivity";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { useHeaderHeight } from "@react-navigation/elements";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppTextInput from "../../components/AppTextInput";
import { logAudit } from "../../lib/audit";
import type {
  ChatChannel,
  ChatMessage,
  ChatRecordReferenceType,
  ChatStackParamList,
} from "../../lib/chat";
import { supabase } from "../../lib/supabase";
import { useAuthStore } from "../../store/authStore";
import { useChatStore } from "../../store/chatStore";
import ChatRecordShareModal from "./ChatRecordShareModal";
import ChatSharedRecordCard, { type SharedRecordData } from "./ChatSharedRecordCard";
import ChatPhoto from "./ChatPhoto";
import { useTheme } from "../../theme/useTheme";
import { colorToRgba } from "../../theme/tokens";

type Props = NativeStackScreenProps<ChatStackParamList, "ChatThread">;

interface MessageRow {
  id: string;
  channel_id: string;
  institution_id: string;
  sender_id: string;
  body: string;
  ref_type: ChatRecordReferenceType | null;
  ref_id: string | null;
  attachment_path: string | null;
  attachment_type: "image" | null;
  created_at: string;
}

const PAGE_SIZE = 50;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
type PhotoPickerResult = Awaited<ReturnType<typeof ImagePicker.launchImageLibraryAsync>>;
const COMPOSER_MENU_ITEMS = [{
  key: "share-record",
  label: "Share a record",
  action: "share-record",
}, {
  key: "photo",
  label: "Photo",
  action: "photo",
}] as const;

type ComposerMenuAction = (typeof COMPOSER_MENU_ITEMS)[number]["action"];

interface PendingPhoto {
  bytes: ArrayBuffer;
  contentType: "image/jpeg" | "image/png" | "image/webp";
  extension: "jpg" | "png" | "webp";
  messageId: string;
  uri: string;
}

function formatRole(role: string): string {
  const labels: Record<string, string> = {
    physician: "Physician",
    radiologist: "Radiologist",
    nuclear_med_physicist: "Nuclear medicine physicist",
    admin: "Administrator",
  };
  return labels[role] ?? role.replaceAll("_", " ");
}

function formatMessageTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function ChatThreadScreen({ route, navigation }: Props) {
  const { tokens } = useTheme();
  const { channelId } = route.params;
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const profile = useAuthStore((state) => state.profile);
  const markRead = useChatStore((state) => state.markRead);
  const setActiveChannel = useChatStore((state) => state.setActiveChannel);
  const [channel, setChannel] = useState<ChatChannel | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [composerMenuVisible, setComposerMenuVisible] = useState(false);
  const [shareModalVisible, setShareModalVisible] = useState(false);
  const [photoPreviewVisible, setPhotoPreviewVisible] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState<PendingPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [sendingPhoto, setSendingPhoto] = useState(false);
  const [uploadedPhotoPath, setUploadedPhotoPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientName, setPatientName] = useState<string | null>(null);
  const [directTitle, setDirectTitle] = useState<string | null>(null);
  const [colleagueNames, setColleagueNames] = useState<Record<string, string>>({});
  const [typingUserId, setTypingUserId] = useState<string | null>(null);
  const loadingOlderRef = useRef(false);
  const messageListRef = useRef<FlatList<ChatMessage>>(null);
  const threadChannelRef = useRef<RealtimeChannel | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingBroadcastAtRef = useRef(0);

  useEffect(() => {
    const subscription = Keyboard.addListener("keyboardDidShow", () => {
      messageListRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
    return () => subscription.remove();
  }, []);

  const hydrateMessages = useCallback(async (rows: MessageRow[]): Promise<ChatMessage[]> => {
    if (!profile || rows.length === 0) return [];
    const senderIds = [...new Set(rows.map((row) => row.sender_id))];
    const colleagueIds = senderIds.filter((senderId) => senderId !== profile.id);
    const { data: senders, error: senderError } = colleagueIds.length
      ? await supabase
          .from("profiles")
          .select("id, full_name, role")
          .eq("institution_id", profile.institution_id)
          .in("id", colleagueIds)
      : { data: [], error: null };
    if (senderError) {
      throw new Error("Unable to read colleague names with the current profile access policy.");
    }
    if ((senders ?? []).length !== colleagueIds.length) {
      throw new Error("Unable to read colleague names with the current profile access policy.");
    }
    setColleagueNames((current) => ({
      ...current,
      [profile.id]: profile.full_name,
      ...Object.fromEntries(
        (senders ?? []).map((sender) => [sender.id as string, sender.full_name as string])
      ),
    }));
    const sendersById = new Map<string, { name: string; role: string }>([
      [profile.id, { name: profile.full_name, role: profile.role }],
      ...(senders ?? []).map((sender) => [
        sender.id as string,
        { name: sender.full_name as string, role: sender.role as string },
      ] as const),
    ]);

    return rows.map((row) => {
      const sender = sendersById.get(row.sender_id);
      return {
        ...row,
        senderName: sender?.name ?? "Colleague",
        senderRole: sender ? formatRole(sender.role) : "",
      };
    });
  }, [profile]);

  const loadInitial = useCallback(async () => {
    if (!profile?.credential_verified || !profile.is_active) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data: channelData, error: channelError } = await supabase
        .from("chat_channels")
        .select("*")
        .eq("id", channelId)
        .single();
      if (channelError || !channelData) throw new Error("Unable to load this channel.");
      const loadedChannel = channelData as ChatChannel;
      setChannel(loadedChannel);

      if (loadedChannel.patient_id) {
        const { data: patient, error: patientError } = await supabase
          .from("patients")
          .select("full_name")
          .eq("id", loadedChannel.patient_id)
          .maybeSingle();
        if (patientError) throw new Error("Unable to load the patient record.");
        setPatientName(patient?.full_name as string | null ?? null);
      } else {
        setPatientName(null);
      }

      const { data: members, error: membersError } = await supabase
        .from("chat_members")
        .select("user_id")
        .eq("channel_id", channelId);
      if (membersError) throw new Error("Unable to load conversation members.");
      const colleagueIds = (members ?? [])
        .map((member) => member.user_id as string)
        .filter((userId) => userId !== profile.id);
      const { data: colleagues, error: colleaguesError } = colleagueIds.length
        ? await supabase
            .from("profiles")
            .select("id, full_name")
            .eq("institution_id", profile.institution_id)
            .in("id", colleagueIds)
        : { data: [], error: null };
      if (colleaguesError) {
        throw new Error("Unable to read colleague names with the current profile access policy.");
      }
      if ((colleagues ?? []).length !== colleagueIds.length) {
        throw new Error("Unable to read colleague names with the current profile access policy.");
      }
      setColleagueNames((current) => ({
        ...current,
        ...Object.fromEntries(
          (colleagues ?? []).map((colleague) => [
            colleague.id as string,
            colleague.full_name as string,
          ])
        ),
      }));
      setDirectTitle(
        loadedChannel.kind === "direct"
          ? (colleagues ?? []).map((colleague) => colleague.full_name as string).join(", ")
          : null
      );

      const { data: page, error: messageError } = await supabase
        .from("chat_messages")
        .select("id, channel_id, institution_id, sender_id, body, ref_type, ref_id, attachment_path, attachment_type, created_at")
        .eq("channel_id", channelId)
        .order("created_at", { ascending: false })
        .limit(PAGE_SIZE);
      if (messageError) throw new Error("Unable to load messages.");
      const hydrated = await hydrateMessages((page ?? []) as MessageRow[]);
      setMessages((current) => {
        const merged = new Map(current.map((message) => [message.id, message]));
        for (const message of hydrated) merged.set(message.id, message);
        return [...merged.values()].sort((first, second) =>
          second.created_at.localeCompare(first.created_at)
        );
      });
      setHasMore(hydrated.length === PAGE_SIZE);
      await markRead(channelId, profile.id);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load this conversation.");
    } finally {
      setLoading(false);
    }
  }, [channelId, hydrateMessages, markRead, profile]);

  useEffect(() => {
    setActiveChannel(channelId);
    void loadInitial();

    if (!profile?.credential_verified || !profile.is_active) {
      return () => setActiveChannel(null);
    }

    const subscription = supabase
      .channel(`chat-thread:${channelId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
          filter: `channel_id=eq.${channelId}`,
        },
        (payload) => {
          const row = payload.new as MessageRow;
          void hydrateMessages([row])
            .then(([message]) => {
              if (!message) return;
              setMessages((current) => [
                message,
                ...current.filter((item) => item.id !== message.id),
              ]);
              void markRead(channelId, profile.id);
            })
            .catch(() => setError("A new message could not be displayed."));
        }
      )
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const senderId = (payload as { user_id?: unknown }).user_id;
        if (typeof senderId !== "string" || senderId === profile.id) return;
        setTypingUserId(senderId);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => {
          setTypingUserId(null);
          typingTimeoutRef.current = null;
        }, 4000);
      })
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setError("Live chat updates are temporarily unavailable.");
        }
      });
    threadChannelRef.current = subscription;

    return () => {
      setActiveChannel(null);
      if (threadChannelRef.current === subscription) threadChannelRef.current = null;
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      setTypingUserId(null);
      void supabase.removeChannel(subscription);
    };
  }, [channelId, hydrateMessages, loadInitial, markRead, profile, setActiveChannel]);

  const loadOlder = useCallback(async () => {
    if (loadingOlderRef.current || !hasMore || messages.length === 0) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    const oldest = messages[messages.length - 1]?.created_at;
    try {
      if (!oldest) return;
      const { data, error: queryError } = await supabase
        .from("chat_messages")
        .select("id, channel_id, institution_id, sender_id, body, ref_type, ref_id, attachment_path, attachment_type, created_at")
        .eq("channel_id", channelId)
        .lt("created_at", oldest)
        .order("created_at", { ascending: false })
        .limit(PAGE_SIZE);
      if (queryError) throw new Error("Unable to load older messages.");
      const older = await hydrateMessages((data ?? []) as MessageRow[]);
      setMessages((current) => {
        const existingIds = new Set(current.map((item) => item.id));
        return [...current, ...older.filter((item) => !existingIds.has(item.id))];
      });
      setHasMore(older.length === PAGE_SIZE);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load older messages.");
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [channelId, hasMore, hydrateMessages, messages]);

  const retryMessage = useCallback(async (message: ChatMessage) => {
    if (!profile) return;
    setMessages((current) => current.map((item) =>
      item.id === message.id ? { ...item, delivery: "sending" } : item
    ));
    const { data, error: insertError } = await supabase
      .from("chat_messages")
      .insert({
        channel_id: channelId,
        institution_id: profile.institution_id,
        sender_id: profile.id,
        body: message.body,
        ref_type: message.ref_type,
        ref_id: message.ref_id,
        attachment_path: message.attachment_path,
        attachment_type: message.attachment_type,
      })
      .select("id, channel_id, institution_id, sender_id, body, ref_type, ref_id, attachment_path, attachment_type, created_at")
      .single();
    if (insertError || !data) {
      setMessages((current) => current.map((item) =>
        item.id === message.id ? { ...item, delivery: "failed" } : item
      ));
      return;
    }
    if (message.ref_type && message.ref_id) {
      await logAudit({
        userId: profile.id,
        institutionId: profile.institution_id,
        action: "create",
        tableName: "chat_messages",
        recordId: data.id as string,
      });
    }
    const [saved] = await hydrateMessages([data as MessageRow]);
    setMessages((current) => [
      saved,
      ...current.filter((item) => item.id !== message.id && item.id !== saved.id),
    ]);
    await markRead(channelId, profile.id);
  }, [channelId, hydrateMessages, markRead, profile]);

  const handleDraftChange = useCallback((value: string) => {
    setDraft(value);
    if (!profile || !value.trim()) return;

    const activeChannel = threadChannelRef.current;
    const now = Date.now();
    if (!activeChannel || now - lastTypingBroadcastAtRef.current < 2000) return;
    lastTypingBroadcastAtRef.current = now;
    void activeChannel
      .send({
        type: "broadcast",
        event: "typing",
        payload: { user_id: profile.id },
      })
      .then((status) => {
        if (status !== "ok") setError("Typing status is temporarily unavailable.");
      })
      .catch(() => setError("Typing status is temporarily unavailable."));
  }, [profile]);

  const sendMessage = useCallback(async () => {
    if (!profile || !draft.trim() || draft.length > 4000 || !channel) return;
    const body = draft.trim();
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      channel_id: channelId,
      institution_id: profile.institution_id,
      sender_id: profile.id,
      body,
      ref_type: null,
      ref_id: null,
      attachment_path: null,
      attachment_type: null,
      created_at: new Date().toISOString(),
      senderName: profile.full_name,
      senderRole: formatRole(profile.role),
      delivery: "sending",
    };
    setDraft("");
    setMessages((current) => [optimistic, ...current]);

    const { data, error: insertError } = await supabase
      .from("chat_messages")
      .insert({
        channel_id: channel.id,
        institution_id: profile.institution_id,
        sender_id: profile.id,
        body,
      })
      .select("id, channel_id, institution_id, sender_id, body, ref_type, ref_id, attachment_path, attachment_type, created_at")
      .single();
    if (insertError || !data) {
      setMessages((current) => current.map((item) =>
        item.id === optimistic.id ? { ...item, delivery: "failed" } : item
      ));
      return;
    }

    const [saved] = await hydrateMessages([data as MessageRow]);
    setMessages((current) => [
      saved,
      ...current.filter((item) => item.id !== optimistic.id && item.id !== saved.id),
    ]);
    await markRead(channelId, profile.id);
  }, [channel, channelId, draft, hydrateMessages, markRead, profile]);

  const sendSharedRecord = useCallback(async (
    referenceType: ChatRecordReferenceType,
    referenceId: string,
    body: string
  ) => {
    if (!profile || !channel) throw new Error("Conversation is unavailable.");
    const { data, error: insertError } = await supabase
      .from("chat_messages")
      .insert({
        channel_id: channel.id,
        institution_id: profile.institution_id,
        sender_id: profile.id,
        body,
        ref_type: referenceType,
        ref_id: referenceId,
      })
      .select("id, channel_id, institution_id, sender_id, body, ref_type, ref_id, attachment_path, attachment_type, created_at")
      .single();
    if (insertError || !data) throw new Error("Unable to share this record.");

    await logAudit({
      userId: profile.id,
      institutionId: profile.institution_id,
      action: "create",
      tableName: "chat_messages",
      recordId: data.id as string,
    });
    const saved: ChatMessage = {
      ...(data as MessageRow),
      senderName: profile.full_name,
      senderRole: formatRole(profile.role),
    };
    setMessages((current) => [
      saved,
      ...current.filter((item) => item.id !== saved.id),
    ]);
    await markRead(channelId, profile.id);
  }, [channel, channelId, markRead, profile]);

  const handlePhotoPickerResult = useCallback((result: PhotoPickerResult) => {
    if (result.canceled || !result.assets[0]) return;

    const asset = result.assets[0];
    const imageTypes = {
      "image/jpeg": { contentType: "image/jpeg", extension: "jpg" },
      "image/png": { contentType: "image/png", extension: "png" },
      "image/webp": { contentType: "image/webp", extension: "webp" },
    } as const;
    const imageType = asset.mimeType
      ? imageTypes[asset.mimeType as keyof typeof imageTypes]
      : undefined;
    if (!imageType) {
      setPhotoError("Choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (asset.fileSize !== undefined && asset.fileSize > MAX_PHOTO_BYTES) {
      setPhotoError("Choose an image no larger than 5 MB.");
      return;
    }
    if (!asset.base64) {
      setPhotoError("Unable to read this photo. Please choose another image.");
      return;
    }

    const bytes = decode(asset.base64);
    if ((asset.fileSize ?? bytes.byteLength) > MAX_PHOTO_BYTES) {
      setPhotoError("Choose an image no larger than 5 MB.");
      return;
    }

    setPendingPhoto({
      bytes,
      contentType: imageType.contentType,
      extension: imageType.extension,
      messageId: Crypto.randomUUID(),
      uri: asset.uri,
    });
    setUploadedPhotoPath(null);
    setPhotoPreviewVisible(true);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    let active = true;
    void ImagePicker.getPendingResultAsync()
      .then((result) => {
        if (!active || !result) return;
        if ("code" in result) {
          setPhotoError("Unable to recover the selected photo. Please choose it again.");
          return;
        }
        handlePhotoPickerResult(result);
      })
      .catch(() => {
        if (active) {
          setPhotoError("Unable to recover the selected photo. Please choose it again.");
        }
      });
    return () => {
      active = false;
    };
  }, [handlePhotoPickerResult]);

  const pickPhoto = useCallback(async () => {
    setPhotoError(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPhotoError("Photo library permission is required to choose a photo.");
        return;
      }

      beginExternalActivity("photo-library-picker");
      try {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          exif: false,
          quality: 0.7,
          base64: true,
        });
        handlePhotoPickerResult(result);
      } finally {
        endExternalActivity();
      }
    } catch {
      setPhotoError("Unable to choose this photo. Please try again.");
    }
  }, [handlePhotoPickerResult]);

  const sendPhoto = useCallback(async () => {
    if (!profile || !channel || !pendingPhoto || sendingPhoto) return;
    setSendingPhoto(true);
    setPhotoError(null);
    try {
      const path = uploadedPhotoPath
        ?? `${channel.id}/${pendingPhoto.messageId}.${pendingPhoto.extension}`;
      if (!uploadedPhotoPath) {
        const { error: uploadError } = await supabase.storage
          .from("chat-attachments")
          .upload(path, pendingPhoto.bytes, {
            contentType: pendingPhoto.contentType,
            upsert: false,
          });
        if (uploadError) throw new Error("Unable to upload photo.");
        setUploadedPhotoPath(path);
      }

      const insertMessage = () => supabase
        .from("chat_messages")
        .insert({
          id: pendingPhoto.messageId,
          channel_id: channel.id,
          institution_id: profile.institution_id,
          sender_id: profile.id,
          body: "Shared a photo",
          attachment_path: path,
          attachment_type: "image",
        })
        .select("id, channel_id, institution_id, sender_id, body, ref_type, ref_id, attachment_path, attachment_type, created_at")
        .single();

      const { data: inserted, error: insertError } = await insertMessage();
      let savedRow = inserted;
      if (insertError || !inserted) {
        const { data: existing } = await supabase
          .from("chat_messages")
          .select("id, channel_id, institution_id, sender_id, body, ref_type, ref_id, attachment_path, attachment_type, created_at")
          .eq("id", pendingPhoto.messageId)
          .maybeSingle();
        if (!existing) throw new Error("Unable to send photo.");
        savedRow = existing;
      }
      if (!savedRow) throw new Error("Unable to send photo.");

      await logAudit({
        userId: profile.id,
        institutionId: profile.institution_id,
        action: "create",
        tableName: "chat_messages",
        recordId: savedRow.id as string,
      });
      const savedMessage: ChatMessage = {
        ...(savedRow as MessageRow),
        senderName: profile.full_name,
        senderRole: formatRole(profile.role),
      };
      setMessages((current) => [
        savedMessage,
        ...current.filter((item) => item.id !== savedMessage.id),
      ]);
      await markRead(channelId, profile.id);
      setPhotoPreviewVisible(false);
      setPendingPhoto(null);
      setUploadedPhotoPath(null);
    } catch {
      setPhotoError("Photo could not be sent. Check your connection and try again.");
    } finally {
      setSendingPhoto(false);
    }
  }, [
    channel,
    channelId,
    markRead,
    pendingPhoto,
    profile,
    sendingPhoto,
    uploadedPhotoPath,
  ]);

  const handleComposerMenuAction = (action: ComposerMenuAction) => {
    setComposerMenuVisible(false);
    if (action === "share-record") setShareModalVisible(true);
    else void pickPhoto();
  };

  const openSharedRecord = useCallback((record: SharedRecordData, referenceId: string) => {
    const parent = navigation.getParent();
    if (record.type === "toxicity_alert") {
      parent?.navigate("Patients", {
        screen: "PatientDetail",
        params: { patientId: record.patientId },
      });
    } else if (record.type === "lab_trend") {
      parent?.navigate("Patients", {
        screen: "PatientMetabolic",
        params: { patientId: record.patientId },
      });
    } else if (record.type === "treatment_cycle") {
      parent?.navigate("Patients", {
        screen: "TreatmentLogDetail",
        params: { treatmentLogId: referenceId },
      });
    } else {
      parent?.navigate("Patients", {
        screen: "DischargeChecklist",
        params: { patientId: record.patientId },
      });
    }
  }, [navigation]);

  const threadTitle = useMemo(() => {
    if (!channel) return "Chat";
    if (channel.kind === "patient") return patientName ?? "Patient thread";
    if (channel.kind === "direct") return directTitle || "Direct message";
    return channel.name ?? "Team discussion";
  }, [channel, directTitle, patientName]);
  const typingName = typingUserId ? colleagueNames[typingUserId] : null;

  useEffect(() => {
    navigation.setOptions({
      title: threadTitle,
      headerRight: () => (
        <View className="flex-row items-center gap-4">
          {channel?.kind === "patient" && channel.patient_id ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.getParent()?.navigate("Patients", {
                screen: "PatientDetail",
                params: { patientId: channel.patient_id },
              })}
            >
              <Text className="text-sm font-semibold text-clinical-primary">Patient</Text>
            </Pressable>
          ) : null}
          {channel?.created_by === profile?.id && profile?.credential_verified === true ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add colleague"
              onPress={() => navigation.navigate("ChatColleaguePicker", { channelId })}
            >
              <Ionicons name="person-add-outline" size={21} color={tokens.primary} />
            </Pressable>
          ) : null}
        </View>
      ),
    });
  }, [channel, channelId, navigation, profile, threadTitle]);

  if (!profile?.credential_verified || !profile.is_active) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg px-8">
        <Text className="text-center text-base font-semibold text-clinical-primary">
          Chat is available after credential verification.
        </Text>
      </View>
    );
  }

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-clinical-bg">
        <ThemedActivityIndicator />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-clinical-bg"
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      {typingName ? (
        <Text className="px-4 pt-2 text-xs text-clinical-text-muted">
          Dr. {typingName} is typing…
        </Text>
      ) : null}
      {error ? (
        <View className="mx-4 mt-3 rounded-lg border border-clinical-danger-border bg-clinical-danger-surface p-3">
          <Text className="text-sm text-clinical-danger-text">{error}</Text>
        </View>
      ) : null}
      {photoError && !photoPreviewVisible ? (
        <Text className="px-4 pt-2 text-sm text-clinical-danger">{photoError}</Text>
      ) : null}
      <FlatList
        ref={messageListRef}
        inverted
        data={messages}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        onEndReached={loadOlder}
        onEndReachedThreshold={0.3}
        ListFooterComponent={
          hasMore ? (
            <Pressable onPress={loadOlder} disabled={loadingOlder} className="items-center py-4">
              {loadingOlder ? <ThemedActivityIndicator /> : <Text className="text-xs font-semibold text-clinical-primary">Load older messages</Text>}
            </Pressable>
          ) : null
        }
        ListEmptyComponent={
          <View className="items-center px-8 py-12">
            <Text className="text-sm text-clinical-text-muted">No messages yet.</Text>
          </View>
        }
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, flexGrow: 1 }}
        renderItem={({ item }) => {
          const ownMessage = item.sender_id === profile.id;
          return (
            <View className={`mb-3 max-w-[88%] rounded-lg border px-3 py-2 ${ownMessage ? "self-end border-clinical-primary bg-clinical-chat-mine" : "self-start border-clinical-border bg-clinical-chat-theirs"}`}>
              <Text
                className="text-xs font-semibold"
                style={{ color: ownMessage ? colorToRgba(tokens.bubbleMineText, 0.8) : tokens.primary }}
              >
                {item.senderName}{item.senderRole ? ` · ${item.senderRole}` : ""}
              </Text>
              {item.attachment_type === "image" && item.attachment_path ? (
                <ChatPhoto
                  attachmentPath={item.attachment_path}
                  viewerId={profile.id}
                />
              ) : item.ref_type && item.ref_id ? (
                <ChatSharedRecordCard
                  referenceType={item.ref_type}
                  referenceId={item.ref_id}
                  viewerId={profile.id}
                  body={item.body}
                  onOpen={openSharedRecord}
                />
              ) : (
                <Text
                  selectable
                  className="mt-1 text-sm"
                  style={{ color: ownMessage ? tokens.bubbleMineText : tokens.bubbleTheirsText }}
                >
                  {item.body}
                </Text>
              )}
              <View className="mt-1 flex-row items-center justify-end gap-2">
                {item.delivery === "failed" ? (
                  <Pressable onPress={() => void retryMessage(item)} accessibilityRole="button">
                    <Text className="text-xs font-semibold text-clinical-danger-text-medium">Failed, tap to retry</Text>
                  </Pressable>
                ) : item.delivery === "sending" ? (
                  <Text
                    className="text-xs"
                    style={{ color: ownMessage ? colorToRgba(tokens.bubbleMineText, 0.7) : tokens.textFaint }}
                  >
                    Sending...
                  </Text>
                ) : null}
                <Text
                  className="text-xs"
                  style={{ color: ownMessage ? colorToRgba(tokens.bubbleMineText, 0.7) : tokens.textFaint }}
                >
                  {formatMessageTime(item.created_at)}
                </Text>
              </View>
            </View>
          );
        }}
      />

      <View
        className="border-t border-clinical-border bg-clinical-card px-3 pt-2"
        style={{ paddingBottom: Math.max(insets.bottom, 8) }}
      >
        <View className="flex-row items-end gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open message options"
            onPress={() => setComposerMenuVisible(true)}
            className="h-11 w-11 items-center justify-center rounded-full border border-clinical-border-strong bg-clinical-card"
          >
            <Ionicons name="add" size={23} color={tokens.primary} />
          </Pressable>
          <AppTextInput
            value={draft}
            onChangeText={handleDraftChange}
            multiline
            maxLength={4000}
            textAlignVertical="top"
            placeholder="Write a message"
            className="max-h-28 min-h-11 flex-1 rounded-lg border border-clinical-border-strong bg-clinical-card px-3 py-2 text-sm"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={!draft.trim() || draft.length > 4000}
            onPress={() => void sendMessage()}
            className={`h-11 w-11 items-center justify-center rounded-full ${draft.trim() ? "bg-clinical-primary" : "bg-clinical-border-strong"}`}
          >
            <Ionicons name="send" size={17} color={tokens.primaryContrast} />
          </Pressable>
        </View>
        <Text className="mt-1 self-end text-xs text-clinical-text-faint">{draft.length}/4000</Text>
      </View>
      <Modal
        visible={composerMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setComposerMenuVisible(false)}
      >
        <Pressable
          className="flex-1 justify-end bg-clinical-overlay-soft px-4 pb-20"
          onPress={() => setComposerMenuVisible(false)}
          style={{ paddingBottom: Math.max(insets.bottom + 16, 80) }}
        >
          <View className="rounded-xl bg-clinical-card py-2">
            {COMPOSER_MENU_ITEMS.map((menuItem) => (
              <Pressable
                key={menuItem.key}
                onPress={() => handleComposerMenuAction(menuItem.action)}
                className="flex-row items-center px-4 py-4"
              >
                <Ionicons name="attach-outline" size={20} color={tokens.primary} />
                <Text className="ml-3 text-sm font-medium text-clinical-text-strong">{menuItem.label}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
      <ChatRecordShareModal
        visible={shareModalVisible}
        initialPatientId={channel?.kind === "patient" ? channel.patient_id : null}
        onCancel={() => setShareModalVisible(false)}
        onShare={sendSharedRecord}
      />
      <Modal
        visible={photoPreviewVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (sendingPhoto) return;
          setPhotoPreviewVisible(false);
          setPendingPhoto(null);
          setUploadedPhotoPath(null);
          setPhotoError(null);
        }}
      >
        <View className="flex-1 justify-end bg-clinical-overlay">
          <View
            className="rounded-t-2xl bg-clinical-card px-5 pt-4"
            style={{ paddingBottom: Math.max(insets.bottom + 16, 32) }}
          >
            <Text className="mb-3 text-base font-semibold text-clinical-primary">Share photo</Text>
            {pendingPhoto ? (
              <Image
                source={{ uri: pendingPhoto.uri }}
                resizeMode="contain"
                className="h-64 w-full rounded-lg bg-clinical-surface-alt"
              />
            ) : null}
            <Text className="mt-4 text-center text-sm text-clinical-text-secondary">
              Photos are visible to everyone in this conversation.
            </Text>
            {photoError ? (
              <Text className="mt-3 text-center text-sm text-clinical-danger">{photoError}</Text>
            ) : null}
            {sendingPhoto ? (
              <View className="mt-4 flex-row items-center justify-center">
                <ThemedActivityIndicator />
                <Text className="ml-2 text-sm text-clinical-text-secondary">Sending photo…</Text>
              </View>
            ) : (
              <View className="mt-4 flex-row gap-3">
                <Pressable
                  onPress={() => {
                    setPhotoPreviewVisible(false);
                    setPendingPhoto(null);
                    setUploadedPhotoPath(null);
                    setPhotoError(null);
                  }}
                  className="flex-1 items-center rounded-lg border border-clinical-border-strong py-3"
                >
                  <Text className="font-medium text-clinical-text-body">Cancel</Text>
                </Pressable>
                <Pressable
                  disabled={!pendingPhoto}
                  onPress={() => void sendPhoto()}
                  className="flex-1 items-center rounded-lg bg-clinical-primary py-3"
                >
                  <Text className="font-medium text-clinical-primary-contrast">
                    {photoError ? "Retry" : "Send"}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}