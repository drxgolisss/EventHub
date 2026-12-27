import type { DisciplineRanking, RankingPlayer, TournamentDiscipline } from "../types";
import { namesMatch } from "./player";

export interface ScoringParticipant {
  id: string;
  name: string;
  country?: string;
  city?: string;
}

export interface ScoringMatch {
  stage: "winners" | "losers" | "playoff";
  roundCode: string;
  status: "completed" | "playing" | "pending" | "ready";
  playerAId?: string;
  playerBId?: string;
  winnerId?: string;
  loserEliminated: boolean;
}

export interface TournamentStanding {
  playerId: string;
  name: string;
  country: string;
  city: string;
  place: string;
  points: number;
}

export interface LiveRankingEntry {
  userId: string;
  name: string;
  country: string;
  discipline: string;
  points: number;
  tournamentsPlayed: number;
}

export interface LiveRankingSnapshot {
  entries: LiveRankingEntry[];
  tournamentCounts: Record<string, number>;
}

const placementBands = [1, 2, 3, 5, 9, 13, 17, 25, 33, 49] as const;
const placementBonuses = new Map<number, number>([
  [1, 20],
  [2, 8],
  [3, 2],
  [5, -2],
  [9, -4],
  [13, -6],
  [17, -8],
  [25, -12],
  [33, -16],
  [49, -20],
]);

function lowerPlace(place: string): number {
  const value = Number.parseInt(place, 10);
  if (!Number.isInteger(value) || value < 1) throw new RangeError(`Invalid tournament place: ${place}`);
  return value;
}

/** Exact scoring curve inferred from all imported 2026 Złota Biła tournaments. */
export function pointsForPlace(entrantCount: number, place: string): number {
  if (!Number.isInteger(entrantCount) || entrantCount < 2 || entrantCount > 64) {
    throw new RangeError("Tournament scoring requires 2 to 64 entrants.");
  }
  const placeStart = lowerPlace(place);
  const band = [...placementBands].reverse().find((candidate) => placeStart >= candidate) ?? 1;
  return Math.max(0.5, entrantCount / 2 + (placementBonuses.get(band) ?? 0));
}

function placementLabel(lower: number, entrantCount: number, nextLower?: number) {
  const upper = Math.min(entrantCount, (nextLower ?? entrantCount + 1) - 1);
  return lower === upper ? String(lower) : `${lower}-${upper}`;
}

function playerLoser(match: ScoringMatch): string | undefined {
  if (!match.winnerId || !match.playerAId || !match.playerBId) return undefined;
  if (match.winnerId === match.playerAId) return match.playerBId;
  if (match.winnerId === match.playerBId) return match.playerAId;
  return undefined;
}

function playoffPlace(roundCode: string): string | undefined {
  if (roundCode === "F") return "2";
  if (roundCode === "SF") return "3-4";
  if (roundCode === "QF") return "5-8";
  if (roundCode === "8F") return "9-16";
  return undefined;
}

function lowerRoundNumber(roundCode: string) {
  const match = /^LB(\d+)$/.exec(roundCode);
  return match ? Number(match[1]) : undefined;
}

