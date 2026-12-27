export type PlayoffSize = 8 | 16;

export interface TournamentFormat {
  fieldSize: number;
  playoffSize: PlayoffSize;
  qualification: "DOUBLE_ELIMINATION";
  playoff: "SINGLE_ELIMINATION";
}

export interface KnockoutRound {
  name: "Round of 16" | "Quarterfinals" | "Semifinals" | "Final";
  matchCount: number;
}

export function validateTournamentFormat(format: TournamentFormat): void {
  if (!Number.isInteger(format.fieldSize) || format.fieldSize < 2 || format.fieldSize > 64) {
    throw new RangeError("Field size must be an integer between 2 and 64.");
  }
  if (format.playoffSize > format.fieldSize) {
    throw new RangeError("Playoff size cannot exceed the number of entrants.");
  }
}

export function knockoutRounds(playoffSize: PlayoffSize): KnockoutRound[] {
  return playoffSize === 16
    ? [
        { name: "Round of 16", matchCount: 8 },
        { name: "Quarterfinals", matchCount: 4 },
        { name: "Semifinals", matchCount: 2 },
        { name: "Final", matchCount: 1 },
      ]
    : [
        { name: "Quarterfinals", matchCount: 4 },
        { name: "Semifinals", matchCount: 2 },
        { name: "Final", matchCount: 1 },
      ];
}

export function formatSummary(format: TournamentFormat): string {
  validateTournamentFormat(format);
  return `Double elimination to top ${format.playoffSize}, then single elimination`;
}

export function registrationIsOpen(
  tournament: { status: string; startsAt?: string; registrationClosesAt?: string; matches?: unknown[] },
  now = Date.now(),
): boolean {
  const deadline = tournament.registrationClosesAt ?? tournament.startsAt;
  if (tournament.status !== "upcoming" || !deadline || tournament.matches?.length) return false;
  const closesAt = Date.parse(deadline);
  return Number.isFinite(closesAt) && now < closesAt;
}

export function selectHomeTournament<T extends {
  status: string;
  isRegistered?: boolean;
  startsAt?: string;
  date?: string;
}>(tournaments: T[], now = Date.now()): T | undefined {
  const newest = (items: T[]) => [...items].sort((a, b) => {
    const aTime = Date.parse(a.startsAt ?? `${a.date ?? ""}T12:00:00`);
    const bTime = Date.parse(b.startsAt ?? `${b.date ?? ""}T12:00:00`);
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  })[0];

  return newest(tournaments.filter((item) => item.status === "in_progress" && item.isRegistered))
    ?? [...tournaments]
      .filter((item) => item.status === "upcoming" && Number.isFinite(Date.parse(item.startsAt ?? "")) && Date.parse(item.startsAt!) > now)
      .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!))[0]
    ?? newest(tournaments.filter((item) => item.status === "completed"))
    ?? newest(tournaments);
}
