import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import PatientListScreen from "../screens/Patients/PatientListScreen";
import NewPatientScreen from "../screens/Patients/NewPatientScreen";
import PatientDetailScreen from "../screens/Patients/PatientDetailScreen";
import PatientImagingScreen from "../screens/Imaging/PatientImagingScreen";
import NewImagingScreen from "../screens/Imaging/NewImagingScreen";
import PatientMetabolicScreen from "../screens/Metabolic/PatientMetabolicScreen";
import NewMetabolicLogScreen from "../screens/Metabolic/NewMetabolicLogScreen";
import PatientTreatmentScreen from "../screens/Treatment/PatientTreatmentScreen";
import NewTreatmentLogScreen from "../screens/Treatment/NewTreatmentLogScreen";
import TreatmentLogDetailScreen from "../screens/Treatment/TreatmentLogDetailScreen";
import NewOrganDoseScreen from "../screens/Treatment/NewOrganDoseScreen";
import DosimetryHistoryScreen from "../screens/Dosimetry/DosimetryHistoryScreen";
import DosimetryFormScreen from "../screens/Dosimetry/DosimetryFormScreen";
import ToxicityAssessmentScreen from "../screens/Monitoring/ToxicityAssessmentScreen";
import ToxicityHistoryScreen from "../screens/Monitoring/ToxicityHistoryScreen";
import TumorBoardReportScreen from "../screens/Monitoring/TumorBoardReportScreen";
import ResponseAssessmentScreen from "../screens/Monitoring/ResponseAssessmentScreen";
import CycleScheduleScreen from "../screens/Treatment/CycleScheduleScreen";
import DischargeChecklistScreen from "../screens/Treatment/DischargeChecklistScreen";
import PatientInstructionsScreen from "../screens/Treatment/PatientInstructionsScreen";
import ExposureLogScreen from "../screens/Treatment/ExposureLogScreen";
import SettingsScreen from "../screens/Settings/SettingsScreen";
import TumorBoardListScreen from "../screens/Monitoring/TumorBoardListScreen";
import TumorBoardFormScreen from "../screens/Monitoring/TumorBoardFormScreen";
import TumorBoardDetailScreen from "../screens/Monitoring/TumorBoardDetailScreen";
import SecondOpinionListScreen from "../screens/Monitoring/SecondOpinionListScreen";
import SecondOpinionNewScreen from "../screens/Monitoring/SecondOpinionNewScreen";
import SecondOpinionDetailScreen from "../screens/Monitoring/SecondOpinionDetailScreen";
import { useTheme } from "../theme/useTheme";

export type PatientsStackParamList = {
  PatientList: undefined;
  TumorBoards: undefined;
  TumorBoardForm: { boardId?: string } | undefined;
  TumorBoardDetail: { boardId: string };
  SecondOpinions: undefined;
  SecondOpinionNew: undefined;
  SecondOpinionDetail: { requestId: string };
  NewPatient: undefined;
  PatientDetail: { patientId: string };
  PatientImaging: { patientId: string };
  NewImaging: { patientId: string };
  PatientMetabolic: { patientId: string };
  NewMetabolicLog: { patientId: string };
  PatientTreatment: { patientId: string };
  NewTreatmentLog: { patientId: string };
  TreatmentLogDetail: { treatmentLogId: string };
  NewOrganDose: { treatmentLogId: string };
  DosimetryHistory: { patientId: string };
  DosimetryForm: { patientId: string };
  ToxicityAssessment: { patientId: string };
  ToxicityHistory: { patientId: string };
  TumorBoardReport: { patientId: string };
  ResponseAssessment: { patientId: string };
  CycleSchedule: undefined;
  DischargeChecklist: { patientId: string };
  PatientInstructions: { patientId: string };
  ExposureLog: { patientId: string };
  Settings: undefined;
};

const Stack = createNativeStackNavigator<PatientsStackParamList>();