export function calculateTournamentStandings(
  participants: ScoringParticipant[],
  matches: ScoringMatch[],
  playoffSize: 8 | 16,
): TournamentStanding[] {
  const participantsById = new Map(participants.map((player) => [player.id, player]));
  const places = new Map<string, string>();
  const completed = matches.filter((match) => match.status === "completed");
  const final = completed.find((match) => match.stage === "playoff" && match.roundCode === "F");
  if (final?.winnerId && participantsById.has(final.winnerId)) places.set(final.winnerId, "1");

  const lowerRounds = matches
    .filter((match) => match.stage === "losers")
    .map((match) => lowerRoundNumber(match.roundCode))
    .filter((round): round is number => round !== undefined);
  const finalLowerRound = lowerRounds.length ? Math.max(...lowerRounds) : 0;

  for (const match of completed) {
    if (!match.loserEliminated) continue;
    const loserId = playerLoser(match);
    if (!loserId || !participantsById.has(loserId)) continue;
    if (match.stage === "playoff") {
      const place = playoffPlace(match.roundCode);
      if (place) places.set(loserId, place);
      continue;
    }
    if (match.stage !== "losers") continue;
    const round = lowerRoundNumber(match.roundCode);
    if (round === undefined) continue;
    const distanceFromQualification = finalLowerRound - round;
    const qualificationBands = playoffSize === 16 ? [17, 25, 33, 49] : [9, 13, 17, 25, 33, 49];
    let bandIndex = Math.min(Math.max(0, distanceFromQualification), qualificationBands.length - 1);
    while (bandIndex > 0 && qualificationBands[bandIndex] > participants.length) bandIndex -= 1;
    const lower = qualificationBands[bandIndex];
    places.set(loserId, placementLabel(lower, participants.length, qualificationBands[bandIndex + 1]));
  }

  const fallbackBands = playoffSize === 16 ? [17, 25, 33, 49] : [9, 13, 17, 25, 33, 49];
  const fallbackLower = [...fallbackBands].reverse().find((lower) => lower <= participants.length) ?? Math.min(playoffSize + 1, participants.length);
  for (const player of participants) {
    if (!places.has(player.id)) places.set(player.id, placementLabel(fallbackLower, participants.length));
  }

  return participants.map((player) => {
    const place = places.get(player.id)!;
    return {
      playerId: player.id,
      name: player.name,
      country: player.country ?? "",
      city: player.city ?? "",
      place,
      points: pointsForPlace(participants.length, place),
    };
  }).sort((left, right) => lowerPlace(left.place) - lowerPlace(right.place) || left.name.localeCompare(right.name));
}

function disciplineRankingId(discipline: string) {
  return discipline === "free_continuation" ? "continuation" : discipline;
}

function mergePlayers(base: RankingPlayer[], additions: LiveRankingEntry[]): RankingPlayer[] {
  const result = base.map((player) => ({ ...player }));
  for (const addition of additions) {
    const player = result.find((candidate) => namesMatch(candidate.name, addition.name));
    if (player) {
      player.points += addition.points;
      player.events += addition.tournamentsPlayed;
    } else {
      result.push({
        id: `live-${addition.userId}`,
        rank: 0,
        name: addition.name,
        country: addition.country,
        events: addition.tournamentsPlayed,
        points: addition.points,
        movement: 0,
      });
    }
  }
  result.sort((left, right) => right.points - left.points || left.name.localeCompare(right.name));
  return result.map((player, index) => {
    const previous = base.find((candidate) => namesMatch(candidate.name, player.name));
    return { ...player, rank: index + 1, movement: previous ? previous.rank - (index + 1) : 0 };
  });
}

export function mergeLiveRankings(
  annual: RankingPlayer[],
  disciplines: DisciplineRanking[],
  snapshot?: LiveRankingSnapshot,
): { annual: RankingPlayer[]; disciplines: DisciplineRanking[] } {
  if (!snapshot) return { annual, disciplines };
  const annualEntries = snapshot.entries.filter((entry) => entry.discipline === "annual");
  const disciplineIds = new Set([
    ...disciplines.map((discipline) => discipline.id),
    ...snapshot.entries.filter((entry) => entry.discipline !== "annual").map((entry) => disciplineRankingId(entry.discipline)),
  ]);
  return {
    annual: mergePlayers(annual, annualEntries),
    disciplines: [...disciplineIds].map((id) => {
      const base = disciplines.find((discipline) => discipline.id === id);
      const entries = snapshot.entries.filter((entry) => disciplineRankingId(entry.discipline) === id);
      const players = mergePlayers(base?.players ?? [], entries);
      const rawDiscipline = id === "continuation" ? "free_continuation" : id;
      return {
        id,
        label: base?.label ?? id,
        tournamentCount: (base?.tournamentCount ?? 0) + (snapshot.tournamentCounts[rawDiscipline] ?? 0),
        playerCount: players.length,
        players,
      };
    }),
  };
}

export function tournamentDisciplineRankingId(discipline: TournamentDiscipline) {
  return disciplineRankingId(discipline);
}
