import { useColorScheme } from "react-native";
import { useThemeStore } from "../store/themeStore";
import { themeTokens, type ThemeName } from "./tokens";

export function useTheme() {
  const mode = useThemeStore((state) => state.mode);
  const systemColorScheme = useColorScheme();
  const resolvedName: ThemeName =
    mode === "system" ? (systemColorScheme === "dark" ? "dark" : "light") : mode;

  return {
    mode,
    isDark: resolvedName !== "light",
    name: resolvedName,
    tokens: themeTokens[resolvedName],
  };
}
