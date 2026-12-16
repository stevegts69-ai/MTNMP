import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useCallback, useEffect, useState } from "react";
import { Image, Modal, Pressable, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { useTheme } from "../../theme/useTheme";

const SIGNED_URL_TTL_SECONDS = 600;
const SIGNED_URL_REFRESH_MARGIN_MS = 30_000;

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();

async function getSignedPhotoUrl(
  path: string,
  viewerId: string,
  refresh = false
): Promise<string> {
  const cacheKey = `${viewerId}:${path}`;
  const cached = signedUrlCache.get(cacheKey);
  if (
    !refresh &&
    cached &&
    cached.expiresAt - SIGNED_URL_REFRESH_MARGIN_MS > Date.now()
  ) {
    return cached.url;
  }

  const { data, error } = await supabase.storage
    .from("chat-attachments")
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) throw new Error("Unable to load photo.");

  signedUrlCache.set(cacheKey, {
    url: data.signedUrl,
    expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
  });
  return data.signedUrl;
}

export default function ChatPhoto({
  attachmentPath,
  viewerId,
}: {
  attachmentPath: string;
  viewerId: string;
}) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [refreshAttempted, setRefreshAttempted] = useState(false);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [thumbnailSize, setThumbnailSize] = useState({ width: 240, height: 180 });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setUnavailable(false);
    setRefreshAttempted(false);
    setSignedUrl(null);
    void getSignedPhotoUrl(attachmentPath, viewerId)
      .then((url) => {
        if (active) setSignedUrl(url);
      })
      .catch(() => {
        if (active) {
          setUnavailable(true);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [attachmentPath, viewerId]);

  const refreshUrl = useCallback(async () => {
    try {
      const url = await getSignedPhotoUrl(attachmentPath, viewerId, true);
      setSignedUrl(url);
      setUnavailable(false);
      setLoading(true);
      return url;
    } catch {
      setUnavailable(true);
      setLoading(false);
      return null;
    }
  }, [attachmentPath, viewerId]);

  const openViewer = async () => {
    const url = await getSignedPhotoUrl(attachmentPath, viewerId).catch(() => null);
    if (!url) {
      setUnavailable(true);
      return;
    }
    setViewerUrl(url);
    setViewerVisible(true);
  };

  const handleImageError = () => {
    if (!refreshAttempted) {
      setRefreshAttempted(true);
      void refreshUrl();
    } else {
      setUnavailable(true);
      setLoading(false);
    }
  };

  const handleViewerImageError = async () => {
    if (!refreshAttempted) {
      setRefreshAttempted(true);
      const refreshedUrl = await refreshUrl();
      if (refreshedUrl) setViewerUrl(refreshedUrl);
    } else {
      setUnavailable(true);
      setLoading(false);
    }
  };

  const maxWidth = Math.max(window.width - 100, 160);
  const imageWidth = Math.min(thumbnailSize.width, maxWidth);
  const imageHeight = Math.min(thumbnailSize.height, 300, imageWidth * thumbnailSize.height / thumbnailSize.width);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unavailable ? "Photo unavailable" : "Open shared photo"}
        disabled={unavailable || loading}
        onPress={() => void openViewer()}
        className="mt-2 overflow-hidden rounded-lg bg-clinical-surface-alt"
        style={{ width: imageWidth, height: imageHeight }}
      >
        {signedUrl && !unavailable ? (
          <Image
            source={{ uri: signedUrl }}
            resizeMode="contain"
            className="h-full w-full"
            onLoad={({ nativeEvent }) => {
              const { width, height } = nativeEvent.source;
              if (width > 0 && height > 0) setThumbnailSize({ width, height });
              setRefreshAttempted(false);
              setLoading(false);
            }}
            onError={handleImageError}
          />
        ) : null}
        {loading && !unavailable ? (
          <View className="absolute inset-0 items-center justify-center bg-clinical-surface-alt">
            <ThemedActivityIndicator size="small" />
          </View>
        ) : null}
        {unavailable ? (
          <View className="absolute inset-0 items-center justify-center bg-clinical-surface-alt">
            <Ionicons name="image-outline" size={22} color={tokens.textFaint} />
            <Text className="mt-1 text-xs text-clinical-text-muted">Photo unavailable</Text>
          </View>
        ) : null}
      </Pressable>

      <Modal
        visible={viewerVisible}
        animationType="fade"
        onRequestClose={() => setViewerVisible(false)}
      >
        <View className="flex-1 bg-clinical-photo-viewer" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View className="h-12 flex-row items-center justify-end px-4">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              onPress={() => setViewerVisible(false)}
              className="h-10 w-10 items-center justify-center"
            >
              <Ionicons name="close" size={28} color={tokens.textInverse} />
            </Pressable>
          </View>
          <View className="flex-1 items-center justify-center">
            {unavailable || !viewerUrl ? (
              <Text className="text-sm text-clinical-text-inverse">Photo unavailable</Text>
            ) : (
              <Image
                source={{ uri: viewerUrl }}
                resizeMode="contain"
                className="h-full w-full"
                onLoad={() => setRefreshAttempted(false)}
                onError={() => void handleViewerImageError()}
              />
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}
