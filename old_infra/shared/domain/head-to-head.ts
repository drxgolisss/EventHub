import type { HeadToHeadMatch } from "../types";
import { namesMatch } from "./player";

export interface HeadToHeadDisciplineStat {
  discipline: string;
  matches: number;
  playerAWins: number;
  playerBWins: number;
}

export interface HeadToHeadStats {
  matches: HeadToHeadMatch[];
  total: number;
  playerAWins: number;
  playerBWins: number;
  playerAPercentage: number;
  playerBPercentage: number;
  disciplines: HeadToHeadDisciplineStat[];
}

export function calculateHeadToHead(matches: HeadToHeadMatch[], playerA: string, playerB: string): HeadToHeadStats {
  const relevant = playerA.trim() && playerB.trim() && !namesMatch(playerA, playerB)
    ? matches.filter((match) => {
      return (namesMatch(match.playerAName, playerA) && namesMatch(match.playerBName, playerB))
        || (namesMatch(match.playerAName, playerB) && namesMatch(match.playerBName, playerA));
    })
    : [];
  const playerAWins = relevant.filter((match) => namesMatch(match.winnerName, playerA)).length;
  const playerBWins = relevant.filter((match) => namesMatch(match.winnerName, playerB)).length;
  const disciplines = new Map<string, HeadToHeadDisciplineStat>();
  for (const match of relevant) {
    const stat = disciplines.get(match.discipline) ?? { discipline: match.discipline, matches: 0, playerAWins: 0, playerBWins: 0 };
    stat.matches += 1;
    if (namesMatch(match.winnerName, playerA)) stat.playerAWins += 1;
    if (namesMatch(match.winnerName, playerB)) stat.playerBWins += 1;
    disciplines.set(match.discipline, stat);
  }
  const total = relevant.length;
  return {
    matches: [...relevant].sort((left, right) => right.date.localeCompare(left.date)),
    total,
    playerAWins,
    playerBWins,
    playerAPercentage: total ? Math.round((playerAWins / total) * 100) : 0,
    playerBPercentage: total ? Math.round((playerBWins / total) * 100) : 0,
    disciplines: [...disciplines.values()].sort((left, right) => right.matches - left.matches || left.discipline.localeCompare(right.discipline)),
  };
}
