import type { RankingPlayer } from "../types";

function normalizedNameTokens(name: string) {
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function rankingNameKeys(name: string) {
  const tokens = normalizedNameTokens(name);
  return [tokens.join(" "), [...tokens].sort().join(" ")];
}

const canonicalAliases = new Map([
  ["alex miienko", "Oleksii Miienko"],
  ["алексеи миенко", "Oleksii Miienko"],
  ["miienko oleksii", "Oleksii Miienko"],
  ["лобов максим", "Lobov Maksym"],
  ["андреи дмитрук", "Dmytriuk Andrii"],
  ["адриан мищенко", "Mishchenko Adrian"],
  ["владимир папоу", "Papou Vladimir"],
  ["aleksandr kondratiuk", "Kondratiuk Alexandr"],
  ["alexandr kondratiuk", "Kondratiuk Alexandr"],
  ["aleh zhyhimont", "Zhygimont Aleh"],
  ["aleh zhygimont", "Zhygimont Aleh"],
]);

export function canonicalPlayerName(name: string) {
  const aliasKey = [...normalizedNameTokens(name)].sort().join(" ");
  return canonicalAliases.get(aliasKey) ?? name.trim().replace(/\s+/g, " ");
}

export function namesMatch(left: string, right: string) {
  const leftKeys = rankingNameKeys(canonicalPlayerName(left));
  const rightKeys = new Set(rankingNameKeys(canonicalPlayerName(right)));
  return leftKeys.some((key) => key.length > 0 && rightKeys.has(key));
}

export function findRankingPlayer(ranking: RankingPlayer[], displayName: string) {
  return ranking.find((player) => namesMatch(player.name, displayName));
}
