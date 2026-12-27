import { describe, expect, it } from "vitest";
import { calculateHeadToHead } from "./head-to-head";
import type { HeadToHeadMatch } from "../types";

const match = (id: string, discipline: string, playerAName: string, playerBName: string, winnerName: string): HeadToHeadMatch => ({
  id,
  tournamentId: `t-${id}`,
  tournamentName: `Tournament ${id}`,
  date: `2026-0${id}-01`,
  discipline,
  playerAName,
  playerBName,
  scoreA: winnerName === playerAName ? 4 : 2,
  scoreB: winnerName === playerBName ? 4 : 2,
  winnerName,
});

describe("calculateHeadToHead", () => {
  it("counts both player positions and groups wins by discipline", () => {
    const matches = [
      match("1", "combined", "Alex", "Maria", "Alex"),
      match("2", "combined", "Maria", "Alex", "Maria"),
      match("3", "dynamic", "Maria", "Alex", "Alex"),
      match("4", "free", "Someone", "Else", "Else"),
    ];
    const result = calculateHeadToHead(matches, " Alex ", "Maria");
    expect(result).toMatchObject({ total: 3, playerAWins: 2, playerBWins: 1, playerAPercentage: 67, playerBPercentage: 33 });
    expect(result.disciplines).toEqual([
      { discipline: "combined", matches: 2, playerAWins: 1, playerBWins: 1 },
      { discipline: "dynamic", matches: 1, playerAWins: 1, playerBWins: 0 },
    ]);
  });

  it("returns no comparison when the same player is selected twice", () => {
    expect(calculateHeadToHead([match("1", "combined", "Alex", "Maria", "Alex")], "Alex", "alex").total).toBe(0);
  });

  it("matches historical names when first name and surname are reversed", () => {
    const result = calculateHeadToHead(
      [match("1", "combined", "Oleksii Miienko", "Talanenko Oleksandr", "Oleksii Miienko")],
      "Miienko Oleksii",
      "Talanenko Oleksandr",
    );
    expect(result).toMatchObject({ total: 1, playerAWins: 1, playerAPercentage: 100 });
  });
});
