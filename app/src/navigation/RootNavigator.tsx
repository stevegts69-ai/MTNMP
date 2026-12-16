import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  AppState,
  AppStateStatus,
  BackHandler,
} from "react-native";
import { NavigationContainer, DefaultTheme, type Theme } from "@react-navigation/native";
import { vars } from "nativewind";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuthStore } from "../store/authStore";
import LoginScreen from "../screens/Auth/LoginScreen";
import SignUpScreen from "../screens/Auth/SignUpScreen";
import CompleteProfileScreen from "../screens/Auth/CompleteProfileScreen";
import LockScreen from "../screens/Auth/LockScreen";
import OnboardingScreen from "../screens/Onboarding/OnboardingScreen";
import {
  EXTERNAL_ACTIVITY_MAX_MS,
  isInProgress,
  subscribeToExternalActivity,
} from "../lib/externalActivity";
import MainTabs from "./MainTabs";
import { themeCssVariables } from "../theme/tokens";
import { useTheme } from "../theme/useTheme";
import { useThemeStore } from "../store/themeStore";
import ThemedActivityIndicator from "../components/ThemedActivityIndicator";

const ONBOARDING_SEEN_KEY = "has_seen_onboarding";

export default function RootNavigator() {
  const { tokens, isDark } = useTheme();
  const hydrateTheme = useThemeStore((state) => state.hydrate);
  const { session, loading, profileError, profileSetupRequired, initialize, signOut } =
    useAuthStore();
  const [unlocked, setUnlocked] = useState(false);
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showSignUp, setShowSignUp] = useState(false);
  const appState = useRef(AppState.currentState);
  const externalActivityDepartureAt = useRef<number | null>(null);

  // True only while the lock overlay is actually on screen.
  const lockVisible =
    !!session && !profileSetupRequired && !profileError && !showOnboarding && !unlocked;

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    void hydrateTheme();
  }, [hydrateTheme]);

  // Onboarding shows once ever, on first launch — not tied to login state,
  // so it's the very first thing anyone sees, before they even reach the
  // login screen.
  useEffect(() => {
    (async () => {
      const seen = await AsyncStorage.getItem(ONBOARDING_SEEN_KEY);
      setShowOnboarding(!seen);
      setOnboardingChecked(true);
    })();
  }, []);

  const completeOnboarding = () => {
    AsyncStorage.setItem(ONBOARDING_SEEN_KEY, "true").catch(() => {});
    setShowOnboarding(false);
  };

  // Re-lock whenever the app leaves the foreground — this is the standard
  // clinical-app pattern: biometric gate isn't a one-time login step, it's
  // a screen lock that re-engages every time the app is backgrounded.
  //
  // Exception: while a system picker (e.g. the photo gallery) is open, the
  // lock is paused for at most EXTERNAL_ACTIVITY_MAX_MS. If the user is away
  // longer than that, the app locks on return.
  useEffect(() => {
    const unsubscribe = subscribeToExternalActivity((expired) => {
      if (expired) setUnlocked(false);
    });
    const subscription = AppState.addEventListener("change", (nextState: AppStateStatus) => {
      const previousState = appState.current;
      const leavingForeground =
        previousState === "active" && nextState.match(/inactive|background/);
      const returningToForeground =
        previousState.match(/inactive|background/) && nextState === "active";
      if (leavingForeground) {
        if (isInProgress()) {
          externalActivityDepartureAt.current ??= Date.now();
        } else {
          externalActivityDepartureAt.current = null;
          setUnlocked(false);
        }
      } else if (returningToForeground) {
        const departureAt = externalActivityDepartureAt.current;
        externalActivityDepartureAt.current = null;
        // Only a picker pause that ran past the cap locks on return.
        // Any other return from inactive/background must NOT lock here:
        // either the app was already locked when it left, or it never left
        // (e.g. the unlock prompt itself briefly toggling the app state).
        if (departureAt !== null && Date.now() - departureAt >= EXTERNAL_ACTIVITY_MAX_MS) {
          setUnlocked(false);
        }
      }
      appState.current = nextState;
    });
    return () => {
      subscription.remove();
      unsubscribe();
    };
  }, []);

  // While the lock is showing, swallow the Android Back button so it can't
  // navigate the screens underneath or exit into them.
  useEffect(() => {
    if (!lockVisible) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [lockVisible]);

  if (loading || !onboardingChecked) {
    return (
      <View style={[{ flex: 1 }, vars(themeCssVariables(tokens))]} className="items-center justify-center bg-clinical-bg">
        <ThemedActivityIndicator />
      </View>
    );
  }

  if (session && profileSetupRequired) {
    return (
      <View style={[{ flex: 1 }, vars(themeCssVariables(tokens))]}>
        <CompleteProfileScreen />
      </View>
    );
  }

  // Signed in, but their profile couldn't be created/found — most likely
  // an invalid invite code at signup. Don't let them fall through into
  // the main app with no institution context; show a clear, recoverable
  // error instead.
  if (session && profileError) {
    return (
      <View
        style={[{ flex: 1 }, vars(themeCssVariables(tokens))]}
        className="items-center justify-center bg-clinical-bg px-8"
      >
        <Text className="text-lg font-semibold text-clinical-primary mb-2">
          Account setup incomplete
        </Text>
        <Text className="text-sm text-clinical-text-secondary text-center mb-6">{profileError}</Text>
        <Pressable
          onPress={() => signOut()}
          className="bg-clinical-primary rounded-lg px-6 py-3"
        >
          <Text className="text-clinical-primary-contrast font-medium">Sign Out</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[{ flex: 1 }, vars(themeCssVariables(tokens))]}>
      <NavigationContainer
        theme={{
          ...DefaultTheme,
          dark: isDark,
          colors: {
            ...DefaultTheme.colors,
            primary: tokens.primary,
            background: tokens.bg,
            card: tokens.surface,
            text: tokens.text,
            border: tokens.border,
            notification: tokens.danger,
          },
        } satisfies Theme}
      >
        {showOnboarding ? (
          <OnboardingScreen onComplete={completeOnboarding} />
        ) : !session ? (
          showSignUp ? (
            <SignUpScreen
              onSignedUp={() => setShowSignUp(false)}
              onBackToLogin={() => setShowSignUp(false)}
            />
          ) : (
            <LoginScreen onGoToSignUp={() => setShowSignUp(true)} />
          )
        ) : (
          <View style={{ flex: 1 }}>
            {/* Kept mounted while locked so navigation state survives, but
              hidden from touch and screen readers until unlocked. */}
            <View
              style={{ flex: 1 }}
              pointerEvents={unlocked ? "auto" : "none"}
              importantForAccessibility={unlocked ? "auto" : "no-hide-descendants"}
              accessibilityElementsHidden={!unlocked}
            >
              <MainTabs />
            </View>
            {!unlocked ? (
              <View
                className="absolute inset-0"
                style={{ zIndex: 1000, elevation: 1000 }}
              >
                <LockScreen onUnlock={() => setUnlocked(true)} />
              </View>
            ) : null}
          </View>
        )}
      </NavigationContainer>
    </View>
  );
}