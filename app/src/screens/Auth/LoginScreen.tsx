import ThemedActivityIndicator from "../../components/ThemedActivityIndicator";
import React, { useState } from "react";
import { View, Text, Pressable, KeyboardAvoidingView, Platform } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import AppTextInput from "../../components/AppTextInput";
import { signInWithGoogle } from "../../lib/googleAuth";
import { useTheme } from "../../theme/useTheme";

interface Props {
  onGoToSignUp: () => void;
}

export default function LoginScreen({ onGoToSignUp }: Props) {
  const { tokens } = useTheme();
  const signIn = useAuthStore((s) => s.signIn);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }
    setSubmitting(true);
    const { error: signInError } = await signIn(email.trim(), password);
    setSubmitting(false);
    if (signInError) setError(signInError);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleSubmitting(true);
    const result = await signInWithGoogle();
    if (result.error) setError(result.error);
    setGoogleSubmitting(false);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1 bg-clinical-bg"
    >
      <View className="flex-1 justify-center px-6">
        <Text className="text-2xl font-semibold text-clinical-primary mb-1">
          Metabolic Nuclear Medicine Platform
        </Text>
        <Text className="text-sm text-clinical-text-muted mb-8">
          Clinical record-keeping &amp; monitoring — sign in with your institution credentials
        </Text>

        <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Email</Text>
        <AppTextInput
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          className="border border-clinical-border-strong rounded-lg px-4 py-3 mb-4 bg-clinical-card"
          placeholder="you@institution.org"
        />

        <Text className="text-xs font-medium text-clinical-text-secondary mb-1">Password</Text>
        <View className="relative mb-2">
          <AppTextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            className="border border-clinical-border-strong rounded-lg px-4 py-3 pr-12 bg-clinical-card"
            placeholder="••••••••"
          />
          <Pressable
            onPress={() => setShowPassword((visible) => !visible)}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? "Hide password" : "Show password"}
            className="absolute right-0 top-0 bottom-0 w-12 items-center justify-center"
            hitSlop={8}
          >
            <Ionicons
              name={showPassword ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={tokens.icon}
            />
          </Pressable>
        </View>

        {error ? (
          <Text className="text-clinical-danger text-sm mb-2">{error}</Text>
        ) : null}

        <Pressable
          onPress={handleSubmit}
          disabled={submitting || googleSubmitting}
          className="bg-clinical-primary rounded-lg py-3 items-center mt-2"
        >
          {submitting ? (
            <ThemedActivityIndicator colorToken="primaryContrast" />
          ) : (
            <Text className="text-clinical-primary-contrast font-medium">Sign In</Text>
          )}
        </Pressable>

        <View className="flex-row items-center my-5">
          <View className="h-px flex-1 bg-clinical-border-strong" />
          <Text className="px-3 text-xs text-clinical-text-muted">or</Text>
          <View className="h-px flex-1 bg-clinical-border-strong" />
        </View>

        <Pressable
          onPress={handleGoogleSignIn}
          disabled={submitting || googleSubmitting}
          className="flex-row items-center justify-center rounded-lg border border-clinical-border-strong bg-clinical-card py-3"
        >
          {googleSubmitting ? (
            <ThemedActivityIndicator />
          ) : (
            <>
              <Ionicons name="logo-google" size={18} color={tokens.googleBlue} />
              <Text className="ml-2 font-medium text-clinical-text-body">Continue with Google</Text>
            </>
          )}
        </Pressable>

        <Pressable onPress={onGoToSignUp} className="items-center mt-4">
          <Text className="text-clinical-primary text-sm">
            New here? Create an account
          </Text>
        </Pressable>

        <Text className="text-xs text-clinical-text-faint mt-8 text-center">
          Access is limited to credentialed institution staff. All access is logged.
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}