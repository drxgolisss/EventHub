import { describe, expect, it } from "vitest";
import { challengeCapacity, challengeEloRange, hasChallengeWindowEnded, isChallengeGameType, isEloMatchedChallenge, isValidChallengeScore, isValidChallengeTimeWindow, requiresHostApproval } from "./challenge";

describe("player challenges", () => {
  it("sets capacity from the selected match type", () => {
    expect(challengeCapacity("one_v_one")).toBe(2);
    expect(challengeCapacity("two_v_two")).toBe(4);
    expect(challengeCapacity("open_table")).toBe(4);
  });

  it("defaults cleanly around the creator and allows the full Elo range", () => {
    expect(challengeEloRange(1200, -350, 350)).toEqual({ minElo: 850, maxElo: 1550 });
    expect(challengeEloRange(100, -300, 300)).toEqual({ minElo: 0, maxElo: 400 });
    expect(challengeEloRange(1200, -4000, 4000)).toEqual({ minElo: 0, maxElo: 4000 });
    expect(challengeEloRange(1200, 200, -200)).toEqual({ minElo: 1200, maxElo: 1200 });
  });

  it("applies Elo matchmaking only to 1v1 challenges", () => {
    expect(isEloMatchedChallenge("one_v_one")).toBe(true);
    expect(isEloMatchedChallenge("two_v_two")).toBe(false);
    expect(isEloMatchedChallenge("open_table")).toBe(false);
  });

  it("requires host approval only for open-table challenges", () => {
    expect(requiresHostApproval("open_table")).toBe(true);
    expect(requiresHostApproval("one_v_one")).toBe(false);
    expect(requiresHostApproval("two_v_two")).toBe(false);
  });

  it("recognizes only supported match types", () => {
    expect(isChallengeGameType("one_v_one")).toBe(true);
    expect(isChallengeGameType("two_v_two")).toBe(true);
    expect(isChallengeGameType("open_table")).toBe(true);
    expect(isChallengeGameType("tournament")).toBe(false);
  });

  it("accepts flexible non-tied final scores", () => {
    expect(isValidChallengeScore(3, 1)).toBe(true);
    expect(isValidChallengeScore(4, 2)).toBe(true);
    expect(isValidChallengeScore(50, 40)).toBe(true);
    expect(isValidChallengeScore(3, 3)).toBe(false);
    expect(isValidChallengeScore(-1, 3)).toBe(false);
    expect(isValidChallengeScore(1.5, 0)).toBe(false);
    expect(isValidChallengeScore(1000, 0)).toBe(false);
  });

  it("ends a challenge only after its availability window finishes", () => {
    expect(hasChallengeWindowEnded("2026-09-10", "20:00", "2026-09-10", "18:00")).toBe(false);
    expect(hasChallengeWindowEnded("2026-09-10", "20:00", "2026-09-10", "20:00")).toBe(true);
    expect(hasChallengeWindowEnded("2026-09-09", "23:59", "2026-09-10", "09:00")).toBe(true);
  });

  it("requires a valid increasing challenge time window", () => {
    expect(isValidChallengeTimeWindow("18:00", "20:00")).toBe(true);
    expect(isValidChallengeTimeWindow("20:00", "18:00")).toBe(false);
    expect(isValidChallengeTimeWindow("18:00", "18:00")).toBe(false);
    expect(isValidChallengeTimeWindow("6pm", "20:00")).toBe(false);
  });
});
