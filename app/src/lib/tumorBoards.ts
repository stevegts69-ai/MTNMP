import { supabase } from "./supabase";
import type {
  Profile,
  TumorBoard,
  TumorBoardAttendee,
  TumorBoardCase,
  TumorBoardRsvp,
  TumorBoardStatus,
} from "../types";

export type BoardSegment = "upcoming" | "past";

export interface BoardListItem extends TumorBoard {
  caseCount: number;
  myRsvp: TumorBoardRsvp | null;
}

export interface TumorBoardCaseDetails extends TumorBoardCase {
  patient: { id: string; full_name: string; mrn: string } | null;
  presenter: { id: string; full_name: string } | null;
}

export interface TumorBoardAttendeeDetails extends TumorBoardAttendee {
  profile: { id: string; full_name: string; role: string } | null;
}

export interface TumorBoardDetails extends TumorBoard {
  createdBy: { id: string; full_name: string; role: string } | null;
  cases: TumorBoardCaseDetails[];
  attendees: TumorBoardAttendeeDetails[];
}

export interface BoardFields {
  title: string;
  agenda: string | null;
  scheduled_at: string;
  duration_minutes: number;
}

export interface CaseFields {
  presenter_id: string | null;
  question_for_board: string | null;
  outcome_note: string | null;
  sort_order: number;
}

type DatabaseError = { code?: string; message?: string; status?: number } | null;

export function boardErrorMessage(error: unknown, fallback: string): string {
  const databaseError = error as DatabaseError;
  const message = databaseError?.message?.toLowerCase() ?? "";
  if (
    databaseError?.code === "42501" ||
    databaseError?.status === 401 ||
    databaseError?.status === 403 ||
    message.includes("permission denied") ||
    message.includes("row-level security") ||
    message.includes("not authorized")
  ) {
    return "You do not have permission to make that change.";
  }
  return fallback;
}

function throwBoardError(error: unknown, fallback: string): never {
  throw new Error(boardErrorMessage(error, fallback));
}

export async function listTumorBoards(
  institutionId: string,
  userId: string,
  segment: BoardSegment
): Promise<BoardListItem[]> {
  const statuses = segment === "upcoming"
    ? ["scheduled", "in_progress"]
    : ["completed", "cancelled"];
  const { data, error } = await supabase
    .from("tumor_boards")
    .select("*")
    .eq("institution_id", institutionId)
    .in("status", statuses)
    .order("scheduled_at", { ascending: segment === "upcoming" });

  if (error) throwBoardError(error, "Unable to load tumor boards. Please try again.");
  const boards = (data ?? []) as TumorBoard[];
  if (boards.length === 0) return [];

  const boardIds = boards.map((board) => board.id);
  const [casesResult, attendeesResult] = await Promise.all([
    supabase.from("tumor_board_cases").select("board_id").in("board_id", boardIds),
    supabase
      .from("tumor_board_attendees")
      .select("board_id, rsvp")
      .in("board_id", boardIds)
      .eq("user_id", userId),
  ]);

  if (casesResult.error) throwBoardError(casesResult.error, "Unable to load board cases.");
  if (attendeesResult.error) throwBoardError(attendeesResult.error, "Unable to load your board responses.");

  const caseCounts = new Map<string, number>();
  for (const row of casesResult.data ?? []) {
    caseCounts.set(row.board_id, (caseCounts.get(row.board_id) ?? 0) + 1);
  }
  const myRsvps = new Map(
    (attendeesResult.data ?? []).map((row) => [row.board_id, row.rsvp as TumorBoardRsvp])
  );

  return boards.map((board) => ({
    ...board,
    caseCount: caseCounts.get(board.id) ?? 0,
    myRsvp: myRsvps.get(board.id) ?? null,
  }));
}

