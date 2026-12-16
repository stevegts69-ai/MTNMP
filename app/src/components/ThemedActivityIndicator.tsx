import React from "react";
import { ActivityIndicator, type ActivityIndicatorProps } from "react-native";
import { useTheme } from "../theme/useTheme";

type Props = Omit<ActivityIndicatorProps, "color"> & {
  colorToken?: "primary" | "primaryContrast" | "textInverse" | "danger";
};

export default function ThemedActivityIndicator({ colorToken = "primary", ...props }: Props) {
  const { tokens } = useTheme();
  return <ActivityIndicator {...props} color={tokens[colorToken]} />;
}
