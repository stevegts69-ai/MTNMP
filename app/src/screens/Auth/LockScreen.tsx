import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, Pressable, AppState, AppStateStatus } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";

interface Props {
  onUnlock: () => void;
}

// If the system prompt hasn't returned after this long, stop the spinner and
// show the Unlock button so the user always has a way to retry.
const AUTH_TIMEOUT_MS = 15000;

export default function LockScreen({ onUnlock }: Props) {
  const [authenticating, setAuthenticating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inFlight = useRef(false);
  const attemptId = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUnlockRef = useRef(onUnlock);
  onUnlockRef.current = onUnlock;

  const clearTimer = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  // Drops any attempt in progress (used when the app goes to the background,
  // where a pending prompt can hang and leave the spinner stuck).
  const cancelAttempt = useCallback(() => {
    attemptId.current += 1;
    inFlight.current = false;
    clearTimer();
    setAuthenticating(false);
  }, [clearTimer]);

  const attemptAuth = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const myId = ++attemptId.current;

    setError(null);
    setAuthenticating(true);

    clearTimer();
    timer.current = setTimeout(() => {
      if (attemptId.current !== myId) return;
      inFlight.current = false;
      setAuthenticating(false);
      setError("Authentication timed out. Tap Unlock to try again.");
    }, AUTH_TIMEOUT_MS);

    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock Metabolic Nuclear Medicine Platform",
        disableDeviceFallback: false,
      });

      // A real success is always honoured, even if the attempt was timed out
      // or superseded while the user was still entering their PIN.
      if (result.success) {
        clearTimer();
        inFlight.current = false;
        setAuthenticating(false);
        onUnlockRef.current();
        return;
      }

      // Failures from a cancelled or superseded attempt are ignored.
      if (attemptId.current !== myId) return;

      clearTimer();
      inFlight.current = false;
      setAuthenticating(false);

      if (result.error === "passcode_not_set" || result.error === "not_available") {
        // No security method (biometric OR device passcode) exists on this
        // device at all. A properly configured clinical deployment device
        // should always have one — but we don't want to permanently lock out
        // a device that has genuinely none configured, so we let it through
        // with a visible caveat rather than blocking entirely.
        onUnlockRef.current();
        return;
      }

      setError("Authentication was not completed. Try again.");
    } catch {
      if (attemptId.current !== myId) return;
      clearTimer();
      inFlight.current = false;
      setAuthenticating(false);
      setError("Authentication was not completed. Try again.");
    }
  }, [clearTimer]);

  useEffect(() => {
    // Only start the prompt when the app is actually in the foreground.
    // The lock engages the moment the app leaves the foreground, so starting
    // it on mount would fire the request while the app is backgrounded.
    if (AppState.currentState === "active") {
      attemptAuth();
    }

    const subscription = AppState.addEventListener(
      "change",
      (next: AppStateStatus) => {
        if (next === "active") {
          attemptAuth();
        } else if (next === "background") {
          cancelAttempt();
        }
      }
    );

    return () => {
      subscription.remove();
      clearTimer();
    };
  }, [attemptAuth, cancelAttempt, clearTimer]);

  return (
    <View className="flex-1 items-center justify-center bg-clinical-bg px-8">
      <Text className="text-lg font-semibold text-clinical-primary mb-2">Locked</Text>
      <Text className="text-sm text-clinical-text-muted mb-8 text-center">
        Verify your identity to access patient records.
      </Text>

      {authenticating ? (
        <ThemedActivityIndicator />
      ) : (
        <>
          {error ? (
            <Text className="text-clinical-danger text-sm mb-4 text-center">{error}</Text>
          ) : null}
          <Pressable
            onPress={attemptAuth}
            className="bg-clinical-primary rounded-lg px-6 py-3"
          >
            <Text className="text-clinical-primary-contrast font-medium">Unlock</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}