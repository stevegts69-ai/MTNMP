import React from "react";
import { Pressable, Text, View } from "react-native";
import { useThemeStore, type ThemeMode } from "../../store/themeStore";
import { useTheme } from "../../theme/useTheme";
import { themeTokens } from "../../theme/tokens";

const OPTIONS: { mode: ThemeMode; label: string }[] = [
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
  { mode: "xray", label: "X-ray" },
  { mode: "system", label: "Follow phone" },
];

export default function SettingsScreen() {
  const mode = useThemeStore((state) => state.mode);
  const setMode = useThemeStore((state) => state.setMode);
  const { tokens } = useTheme();

  return (
    <View className="flex-1 bg-clinical-bg px-4 pt-5">
      <Text className="mb-3 text-lg font-semibold text-clinical-text">Appearance</Text>
      <View className="overflow-hidden rounded-xl border border-clinical-border bg-clinical-surface">
        {OPTIONS.map((option, index) => {
          const preview = option.mode === "system" ? themeTokens.light : themeTokens[option.mode];
          const selected = mode === option.mode;
          return (
            <Pressable
              key={option.mode}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => void setMode(option.mode)}
              className={`flex-row items-center px-4 py-4 ${
                index > 0 ? "border-t border-clinical-border-soft" : ""
              }`}
            >
              <View
                className={`mr-3 h-9 w-12 flex-row overflow-hidden rounded-md border ${
                  selected ? "border-clinical-primary" : "border-clinical-border-strong"
                }`}
              >
                {option.mode === "system" ? (
                  <>
                    <View className="flex-1" style={{ backgroundColor: themeTokens.light.bg }} />
                    <View className="flex-1" style={{ backgroundColor: themeTokens.dark.bg }} />
                  </>
                ) : (
                  <View className="flex-1" style={{ backgroundColor: preview.bg }}>
                    <View
                      className="m-1 h-2 w-5 rounded-full"
                      style={{ backgroundColor: preview.primary }}
                    />
                    <View
                      className="mx-1 h-1 w-7 rounded-full"
                      style={{ backgroundColor: preview.textMuted }}
                    />
                  </View>
                )}
              </View>
              <Text className="flex-1 text-base text-clinical-text-body">{option.label}</Text>
              <View
                className={`h-5 w-5 items-center justify-center rounded-full border ${
                  selected ? "border-clinical-primary bg-clinical-primary" : "border-clinical-border-strong"
                }`}
              >
                {selected ? (
                  <View className="h-2 w-2 rounded-full" style={{ backgroundColor: tokens.primaryContrast }} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
