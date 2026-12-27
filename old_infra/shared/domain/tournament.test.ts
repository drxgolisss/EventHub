import { describe, expect, it } from "vitest";
import { applyMatchResult, generateRandomBracket, selectAutomaticPlayoffSize, selectBracketSize } from "./bracket";
import { formatSummary, knockoutRounds, registrationIsOpen, selectHomeTournament, validateTournamentFormat } from "./tournament";

describe("tournament format", () => {
  it("supports the common 24-player top-16 format", () => {
    const format = {
      fieldSize: 24,
      playoffSize: 16 as const,
      qualification: "DOUBLE_ELIMINATION" as const,
      playoff: "SINGLE_ELIMINATION" as const,
    };

    expect(() => validateTournamentFormat(format)).not.toThrow();
    expect(formatSummary(format)).toBe(
      "Double elimination to top 16, then single elimination",
    );
    expect(knockoutRounds(16).map((round) => round.matchCount)).toEqual([8, 4, 2, 1]);
  });

  it("supports a top-8 playoff", () => {
    expect(knockoutRounds(8).map((round) => round.name)).toEqual([
      "Quarterfinals",
      "Semifinals",
      "Final",
    ]);
  });

  it("rejects a playoff larger than the field", () => {
    expect(() =>
      validateTournamentFormat({
        fieldSize: 12,
        playoffSize: 16,
        qualification: "DOUBLE_ELIMINATION",
        playoff: "SINGLE_ELIMINATION",
      }),
    ).toThrow("Playoff size cannot exceed");
  });

  it("closes registration at the exact tournament start time", () => {
    const tournament = { status: "upcoming", startsAt: "2026-09-08T18:00:00+02:00", matches: [] };
    expect(registrationIsOpen(tournament, Date.parse("2026-09-08T17:59:59+02:00"))).toBe(true);
    expect(registrationIsOpen(tournament, Date.parse("2026-09-08T18:00:00+02:00"))).toBe(false);
  });

  it("uses a custom registration deadline when the organizer extends it", () => {
    const tournament = {
      status: "upcoming",
      startsAt: "2026-09-08T18:00:00+02:00",
      registrationClosesAt: "2026-09-08T18:30:00+02:00",
      matches: [],
    };
    expect(registrationIsOpen(tournament, Date.parse("2026-09-08T18:15:00+02:00"))).toBe(true);
    expect(registrationIsOpen(tournament, Date.parse("2026-09-08T18:30:00+02:00"))).toBe(false);
  });

  it("shows the player's registered in-progress tournament on Home", () => {
    const tournaments = [
      { id: "upcoming", status: "upcoming", isRegistered: true, startsAt: "2026-09-12T12:00:00+02:00" },
      { id: "active-other", status: "in_progress", isRegistered: false, startsAt: "2026-09-08T13:00:00+02:00" },
      { id: "active-player", status: "in_progress", isRegistered: true, startsAt: "2026-09-08T12:00:00+02:00" },
      { id: "completed", status: "completed", startsAt: "2026-09-07T12:00:00+02:00" },
    ];

    expect(selectHomeTournament(tournaments)?.id).toBe("active-player");
  });

  it("shows the closest upcoming tournament when the player has no active tournament", () => {
    const tournaments = [
      { id: "later", status: "upcoming", startsAt: "2026-09-12T12:00:00+02:00" },
      { id: "closest", status: "upcoming", startsAt: "2026-09-10T12:00:00+02:00" },
      { id: "older", status: "completed", startsAt: "2026-08-10T12:00:00+02:00" },
      { id: "latest", status: "completed", startsAt: "2026-09-07T12:00:00+02:00" },
    ];

    expect(selectHomeTournament(tournaments, Date.parse("2026-09-09T12:00:00+02:00"))?.id).toBe("closest");
  });

  it("shows the latest completed tournament when there is no future tournament", () => {
    const tournaments = [
      { id: "past-unstarted", status: "upcoming", startsAt: "2026-09-06T12:00:00+02:00" },
      { id: "older", status: "completed", startsAt: "2026-08-10T12:00:00+02:00" },
      { id: "latest", status: "completed", startsAt: "2026-09-07T12:00:00+02:00" },
    ];

    expect(selectHomeTournament(tournaments, Date.parse("2026-09-09T12:00:00+02:00"))?.id).toBe("latest");
  });

  it("generates the 55-node top-16 bracket with randomized opening players", () => {
    const entrants = Array.from({ length: 22 }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
    const generated = generateRandomBracket("test", entrants, 16, () => 0.37);
    expect(generated.matches).toHaveLength(55);
    expect(generated.matches.filter((match) => match.roundCode === "R1" && !match.synthetic)).toHaveLength(6);
    const openingNames = generated.matches.slice(0, 16).flatMap((match) => [match.playerA, match.playerB]).filter((player) => player.name !== "Walk Over").map((player) => player.name);
    expect(new Set(openingNames)).toEqual(new Set(entrants.map((entrant) => entrant.name)));
    expect(generated.matches.every((match) => match.winnerDestination.type === "match" || match.number === 55)).toBe(true);
    expect(generated.matches.every((match) => [match.winnerDestination, match.loserDestination].every((destination) => destination.type !== "match" || destination.matchNumber! > match.number))).toBe(true);
  });

  it("advances both players after an organizer completes a generated match", () => {
    const entrants = Array.from({ length: 24 }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
    const generated = generateRandomBracket("advance", entrants, 16, () => 0.61);
    const opening = generated.matches.find((match) => match.roundCode === "R1" && !match.synthetic)!;
    opening.playerA.score = 3;
    opening.playerB.score = 1;
    const updated = applyMatchResult(generated.matches, opening.id);
    const winnerTarget = updated.find((match) => match.id === opening.winnerDestination.matchId)!;
    const loserTarget = updated.find((match) => match.id === opening.loserDestination.matchId)!;
    expect([winnerTarget.playerA.id, winnerTarget.playerB.id]).toContain(opening.playerA.id);
    expect([loserTarget.playerA.id, loserTarget.playerB.id]).toContain(opening.playerB.id);
  });

  it("does not reset another playing match while applying a result", () => {
    const entrants = Array.from({ length: 16 }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
    const generated = generateRandomBracket("preserve-playing", entrants, 8, () => 0.42);
    const [completedNow, alreadyPlaying] = generated.matches.filter((match) => match.status === "ready").slice(0, 2);
    completedNow.playerA.score = 2;
    completedNow.playerB.score = 1;
    alreadyPlaying.status = "playing";
    alreadyPlaying.tableNumber = "4";

    const updated = applyMatchResult(generated.matches, completedNow.id);
    const preserved = updated.find((match) => match.id === alreadyPlaying.id);

    expect(preserved?.status).toBe("playing");
    expect(preserved?.tableNumber).toBe("4");
  });

  it("generates the extended 59-node top-8 bracket", () => {
    const entrants = Array.from({ length: 30 }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
    expect(generateRandomBracket("top8", entrants, 8, () => 0.23).matches).toHaveLength(59);
  });

  it("starts directly in the chosen playoff when every entrant already qualifies", () => {
    const entrants = Array.from({ length: 6 }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
    const generated = generateRandomBracket("small", entrants, 8, () => 0.51);
    expect(generated.bracketSize).toBe(16);
    expect(generated.matches).toHaveLength(7);
    expect(generated.matches.every((match) => match.stage === "playoff")).toBe(true);
    const names = generated.matches.flatMap((match) => [match.playerA.name, match.playerB.name]).filter((name) => name.startsWith("Player "));
    expect(new Set(names)).toEqual(new Set(entrants.map((entrant) => entrant.name)));
  });

  it("selects the supported bracket size from the final entrant count", () => {
    expect([2, 16, 17, 24, 25, 32, 33, 48, 49, 64].map(selectBracketSize)).toEqual([16, 16, 24, 24, 32, 32, 48, 48, 64, 64]);
  });

  it("assigns the playoff cutoff from the selected bracket size", () => {
    expect([2, 16, 17, 24, 25, 32, 33, 48, 49, 64].map(selectAutomaticPlayoffSize)).toEqual([8, 8, 16, 16, 16, 16, 16, 16, 16, 16]);
  });

  it("builds the 119-node 48-player selection with complete forward routing", () => {
    const entrants = Array.from({ length: 47 }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
    const generated = generateRandomBracket("large", entrants, 16, () => 0.43);
    expect(generated.bracketSize).toBe(48);
    expect(generated.matches).toHaveLength(119);
    const ids = new Set(generated.matches.map((match) => match.id));
    for (const match of generated.matches) {
      for (const destination of [match.winnerDestination, match.loserDestination]) {
        if (destination.type !== "match") continue;
        expect(ids.has(destination.matchId!)).toBe(true);
        expect(destination.matchNumber).toBeGreaterThan(match.number);
      }
    }
  });

  it("builds valid, fully connected routing for every supported entrant count and cutoff", () => {
    for (const playoffSize of [8, 16] as const) {
      for (let entrantCount = 2; entrantCount <= 64; entrantCount += 1) {
        const entrants = Array.from({ length: entrantCount }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
        const generated = generateRandomBracket(`all-${playoffSize}-${entrantCount}`, entrants, playoffSize, () => 0.29);
        const ids = new Set(generated.matches.map((match) => match.id));
        expect(ids.size).toBe(generated.matches.length);
        for (const match of generated.matches) {
          for (const destination of [match.winnerDestination, match.loserDestination]) {
            if (destination.type !== "match") continue;
            expect(ids.has(destination.matchId!)).toBe(true);
            expect(destination.matchNumber).toBeGreaterThan(match.number);
          }
        }
      }
    }
  });

  it("can play every supported bracket boundary through to a single completed final", () => {
    for (const playoffSize of [8, 16] as const) {
      for (const entrantCount of [2, 8, 9, 16, 17, 24, 25, 32, 33, 48, 49, 64]) {
        const entrants = Array.from({ length: entrantCount }, (_, index) => ({ playerId: String(index + 1), name: `Player ${index + 1}` }));
        let matches = generateRandomBracket(`play-${playoffSize}-${entrantCount}`, entrants, playoffSize, () => 0.41).matches;
        for (let step = 0; step < matches.length; step += 1) {
          const ready = matches.find((match) => match.status === "ready");
          if (!ready) break;
          ready.playerA.score = 2;
          ready.playerB.score = 1;
          matches = applyMatchResult(matches, ready.id);
        }
        expect(matches.every((match) => match.status === "completed")).toBe(true);
        expect(matches.filter((match) => match.winnerDestination.type === "placement" && match.winnerDestination.place === "1")).toHaveLength(1);
      }
    }
  });
});
