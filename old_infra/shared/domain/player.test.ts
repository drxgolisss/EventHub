import { describe, expect, it } from "vitest";
import { canonicalPlayerName, findRankingPlayer, namesMatch } from "./player";
import type { RankingPlayer } from "../types";

const standing: RankingPlayer = { id: "53373", rank: 7, name: "Oleksii Miienko", country: "UKR", events: 8, points: 113.5, movement: 0 };

describe("profile ranking lookup", () => {
  it("matches the profile display name to the annual standing", () => {
    expect(findRankingPlayer([standing], "Oleksii Miienko")).toEqual(standing);
  });

  it("accepts reversed first and last name order", () => {
    expect(findRankingPlayer([standing], "Miienko Oleksii")).toEqual(standing);
  });

  it("merges Miienko Alex into the Oleksii Miienko identity", () => {
    expect(canonicalPlayerName("Miienko Alex")).toBe("Oleksii Miienko");
    expect(canonicalPlayerName("Миенко Алексей")).toBe("Oleksii Miienko");
    expect(namesMatch("Miienko Alex", "Oleksii Miienko")).toBe(true);
  });

  it("standardizes confirmed transliterated player aliases", () => {
    expect(canonicalPlayerName("Лобов Максим")).toBe("Lobov Maksym");
    expect(canonicalPlayerName("Дмитрук Андрей")).toBe("Dmytriuk Andrii");
    expect(canonicalPlayerName("Мищенко Адриан")).toBe("Mishchenko Adrian");
    expect(canonicalPlayerName("Папоу Владимир")).toBe("Papou Vladimir");
    expect(canonicalPlayerName("Kondratiuk Aleksandr")).toBe("Kondratiuk Alexandr");
    expect(canonicalPlayerName("Zhyhimont Aleh")).toBe("Zhygimont Aleh");
  });

  it("normalizes case and diacritics without fuzzy false positives", () => {
    expect(namesMatch("Іван Петренко", "іван петрeнко")).toBe(false);
    expect(findRankingPlayer([standing], "Alex Mienko")).toBeUndefined();
  });
});
