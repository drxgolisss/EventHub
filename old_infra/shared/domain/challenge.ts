export type ChallengeGameType = "one_v_one" | "two_v_two" | "open_table";

export function challengeCapacity(gameType: ChallengeGameType): 2 | 4 {
  return gameType === "one_v_one" ? 2 : 4;
}

export function isEloMatchedChallenge(gameType: ChallengeGameType): boolean {
  return gameType === "one_v_one";
}

export function requiresHostApproval(gameType: ChallengeGameType): boolean {
  return gameType === "open_table";
}

export function challengeEloRange(creatorElo: number, minimumOffset: number, maximumOffset: number) {
  const minOffset = Math.max(-4000, Math.min(0, Math.round(minimumOffset)));
  const maxOffset = Math.max(0, Math.min(4000, Math.round(maximumOffset)));
  return {
    minElo: Math.max(0, creatorElo + minOffset),
    maxElo: Math.min(4000, creatorElo + maxOffset),
  };
}

export function isChallengeGameType(value: unknown): value is ChallengeGameType {
  return value === "one_v_one" || value === "two_v_two" || value === "open_table";
}

export function isValidChallengeScore(scoreA: number, scoreB: number): boolean {
  return Number.isInteger(scoreA)
    && Number.isInteger(scoreB)
    && scoreA >= 0
    && scoreA <= 999
    && scoreB >= 0
    && scoreB <= 999
    && scoreA !== scoreB;
}

export function hasChallengeWindowEnded(gameDate: string, endsAt: string, currentDate: string, currentTime: string): boolean {
  return gameDate < currentDate || (gameDate === currentDate && endsAt <= currentTime);
}

export function isValidChallengeTimeWindow(startsAt: unknown, endsAt: unknown): boolean {
  return typeof startsAt === "string"
    && typeof endsAt === "string"
    && /^\d{2}:\d{2}$/.test(startsAt)
    && /^\d{2}:\d{2}$/.test(endsAt)
    && startsAt < endsAt;
}
