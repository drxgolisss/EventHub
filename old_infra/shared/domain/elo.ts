export type PlayerLevel = "beginner" | "amateur" | "pro";

const startingElo: Record<PlayerLevel, number> = {
  beginner: 800,
  amateur: 1200,
  pro: 1600,
};

export function startingEloForLevel(level: PlayerLevel): number {
  return startingElo[level];
}

export function isPlayerLevel(value: unknown): value is PlayerLevel {
  return value === "beginner" || value === "amateur" || value === "pro";
}

export interface EloChange {
  expectedA: number;
  deltaA: number;
  deltaB: number;
  nextA: number;
  nextB: number;
}

const eloKFactor = 32;
const minimumElo = 0;
const maximumElo = 4000;

export function expectedEloScore(playerRating: number, opponentRating: number): number {
  return 1 / (1 + 10 ** ((opponentRating - playerRating) / 400));
}

export function calculateEloChange(ratingA: number, ratingB: number, playerAWon: boolean): EloChange {
  const expectedA = expectedEloScore(ratingA, ratingB);
  const rawDeltaA = Math.round(eloKFactor * ((playerAWon ? 1 : 0) - expectedA));
  const requestedMagnitude = Math.max(1, Math.min(eloKFactor, Math.abs(rawDeltaA)));
  const winnerRating = playerAWon ? ratingA : ratingB;
  const loserRating = playerAWon ? ratingB : ratingA;
  const magnitude = Math.min(requestedMagnitude, maximumElo - winnerRating, loserRating - minimumElo);
  const deltaA = playerAWon ? magnitude : -magnitude;
  return {
    expectedA,
    deltaA,
    deltaB: deltaA === 0 ? 0 : -deltaA,
    nextA: ratingA + deltaA,
    nextB: ratingB - deltaA,
  };
}
