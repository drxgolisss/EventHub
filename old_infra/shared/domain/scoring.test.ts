import { describe, expect, it } from "vitest";
import { calculateTournamentStandings, mergeLiveRankings, pointsForPlace, type ScoringMatch } from "./scoring";

describe("tournament scoring", () => {
  it("reproduces every placement band from the imported 47-player tournament", () => {
    expect(pointsForPlace(47, "1")).toBe(43.5);
    expect(pointsForPlace(47, "2")).toBe(31.5);
    expect(pointsForPlace(47, "3-4")).toBe(25.5);
    expect(pointsForPlace(47, "5-8")).toBe(21.5);
    expect(pointsForPlace(47, "9-16")).toBe(19.5);
    expect(pointsForPlace(47, "17-24")).toBe(15.5);
    expect(pointsForPlace(47, "25-32")).toBe(11.5);
    expect(pointsForPlace(47, "33-47")).toBe(7.5);
  });

  it("reproduces top-8 cutoff bands and keeps the minimum half point", () => {
    expect(pointsForPlace(23, "9-12")).toBe(7.5);
    expect(pointsForPlace(23, "13-16")).toBe(5.5);
    expect(pointsForPlace(23, "17-23")).toBe(3.5);
    expect(pointsForPlace(17, "17")).toBe(0.5);
  });

  it("derives champion, playoff bands, and qualification bands from terminal losses", () => {
    const participants = Array.from({ length: 24 }, (_, index) => ({ id: String(index + 1), name: `Player ${index + 1}` }));
    const matches: ScoringMatch[] = [
      { stage: "playoff", roundCode: "F", status: "completed", playerAId: "1", playerBId: "2", winnerId: "1", loserEliminated: true },
      { stage: "playoff", roundCode: "SF", status: "completed", playerAId: "1", playerBId: "3", winnerId: "1", loserEliminated: true },
      { stage: "playoff", roundCode: "SF", status: "completed", playerAId: "2", playerBId: "4", winnerId: "2", loserEliminated: true },
      { stage: "losers", roundCode: "LB2", status: "completed", playerAId: "5", playerBId: "17", winnerId: "5", loserEliminated: true },
      { stage: "losers", roundCode: "LB1", status: "completed", playerAId: "18", playerBId: "24", winnerId: "18", loserEliminated: true },
    ];
    const standings = calculateTournamentStandings(participants, matches, 16);
    expect(standings.find((row) => row.playerId === "1")?.place).toBe("1");
    expect(standings.find((row) => row.playerId === "2")?.place).toBe("2");
    expect(standings.find((row) => row.playerId === "3")?.place).toBe("3-4");
    expect(standings.find((row) => row.playerId === "17")?.place).toBe("17-24");
    expect(standings.find((row) => row.playerId === "24")?.place).toBe("17-24");
  });
});

describe("live ranking merge", () => {
  it("adds a completed event to an imported player and appends a new player", () => {
    const result = mergeLiveRankings(
      [{ id: "1", rank: 1, name: "Existing Player", country: "UKR", events: 2, points: 20, movement: 0 }],
      [],
      { entries: [
        { userId: "1", name: "Existing Player", country: "UKR", discipline: "annual", points: 10, tournamentsPlayed: 1 },
        { userId: "2", name: "New Player", country: "", discipline: "annual", points: 5, tournamentsPlayed: 1 },
      ], tournamentCounts: {} },
    );
    expect(result.annual[0]).toMatchObject({ name: "Existing Player", points: 30, events: 3 });
    expect(result.annual[1]).toMatchObject({ name: "New Player", points: 5, events: 1 });
  });
});
