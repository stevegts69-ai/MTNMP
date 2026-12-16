import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import AdminApprovalScreen from "../screens/Admin/AdminApprovalScreen";
import InstitutionContentManagementScreen from "../screens/Admin/InstitutionContentManagementScreen";
import { useTheme } from "../theme/useTheme";

export type AdminStackParamList = {
  AdminApproval: undefined;
  InstitutionContentManagement: undefined;
};

const Stack = createNativeStackNavigator<AdminStackParamList>();

export default function AdminStack() {
  const { tokens } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerTitleStyle: { fontWeight: "600" },
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.primary,
      }}
    >
      <Stack.Screen
        name="AdminApproval"
        component={AdminApprovalScreen}
        options={{ title: "Approvals" }}
      />
      <Stack.Screen
        name="InstitutionContentManagement"
        component={InstitutionContentManagementScreen}
        options={{ title: "Institution Content" }}
      />
    </Stack.Navigator>
  );
}