export default function PatientsStack() {
  const { tokens } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerTitleStyle: { fontWeight: "600" },
        headerStyle: { backgroundColor: tokens.surface },
        headerTintColor: tokens.primary,
      }}
    >
      <Stack.Screen name="PatientList" component={PatientListScreen} options={{ title: "Patients" }} />
      <Stack.Screen name="TumorBoards" component={TumorBoardListScreen} options={{ title: "Tumor Boards" }} />
      <Stack.Screen name="TumorBoardForm" component={TumorBoardFormScreen} options={({ route }) => ({ title: route.params?.boardId ? "Edit Board" : "Schedule Board" })} />
      <Stack.Screen name="TumorBoardDetail" component={TumorBoardDetailScreen} options={{ title: "Board" }} />
      <Stack.Screen name="SecondOpinions" component={SecondOpinionListScreen} options={{ title: "Second Opinions" }} />
      <Stack.Screen name="SecondOpinionNew" component={SecondOpinionNewScreen} options={{ title: "New Request" }} />
      <Stack.Screen name="SecondOpinionDetail" component={SecondOpinionDetailScreen} options={{ title: "Second Opinion" }} />
      <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: "Settings" }} />
      <Stack.Screen name="NewPatient" component={NewPatientScreen} options={{ title: "New Patient" }} />
      <Stack.Screen name="PatientDetail" component={PatientDetailScreen} options={{ title: "Patient" }} />
      <Stack.Screen name="PatientImaging" component={PatientImagingScreen} options={{ title: "Imaging" }} />
      <Stack.Screen name="NewImaging" component={NewImagingScreen} options={{ title: "Upload Scan" }} />
      <Stack.Screen name="PatientMetabolic" component={PatientMetabolicScreen} options={{ title: "Metabolic Monitoring" }} />
      <Stack.Screen name="NewMetabolicLog" component={NewMetabolicLogScreen} options={{ title: "Log Reading" }} />
      <Stack.Screen name="PatientTreatment" component={PatientTreatmentScreen} options={{ title: "Treatment Log" }} />
      <Stack.Screen name="NewTreatmentLog" component={NewTreatmentLogScreen} options={{ title: "Log Treatment" }} />
      <Stack.Screen name="TreatmentLogDetail" component={TreatmentLogDetailScreen} options={{ title: "Treatment Detail" }} />
      <Stack.Screen name="NewOrganDose" component={NewOrganDoseScreen} options={{ title: "Log Organ Dose" }} />
      <Stack.Screen name="DosimetryHistory" component={DosimetryHistoryScreen} options={{ title: "Dosimetry History" }} />
      <Stack.Screen name="DosimetryForm" component={DosimetryFormScreen} options={{ title: "Record Dosimetry" }} />
      <Stack.Screen name="ToxicityAssessment" component={ToxicityAssessmentScreen} options={{ title: "Toxicity Assessment" }} />
      <Stack.Screen name="ToxicityHistory" component={ToxicityHistoryScreen} options={{ title: "Toxicity History" }} />
      <Stack.Screen name="TumorBoardReport" component={TumorBoardReportScreen} options={{ title: "Tumor Board Report" }} />
      <Stack.Screen name="ResponseAssessment" component={ResponseAssessmentScreen} options={{ title: "Response Assessment" }} />
      <Stack.Screen name="CycleSchedule" component={CycleScheduleScreen} options={{ title: "Institution Cycle Calendar" }} />
      <Stack.Screen name="DischargeChecklist" component={DischargeChecklistScreen} options={{ title: "Discharge Checklist" }} />
      <Stack.Screen name="PatientInstructions" component={PatientInstructionsScreen} options={{ title: "Patient Instructions" }} />
      <Stack.Screen name="ExposureLog" component={ExposureLogScreen} options={{ title: "Patient-Reported Exposure Log" }} />
    </Stack.Navigator>
  );
}