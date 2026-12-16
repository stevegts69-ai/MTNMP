import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";

export type ThemeMode = "light" | "dark" | "xray" | "system";

const THEME_MODE_KEY = "appearance_theme_mode";

interface ThemeState {
  mode: ThemeMode;
  hydrate: () => Promise<void>;
  setMode: (mode: ThemeMode) => Promise<void>;
}

export const useThemeStore = create<ThemeState>((set) => ({
  mode: "light",
  hydrate: async () => {
    try {
      const savedMode = await AsyncStorage.getItem(THEME_MODE_KEY);
      if (savedMode === "light" || savedMode === "dark" || savedMode === "xray" || savedMode === "system") {
        set({ mode: savedMode });
      }
    } catch (error) {
      console.warn("Unable to load saved appearance setting.", error);
    }
  },
  setMode: async (mode) => {
    set({ mode });
    try {
      await AsyncStorage.setItem(THEME_MODE_KEY, mode);
    } catch (error) {
      console.warn("Unable to save appearance setting.", error);
    }
  },
}));
