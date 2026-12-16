import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import ChatColleaguePickerScreen from "../screens/Chat/ChatColleaguePickerScreen";
import ChatListScreen from "../screens/Chat/ChatListScreen";
import ChatThreadScreen from "../screens/Chat/ChatThreadScreen";
import type { ChatStackParamList } from "../lib/chat";
import { useTheme } from "../theme/useTheme";

const Stack = createNativeStackNavigator<ChatStackParamList>();

export default function ChatStack() {
  const { tokens } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerTitleStyle: { fontWeight: "600" },
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.primary,
      }}
    >
      <Stack.Screen name="ChatList" component={ChatListScreen} options={{ title: "Chat" }} />
      <Stack.Screen name="ChatThread" component={ChatThreadScreen} options={{ title: "Conversation" }} />
      <Stack.Screen
        name="ChatColleaguePicker"
        component={ChatColleaguePickerScreen}
        options={{ title: "Choose colleague" }}
      />
    </Stack.Navigator>
  );
}