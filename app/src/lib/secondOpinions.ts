import { supabase } from "./supabase";
import type {
  ClinicalUserRole,
  Profile,
  SecondOpinionItem,
  SecondOpinionItemInput,
  SecondOpinionMessage,
  SecondOpinionMessageKind,
  SecondOpinionRequest,
  SecondOpinionStatus,
  SecondOpinionUrgency,
  UserRole,
} from "../types";

export type SecondOpinionView = "open" | "mine" | "assigned" | "all";

interface PersonLabel {
  id: string;
  full_name: string;
  role: UserRole;
}

interface PatientLabel {
  id: string;
  full_name: string;
  mrn: string;
}

export interface SecondOpinionListItem extends SecondOpinionRequest {
  patient: PatientLabel | null;
  assignee: PersonLabel | null;
}

export interface SecondOpinionMessageDetails extends SecondOpinionMessage {
  author: PersonLabel | null;
}

export interface SecondOpinionDetails extends SecondOpinionRequest {
  patient: PatientLabel | null;
  requester: PersonLabel | null;
  assignee: PersonLabel | null;
  items: SecondOpinionItem[];
  messages: SecondOpinionMessageDetails[];
}

export interface CreateSecondOpinionFields {
  patientId: string;
  subject: string;
  question: string;
  urgency: SecondOpinionUrgency;
  targetRole: ClinicalUserRole | null;
  items: SecondOpinionItemInput[];
}

const GENERIC_ERROR = "Something went wrong. Please try again.";

export function secondOpinionErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : getDatabaseMessage(error);
  const normalized = message.trim().toLowerCase();

  if (normalized === "already claimed.") {
    return "This request is no longer open.";
  }
  if (normalized.includes("verified account")) {
    return "Your account cannot access second opinions.";
  }
  if (normalized.includes("only clinical roles")) {
    return "Your role cannot perform this action.";
  }
  if (normalized.includes("request not found")) {
    return "This request is unavailable.";
  }
  if (normalized.includes("patient not found")) {
    return "The selected patient is unavailable.";
  }
  if (normalized.includes("subject must")) {
    return "Subject must be between 3 and 120 characters.";
  }
  if (normalized.includes("question must")) {
    return "Question must be between 1 and 2000 characters.";
  }
  if (normalized.includes("urgency must")) {
    return "Choose a valid urgency.";
  }
  if (normalized.includes("target role must")) {
    return "Choose a valid clinical role.";
  }
  if (normalized.includes("at most 6 items")) {
    return "A request can include at most 6 records.";
  }
  if (normalized.includes("does not belong to this patient")) {
    return "One of the selected records is no longer available for this patient.";
  }
  if (normalized.includes("only the requester") || normalized.includes("only the assignee")) {
    return "You do not have permission to perform this action.";
  }
  if (normalized.includes("message must")) {
    return "Message must be between 1 and 4000 characters.";
  }
  if (normalized.includes("messages can only be posted")) {
    return "Messages can only be posted while the request is active.";
  }
  return GENERIC_ERROR;
}

function getDatabaseMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : "";
  }
  return "";
}

function throwSafeError(error: unknown): never {
  throw new Error(secondOpinionErrorMessage(error));
}

