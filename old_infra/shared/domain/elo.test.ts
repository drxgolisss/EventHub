import { describe, expect, it } from "vitest";
import { calculateEloChange, expectedEloScore, isPlayerLevel, startingEloForLevel } from "./elo";

describe("player Elo onboarding", () => {
  it("assigns the configured starting Elo for every level", () => {
    expect(startingEloForLevel("beginner")).toBe(800);
    expect(startingEloForLevel("amateur")).toBe(1200);
    expect(startingEloForLevel("pro")).toBe(1600);
  });

  it("accepts only supported player levels", () => {
    expect(isPlayerLevel("beginner")).toBe(true);
    expect(isPlayerLevel("amateur")).toBe(true);
    expect(isPlayerLevel("pro")).toBe(true);
    expect(isPlayerLevel("expert")).toBe(false);
  });

  it("changes equal ratings by 16 points", () => {
    expect(calculateEloChange(1200, 1200, true)).toMatchObject({ deltaA: 16, deltaB: -16, nextA: 1216, nextB: 1184 });
    expect(calculateEloChange(1200, 1200, false)).toMatchObject({ deltaA: -16, deltaB: 16, nextA: 1184, nextB: 1216 });
  });

  it("rewards an upset more than an expected win", () => {
    const underdogWin = calculateEloChange(1000, 1200, true);
    const favoriteWin = calculateEloChange(1200, 1000, true);
    expect(underdogWin.deltaA).toBe(24);
    expect(favoriteWin.deltaA).toBe(8);
  });

  it("is zero-sum and capped at 32 even for extreme mismatches", () => {
    const upset = calculateEloChange(800, 2000, true);
    expect(upset.deltaA).toBe(32);
    expect(upset.deltaB).toBe(-32);
    expect(upset.nextA + upset.nextB).toBe(2800);
    expect(expectedEloScore(800, 2000)).toBeLessThan(0.01);
  });

  it("respects the zero and 4000 rating boundaries", () => {
    expect(calculateEloChange(3999, 1000, true)).toMatchObject({ deltaA: 1, nextA: 4000, nextB: 999 });
    expect(calculateEloChange(4000, 0, true)).toMatchObject({ deltaA: 0, deltaB: 0, nextA: 4000, nextB: 0 });
  });
});
