export interface RankingRow {
  rank: number;
  name: string;
  points: number;
  events: number;
  movement: number;
}

export const ranking: RankingRow[] = [
  { rank: 1, name: "Kirill Trachuk", points: 187, events: 11, movement: 0 },
  { rank: 2, name: "Vladislav Sobachynskyi", points: 174, events: 10, movement: 1 },
  { rank: 3, name: "Daniil Kurchevskyi", points: 166, events: 9, movement: -1 },
  { rank: 4, name: "Yevhenii Babliuk", points: 151, events: 8, movement: 2 },
  { rank: 5, name: "Oleksandr Talanenko", points: 143.5, events: 7, movement: 0 },
  { rank: 6, name: "Volodymyr Polovko", points: 137, events: 8, movement: 1 },
  { rank: 7, name: "Roman Tikhonov", points: 128.5, events: 9, movement: -1 },
  { rank: 8, name: "Maxim Haiderov", points: 119, events: 6, movement: 3 },
];

export const tournaments = [
  {
    id: "autumn-open",
    name: "Autumn Open",
    date: "20 September 2026",
    venue: "Złota Biła · Warsaw",
    entrants: 24,
    status: "REGISTRATION_OPEN" as const,
    playoffSize: 16 as const,
  },
  {
    id: "summer-cup",
    name: "Summer Club Cup",
    date: "23 August 2026",
    venue: "Złota Biła · Warsaw",
    entrants: 24,
    status: "COMPLETED" as const,
    playoffSize: 16 as const,
  },
  {
    id: "july-ranking",
    name: "July Ranking Event",
    date: "26 July 2026",
    venue: "Złota Biła · Warsaw",
    entrants: 23,
    status: "COMPLETED" as const,
    playoffSize: 16 as const,
  },
];

export const qualificationMatches = [
  { id: 1, bracket: "W", playerA: "K. Trachuk", playerB: "A. Talanenko", score: "3 : 1" },
  { id: 2, bracket: "W", playerA: "D. Kurchevskyi", playerB: "V. Polovko", score: "2 : 3" },
  { id: 3, bracket: "L", playerA: "A. Talanenko", playerB: "R. Tikhonov", score: "3 : 2" },
  { id: 4, bracket: "L", playerA: "D. Kurchevskyi", playerB: "M. Haiderov", score: "—" },
];

export const playoffRounds = [
  { name: "Round of 16", matches: 8 },
  { name: "Quarterfinals", matches: 4 },
  { name: "Semifinals", matches: 2 },
  { name: "Final", matches: 1 },
];