async function loadPatientsById(patientIds: string[]): Promise<Map<string, PatientLabel>> {
  if (patientIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from("patients")
    .select("id, full_name, mrn")
    .in("id", patientIds);
  if (error) throwSafeError(error);
  return new Map((data ?? []).map((patient) => [patient.id, patient as PatientLabel]));
}

async function loadProfilesById(profileIds: string[]): Promise<Map<string, PersonLabel>> {
  if (profileIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, role")
    .in("id", profileIds);
  if (error) throwSafeError(error);
  return new Map((data ?? []).map((person) => [person.id, person as PersonLabel]));
}

export async function listSecondOpinions(
  profile: Profile,
  view: SecondOpinionView
): Promise<SecondOpinionListItem[]> {
  let query = supabase
    .from("second_opinion_requests")
    .select("id, institution_id, patient_id, requested_by, subject, urgency, target_role, status, assigned_to, claimed_at, answered_at, closed_at, created_at, updated_at")
    .order("created_at", { ascending: false })
    .limit(50);

  if (profile.role !== "admin" && view !== "all") {
    if (view === "open") {
      query = query.eq("status", "open").neq("requested_by", profile.id);
    } else if (view === "mine") {
      query = query.eq("requested_by", profile.id);
    } else {
      query = query.eq("assigned_to", profile.id).in("status", ["claimed", "answered"]);
    }
  }

  const { data, error } = await query;
  if (error) throwSafeError(error);
  const requests = (data ?? []) as SecondOpinionRequest[];
  if (requests.length === 0) return [];

  const patientsById = await loadPatientsById([
    ...new Set(requests.map((request) => request.patient_id)),
  ]);
  const assigneeIds = [...new Set(
    requests.flatMap((request) => request.assigned_to ? [request.assigned_to] : [])
  )];
  const profilesById = await loadProfilesById(assigneeIds);

  return requests.map((request) => ({
    ...request,
    patient: patientsById.get(request.patient_id) ?? null,
    assignee: request.assigned_to ? profilesById.get(request.assigned_to) ?? null : null,
  }));
}

export async function getSecondOpinion(requestId: string): Promise<SecondOpinionDetails> {
  const { data: requestData, error: requestError } = await supabase
    .from("second_opinion_requests")
    .select("*")
    .eq("id", requestId)
    .single();
  if (requestError || !requestData) throwSafeError(requestError);

  const request = requestData as SecondOpinionRequest;
  const [itemsResult, messagesResult, patientResult] = await Promise.all([
    supabase
      .from("second_opinion_items")
      .select("*")
      .eq("request_id", requestId)
      .order("created_at", { ascending: true }),
    supabase
      .from("second_opinion_messages")
      .select("*")
      .eq("request_id", requestId)
      .order("created_at", { ascending: true }),
    supabase
      .from("patients")
      .select("id, full_name, mrn")
      .eq("id", request.patient_id)
      .maybeSingle(),
  ]);

  if (itemsResult.error) throwSafeError(itemsResult.error);
  if (messagesResult.error) throwSafeError(messagesResult.error);
  if (patientResult.error) throwSafeError(patientResult.error);

  const items = (itemsResult.data ?? []) as SecondOpinionItem[];
  const messages = (messagesResult.data ?? []) as SecondOpinionMessage[];
  const profileIds = [...new Set([
    request.requested_by,
    ...(request.assigned_to ? [request.assigned_to] : []),
    ...messages.map((message) => message.author_id),
  ])];
  const profilesById = await loadProfilesById(profileIds);

  return {
    ...request,
    patient: patientResult.data ? patientResult.data as PatientLabel : null,
    requester: profilesById.get(request.requested_by) ?? null,
    assignee: request.assigned_to ? profilesById.get(request.assigned_to) ?? null : null,
    items,
    messages: messages.map((message) => ({
      ...message,
      author: profilesById.get(message.author_id) ?? null,
    })),
  };
}

export async function countOpenSecondOpinions(profile: Profile): Promise<number> {
  if (profile.role === "admin") return 0;
  const { count, error } = await supabase
    .from("second_opinion_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "open")
    .neq("requested_by", profile.id);
  if (error) throwSafeError(error);
  return count ?? 0;
}

export async function createSecondOpinion(fields: CreateSecondOpinionFields): Promise<string> {
  const { data, error } = await supabase.rpc("second_opinion_create", {
    p_patient_id: fields.patientId,
    p_subject: fields.subject,
    p_question: fields.question,
    p_urgency: fields.urgency,
    p_target_role: fields.targetRole,
    p_items: fields.items,
  });
  if (error) throwSafeError(error);
  if (typeof data !== "string") throw new Error(GENERIC_ERROR);
  return data;
}

export async function claimSecondOpinion(requestId: string): Promise<void> {
  const { error } = await supabase.rpc("second_opinion_claim", { p_request_id: requestId });
  if (error) throwSafeError(error);
}

export async function releaseSecondOpinion(requestId: string): Promise<void> {
  const { error } = await supabase.rpc("second_opinion_release", { p_request_id: requestId });
  if (error) throwSafeError(error);
}

export async function postSecondOpinionMessage(
  requestId: string,
  kind: SecondOpinionMessageKind,
  body: string
): Promise<void> {
  const { error } = await supabase.rpc("second_opinion_post", {
    p_request_id: requestId,
    p_kind: kind,
    p_body: body,
  });
  if (error) throwSafeError(error);
}

export async function closeSecondOpinion(requestId: string): Promise<void> {
  const { error } = await supabase.rpc("second_opinion_close", { p_request_id: requestId });
  if (error) throwSafeError(error);
}

export async function cancelSecondOpinion(requestId: string): Promise<void> {
  const { error } = await supabase.rpc("second_opinion_cancel", { p_request_id: requestId });
  if (error) throwSafeError(error);
}

export function isClinicalRole(role: UserRole | null | undefined): role is ClinicalUserRole {
  return role === "physician" || role === "radiologist" || role === "nuclear_med_physicist";
}

export function roleLabel(role: UserRole | null): string {
  if (!role) return "Any clinical role";
  if (role === "nuclear_med_physicist") return "Nuclear medicine physicist";
  if (role === "physician") return "Physician";
  if (role === "radiologist") return "Radiologist";
  return "Admin";
}

export function statusLabel(status: SecondOpinionStatus): string {
  return status[0].toUpperCase() + status.slice(1);
}
