"use server";

import { revalidatePath } from "next/cache";
import { apiFetch } from "@/lib/api-server";
import type {
  ChallengeDetail,
  ChallengeMetric,
  ChallengeParticipantType,
  ChallengeProgress,
  ChallengeSummary,
  Driver,
  Employee,
} from "@/lib/types";

export async function getChallengesRoster() {
  const [employees, drivers] = await Promise.all([
    apiFetch<Employee[]>("/employees"),
    apiFetch<Driver[]>("/drivers"),
  ]);
  return { employees, drivers };
}

export async function listChallenges() {
  return apiFetch<ChallengeSummary[]>("/challenges");
}

export async function getChallenge(id: string) {
  return apiFetch<ChallengeDetail>(`/challenges/${id}`);
}

export async function createChallenge(input: {
  title: string;
  participantType: ChallengeParticipantType;
  metric: ChallengeMetric;
  participantIds: string[];
  startsAt?: string;
  endsAt: string;
  /** Solo el admin. Con condiciones el reto nace bloqueado para todos. */
  conditions?: string[];
  /** Solo retos de choferes: encuestas de fin de viaje a contestar. */
  metaEncuestas?: number;
}) {
  const challenge = await apiFetch<ChallengeDetail>("/challenges", {
    method: "POST",
    body: JSON.stringify(input),
  });
  revalidatePath("/admin/retos");
  revalidatePath("/jefe/retos");
  return challenge;
}

export async function getChallengeProgress(id: string) {
  return apiFetch<ChallengeProgress>(`/challenges/${id}/progress`);
}

export async function unlockChallengeParticipant(id: string, participantId: string) {
  const avance = await apiFetch<ChallengeProgress>(
    `/challenges/${id}/participants/${participantId}/unlock`,
    { method: "POST" },
  );
  revalidatePath("/admin/retos");
  return avance;
}

export async function markChallengeCondition(
  id: string,
  participantId: string,
  conditionId: string,
  cumplida: boolean,
) {
  return apiFetch<ChallengeProgress>(
    `/challenges/${id}/participants/${participantId}/conditions/${conditionId}`,
    { method: "POST", body: JSON.stringify({ cumplida }) },
  );
}

export async function cancelChallenge(id: string) {
  await apiFetch(`/challenges/${id}/cancel`, { method: "POST" });
  revalidatePath("/admin/retos");
  revalidatePath("/jefe/retos");
}
