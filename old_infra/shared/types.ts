import type { PlayerLevel } from "./domain/elo";
import type { ChallengeGameType } from "./domain/challenge";

export interface ChallengeRecordedMatch {
  id: string;
  playerAId: string;
  playerAName: string;
  playerBId: string;
  playerBName: string;
  scoreA: number;
  scoreB: number;
  submittedByCurrentUser: boolean;
  playedAt: string;
  playerAEloBefore?: number;
  playerBEloBefore?: number;
  eloDeltaA?: number;
  eloDeltaB?: number;
}

export interface PlayerChallenge {
  id: string;
  gameType: ChallengeGameType;
  creatorId: string;
  creatorName: string;
  creatorElo: number;
  gameDate: string;
  startsAt: string;
  endsAt: string;
  notes?: string;
  minElo?: number;
  maxElo?: number;
  joinedPlayers: number;
  maxPlayers: number;
  status: "open" | "full" | "abandoned";
  isCreator: boolean;
  hasJoined: boolean;
  isEligible: boolean;
  creatorTelegramUsername?: string;
  invitedPlayerId?: string;
  invitedPlayerName?: string;
  opponentName?: string;
  closedAt?: string;
  abandonedAt?: string;
  matches: ChallengeRecordedMatch[];
  canManage?: boolean;
}

export interface EloPlayer {
  id: string;
  rank: number;
  name: string;
  level: PlayerLevel;
  elo: number;
  isCurrentUser?: boolean;
}

export interface TournamentRankingPlayer {
  id: string;
  rank: number;
  name: string;
  events: number;
  points: number;
  isCurrentUser?: boolean;
}

export interface ProfileRecentMatch {
  id: string;
  source: "challenge" | "tournament";
  competitionName?: string;
  discipline?: TournamentDiscipline;
  opponentName: string;
  playerScore: number;
  opponentScore: number;
  won: boolean;
  playedAt: string;
  eloDelta?: number;
}

export interface RankingPlayer {
  id: string;
  rank: number;
  name: string;
  country: string;
  events: number;
  points: number;
  movement: number;
}

export interface TournamentSummary {
  id: string;
  name: string;
  date: string;
  venue: string;
  entrants: number;
  playoffSize: 8 | 16;
  matchCount: number;
  status: "completed" | "upcoming" | "in_progress";
  startsAt?: string;
  registrationClosesAt?: string;
  discipline?: TournamentDiscipline;
  description?: string;
  isRegistered?: boolean;
  canOrganize?: boolean;
}

export interface PlayerNextMatch {
  id?: string;
  tournamentId: string;
  tournamentName: string;
  number?: number;
  opponentName?: string;
  tableNumber?: string;
  status?: "completed" | "playing" | "pending" | "ready";
}

export interface DisciplineRanking {
  id: string;
  label: string;
  tournamentCount: number;
  playerCount: number;
  players: RankingPlayer[];
}

export interface HeadToHeadMatch {
  id: string;
  tournamentId: string;
  tournamentName?: string;
  date: string;
  discipline: string;
  source?: "challenge" | "tournament";
  playerAName: string;
  playerBName: string;
  scoreA: number;
  scoreB: number;
  winnerName: string;
  eloDeltaA?: number;
  eloDeltaB?: number;
}

export type TournamentDiscipline = "dynamic" | "free_continuation" | "free" | "combined" | "multi";

export interface TournamentEntrant {
  playerId: string;
  name: string;
  country?: string;
  city?: string;
  registeredAt?: string;
  isCurrentUser?: boolean;
}

export interface TournamentDraft {
  name: string;
  description: string;
  date: string;
  time: string;
  discipline: TournamentDiscipline;
}

export interface MatchPlayer {
  id: string;
  name: string;
  score: number;
}

export interface MatchDestination {
  type: "match" | "placement";
  matchId?: string;
  matchNumber?: number;
  slot?: "A" | "B";
  place?: string | null;
}

export interface BracketMatch {
  id: string;
  number: number;
  roundCode: string;
  roundName: string;
  stage: "winners" | "losers" | "playoff";
  roundOrder: number;
  tableNumber: string | null;
  status: "completed" | "playing" | "pending" | "ready";
  synthetic?: boolean;
  playerA: MatchPlayer;
  playerB: MatchPlayer;
  winnerDestination: MatchDestination;
  loserDestination: MatchDestination;
}

export interface TournamentDetail {
  id: string;
  name: string;
  date: string;
  venue: string;
  entrantCount: number;
  playoffSize: 8 | 16;
  format: string;
  description?: string;
  discipline?: TournamentDiscipline;
  fieldLimit?: number;
  bracketSize?: 16 | 24 | 32 | 48 | 64;
  startsAt?: string;
  registrationClosesAt?: string;
  status: "completed" | "upcoming" | "in_progress";
  rounds: Array<{ code: string; name: string; stage: string; order: number }>;
  matches: BracketMatch[];
  standings: Array<{ playerId: string; name: string; country: string; city: string; place: string; points: number }>;
  entrants?: TournamentEntrant[];
  organizers?: string[];
  canOrganize?: boolean;
}
