import { describe, expect, it } from "vitest";
import { challengeAcceptedText, challengeCreatedText, directChallengeText, matchCallText } from "./telegram";

describe("Telegram match calls", () => {
  it("names the opponent in the English player message", () => {
    expect(matchCallText("en", "Maria Test", "4")).toBe(
      "🎱 Attention! Your match with Maria Test is about to start at table 4.",
    );
  });

  it("provides the same call in Ukrainian", () => {
    expect(matchCallText("uk", "Maria Test", "4")).toBe("🎱 Увага! Ваш матч із Maria Test незабаром розпочнеться за столом 4.");
  });
});

describe("Telegram challenge notifications", () => {
  it("announces a 1v1 challenge with its Elo range", () => {
    const text = challengeCreatedText({ creatorName: "Maria", gameType: "one_v_one", date: "2026-09-12", startsAt: "18:00", endsAt: "20:00", minElo: 1000, maxElo: 1400, language: "en", botUrl: "https://t.me/BespinBot" });
    expect(text).toContain("New challenge in Bespin");
    expect(text).toContain("🎮 1v1");
    expect(text).toContain("Opponent Elo: 1000–1400");
    expect(text).toContain("https://t.me/BespinBot");
  });

  it("includes optional creator notes in a public challenge announcement", () => {
    const text = challengeCreatedText({ creatorName: "Maria", gameType: "one_v_one", date: "2026-09-12", startsAt: "18:00", endsAt: "20:00", notes: "Meet at table 4.", minElo: 1000, maxElo: 1400, language: "en", botUrl: "https://t.me/BespinBot" });
    expect(text).toContain("📝 Note: Meet at table 4.");
  });

  it.each(["two_v_two", "open_table"] as const)("announces %s without rating details", (gameType) => {
    const text = challengeCreatedText({ creatorName: "Maria", gameType, date: "2026-09-12", startsAt: "18:00", endsAt: "20:00", language: "uk", botUrl: "https://t.me/BespinBot" });
    expect(text).toContain("Новий виклик у Bespin");
    expect(text).not.toContain("Elo");
  });

  it("includes a consented Telegram username and the agreed schedule", () => {
    expect(challengeAcceptedText({ accepterName: "Maria", accepterUsername: "maria_pool", date: "2026-09-12", startsAt: "18:00", endsAt: "20:00", language: "en" }))
      .toBe("🎱 Maria (@maria_pool) accepted your challenge for 2026-09-12, 18:00–20:00.");
  });

  it("does not expose a Telegram username without consent", () => {
    expect(challengeAcceptedText({ accepterName: "Maria", date: "2026-09-12", startsAt: "18:00", endsAt: "20:00", language: "en" }))
      .not.toContain("@");
  });

  it("formats a private player invitation with the challenger and schedule", () => {
    const text = directChallengeText({ creatorName: "Maria", creatorUsername: "maria_pool", creatorElo: 1260, date: "2026-09-15", startsAt: "18:00", endsAt: "20:00", notes: "Race to five.", language: "en" });
    expect(text).toContain("@maria_pool challenges you to a 1v1 match");
    expect(text).toContain("2026-09-15");
    expect(text).toContain("18:00–20:00");
    expect(text).toContain("Challenger Elo: 1260");
    expect(text).toContain("📝 Note: Race to five.");
    expect(text).toContain("Visit Bespin to accept");
  });
});