export async function getTumorBoard(boardId: string): Promise<TumorBoardDetails> {
  const { data: boardData, error: boardError } = await supabase
    .from("tumor_boards")
    .select("*")
    .eq("id", boardId)
    .single();
  if (boardError || !boardData) throwBoardError(boardError, "Unable to load this tumor board.");

  const [casesResult, attendeesResult] = await Promise.all([
    supabase
      .from("tumor_board_cases")
      .select("*")
      .eq("board_id", boardId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("tumor_board_attendees")
      .select("*")
      .eq("board_id", boardId)
      .order("created_at", { ascending: true }),
  ]);
  if (casesResult.error) throwBoardError(casesResult.error, "Unable to load board cases.");
  if (attendeesResult.error) throwBoardError(attendeesResult.error, "Unable to load board attendees.");

  const cases = (casesResult.data ?? []) as TumorBoardCase[];
  const attendees = (attendeesResult.data ?? []) as TumorBoardAttendee[];
  const patientIds = [...new Set(cases.map((item) => item.patient_id))];
  const profileIds = [...new Set([
    (boardData as TumorBoard).created_by,
    ...cases.flatMap((item) => item.presenter_id ? [item.presenter_id] : []),
    ...attendees.map((item) => item.user_id),
  ])];

  const [patientsResult, profilesResult] = await Promise.all([
    patientIds.length
      ? supabase.from("patients").select("id, full_name, mrn").in("id", patientIds)
      : Promise.resolve({ data: [], error: null }),
    profileIds.length
      ? supabase.from("profiles").select("id, full_name, role").in("id", profileIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (patientsResult.error) throwBoardError(patientsResult.error, "Unable to load patient labels.");
  if (profilesResult.error) throwBoardError(profilesResult.error, "Unable to load attendee names.");

  const patientsById = new Map((patientsResult.data ?? []).map((item) => [item.id, item]));
  const profilesById = new Map((profilesResult.data ?? []).map((item) => [item.id, item]));

  return {
    ...(boardData as TumorBoard),
    createdBy: profilesById.get((boardData as TumorBoard).created_by) ?? null,
    cases: cases.map((item) => ({
      ...item,
      patient: patientsById.get(item.patient_id) ?? null,
      presenter: item.presenter_id ? profilesById.get(item.presenter_id) ?? null : null,
    })),
    attendees: attendees.map((item) => ({
      ...item,
      profile: profilesById.get(item.user_id) ?? null,
    })),
  };
}

export async function createTumorBoard(
  profile: Profile,
  fields: BoardFields
): Promise<string> {
  const { data, error } = await supabase
    .from("tumor_boards")
    .insert({ ...fields, institution_id: profile.institution_id })
    .select("id")
    .single();
  if (error || !data) throwBoardError(error, "Unable to schedule this board. Please try again.");
  return data.id;
}

export async function updateTumorBoard(boardId: string, fields: BoardFields): Promise<void> {
  const { data, error } = await supabase
    .from("tumor_boards")
    .update({
      title: fields.title,
      agenda: fields.agenda,
      scheduled_at: fields.scheduled_at,
      duration_minutes: fields.duration_minutes,
    })
    .eq("id", boardId)
    .select("id")
    .maybeSingle();
  if (error) throwBoardError(error, "Unable to update this board. Please try again.");
  if (!data) throw new Error("You do not have permission to make that change.");
}

const ALLOWED_STATUS_TRANSITIONS: Record<TumorBoardStatus, TumorBoardStatus[]> = {
  scheduled: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export async function changeTumorBoardStatus(
  boardId: string,
  currentStatus: TumorBoardStatus,
  nextStatus: TumorBoardStatus
): Promise<void> {
  if (!ALLOWED_STATUS_TRANSITIONS[currentStatus].includes(nextStatus)) {
    throw new Error("That status change is not available.");
  }
  const { data, error } = await supabase
    .from("tumor_boards")
    .update({ status: nextStatus })
    .eq("id", boardId)
    .select("id")
    .maybeSingle();
  if (error) throwBoardError(error, "Unable to change this board's status.");
  if (!data) throw new Error("You do not have permission to make that change.");
}

export async function addTumorBoardCase(
  profile: Profile,
  boardId: string,
  patientId: string,
  fields: CaseFields
): Promise<string> {
  const { data, error } = await supabase
    .from("tumor_board_cases")
    .insert({
      board_id: boardId,
      institution_id: profile.institution_id,
      patient_id: patientId,
      presenter_id: fields.presenter_id,
      question_for_board: fields.question_for_board,
      outcome_note: fields.outcome_note,
      sort_order: fields.sort_order,
    })
    .select("id")
    .single();
  if (error || !data) throwBoardError(error, "Unable to add this case. Please try again.");
  return data.id;
}

export async function updateTumorBoardCase(caseId: string, fields: CaseFields): Promise<void> {
  const { data, error } = await supabase
    .from("tumor_board_cases")
    .update({
      presenter_id: fields.presenter_id,
      question_for_board: fields.question_for_board,
      outcome_note: fields.outcome_note,
      sort_order: fields.sort_order,
    })
    .eq("id", caseId)
    .select("id")
    .maybeSingle();
  if (error) throwBoardError(error, "Unable to update this case. Please try again.");
  if (!data) throw new Error("You do not have permission to make that change.");
}

export async function removeTumorBoardCase(caseId: string): Promise<void> {
  const { data, error } = await supabase
    .from("tumor_board_cases")
    .delete()
    .eq("id", caseId)
    .select("id")
    .maybeSingle();
  if (error) throwBoardError(error, "Unable to remove this case. Please try again.");
  if (!data) throw new Error("You do not have permission to make that change.");
}

export async function inviteTumorBoardAttendees(
  profile: Profile,
  boardId: string,
  userIds: string[]
): Promise<void> {
  if (userIds.length === 0) return;
  const { error } = await supabase.from("tumor_board_attendees").insert(
    userIds.map((userId) => ({
      board_id: boardId,
      user_id: userId,
      institution_id: profile.institution_id,
    }))
  );
  if (error) throwBoardError(error, "Unable to invite those colleagues. Please try again.");
}

export async function removeTumorBoardAttendee(boardId: string, userId: string): Promise<void> {
  const { data, error } = await supabase
    .from("tumor_board_attendees")
    .delete()
    .eq("board_id", boardId)
    .eq("user_id", userId)
    .select("user_id")
    .maybeSingle();
  if (error) throwBoardError(error, "Unable to remove this attendee. Please try again.");
  if (!data) throw new Error("You do not have permission to make that change.");
}

export async function setMyTumorBoardRsvp(
  profile: Profile,
  boardId: string,
  rsvp: TumorBoardRsvp
): Promise<void> {
  const { data, error: lookupError } = await supabase
    .from("tumor_board_attendees")
    .select("user_id")
    .eq("board_id", boardId)
    .eq("user_id", profile.id)
    .maybeSingle();
  if (lookupError) throwBoardError(lookupError, "Unable to update your response.");

  if (data) {
    const { data: updated, error } = await supabase
      .from("tumor_board_attendees")
      .update({ rsvp })
      .eq("board_id", boardId)
      .eq("user_id", profile.id)
      .select("user_id")
      .maybeSingle();
    if (error) throwBoardError(error, "Unable to update your response.");
    if (!updated) throw new Error("You do not have permission to make that change.");
    return;
  }

  const { error } = await supabase.from("tumor_board_attendees").insert({
    board_id: boardId,
    user_id: profile.id,
    institution_id: profile.institution_id,
    rsvp,
  });
  if (error) throwBoardError(error, "Unable to save your response.");
}