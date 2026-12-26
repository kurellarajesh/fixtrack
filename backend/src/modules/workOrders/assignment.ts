/**
 * Choosing a technician. The ranking is a pure function so the policy can be read, tested and changed in one place.
 *
 * Order of preference:
 *   1. Specialty: someone whose specialty equals the ticket's category, then generalists (GENERAL or no specialty),
 *      then everyone else.
 *   2. Workload: lowest priority-weighted workload. A CRITICAL ticket weighs more than a LOW one, so a technician with one
 *      emergency is "busier" than one with two minor jobs.
 *   3. Tie-break: lowest user id, so the result is deterministic.
 */
import type { Priority } from "../sla/sla.defaults";
import type { Category } from "../users/user.types";

export const PRIORITY_WEIGHT: Record<Priority, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

export type SpecialtyMatch = "EXACT" | "GENERALIST" | "OTHER";

export interface Candidate {
  id: number;
  name: string;
  specialty: Category | null;
  openTickets: number;
  workload: number; // sum of PRIORITY_WEIGHT over open assigned tickets
}

export interface RankedCandidate extends Candidate {
  specialtyMatch: SpecialtyMatch;
  rank: number;
}

export function specialtyMatch(specialty: Category | null, category: Category): SpecialtyMatch {
  if (specialty === category) return "EXACT";
  if (specialty === null || specialty === "GENERAL") return "GENERALIST";
  return "OTHER";
}

const MATCH_ORDER: Record<SpecialtyMatch, number> = { EXACT: 0, GENERALIST: 1, OTHER: 2 };

export function rankTechnicians(category: Category, candidates: Candidate[]): RankedCandidate[] {
  return candidates
    .map((c) => ({ ...c, specialtyMatch: specialtyMatch(c.specialty, category) }))
    .sort((a, b) => MATCH_ORDER[a.specialtyMatch] - MATCH_ORDER[b.specialtyMatch] || a.workload - b.workload || a.id - b.id)
    .map((c, i) => ({ ...c, rank: i + 1 }));
}

/** A short human explanation of why someone was suggested, used in the timeline. */
export function explain(c: RankedCandidate, category: Category): string {
  const match = c.specialtyMatch === "EXACT" ? `${category.toLowerCase()} specialist` : c.specialtyMatch === "GENERALIST" ? "generalist" : "no matching specialty";
  return `${match}, ${c.openTickets} open ticket(s)`;
}
