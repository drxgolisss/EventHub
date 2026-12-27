import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const sourceDirectory = new URL("../frontend/public/data/imported/tournaments/", import.meta.url);
const outputPath = new URL("../frontend/public/data/imported/head-to-head-2026.json", import.meta.url);
const files = (await readdir(sourceDirectory)).filter((file) => file.endsWith(".json")).sort();
const matches = [];
const canonicalAliases = new Map([
  ["alex miienko", "Oleksii Miienko"],
  ["алексей миенко", "Oleksii Miienko"],
  ["miienko oleksii", "Oleksii Miienko"],
  ["лобов максим", "Lobov Maksym"],
  ["андрей дмитрук", "Dmytriuk Andrii"],
  ["адриан мищенко", "Mishchenko Adrian"],
  ["владимир папоу", "Papou Vladimir"],
  ["aleksandr kondratiuk", "Kondratiuk Alexandr"],
  ["alexandr kondratiuk", "Kondratiuk Alexandr"],
  ["aleh zhyhimont", "Zhygimont Aleh"],
  ["aleh zhygimont", "Zhygimont Aleh"],
]);
const canonicalPlayerName = (name) => {
  const key = name.trim().toLowerCase().split(/\s+/).sort().join(" ");
  return canonicalAliases.get(key) ?? name;
};

for (const file of files) {
  const tournament = JSON.parse(await readFile(join(sourceDirectory.pathname, file), "utf8"));
  for (const match of tournament.matches ?? []) {
    if (match.status !== "completed" || match.synthetic || !match.playerA?.name || !match.playerB?.name) continue;
    if ([match.playerA.name, match.playerB.name].some((name) => name === "TBD" || name === "Walk Over")) continue;
    const scoreA = Number(match.playerA.score);
    const scoreB = Number(match.playerB.score);
    if (!Number.isFinite(scoreA) || !Number.isFinite(scoreB) || scoreA === scoreB) continue;
    const playerAName = canonicalPlayerName(match.playerA.name);
    const playerBName = canonicalPlayerName(match.playerB.name);
    matches.push({
      id: `imported-${tournament.id}-${match.id}`,
      tournamentId: String(tournament.id),
      tournamentName: tournament.name,
      date: tournament.date,
      discipline: tournament.discipline === "continuation" ? "free_continuation" : tournament.discipline,
      playerAName,
      playerBName,
      scoreA,
      scoreB,
      winnerName: scoreA > scoreB ? playerAName : playerBName,
    });
  }
}

await writeFile(outputPath, `${JSON.stringify(matches)}\n`);
console.log(`Wrote ${matches.length} completed matches to ${outputPath.pathname}`);
