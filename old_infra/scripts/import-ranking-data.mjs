import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const sourceRoot = resolve(process.argv[2] ?? new URL("../../../tournament-ratings copy", import.meta.url).pathname);
const outputRoot = resolve(process.argv[3] ?? new URL("../frontend/public/data/imported", import.meta.url).pathname);

function parseCsv(input) {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  const text = input.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value);
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  const [headers, ...data] = rows;
  return data.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""])));
}

function englishRound(code) {
  if (code === "R1") return "Opening round";
  if (code.startsWith("WB")) return `Winners · round ${code.slice(2)}`;
  if (code.startsWith("LB")) return `Losers · round ${code.slice(2)}`;
  return ({ "8F": "Round of 16", QF: "Quarterfinal", SF: "Semifinal", F: "Final" })[code] ?? code;
}

function stageFor(code) {
  if (code === "R1" || code.startsWith("WB")) return "winners";
  if (code.startsWith("LB")) return "losers";
  return "playoff";
}

function placementNumber(place) {
  const first = Number(String(place).split("-")[0]);
  return Number.isFinite(first) ? first : 999;
}

function reconstructRoutes(matches, placements) {
  const appearances = new Map();
  for (const match of matches) {
    for (const side of ["playerA", "playerB"]) {
      const player = match[side];
      if (!player?.id) continue;
      const list = appearances.get(player.id) ?? [];
      list.push({ matchNumber: match.number, matchId: match.id });
      appearances.set(player.id, list);
    }
  }
  for (const list of appearances.values()) list.sort((a, b) => a.matchNumber - b.matchNumber);

  for (const match of matches) {
    const scoreA = match.playerA.score;
    const scoreB = match.playerB.score;
    const winner = scoreA > scoreB ? match.playerA : match.playerB;
    const loser = scoreA > scoreB ? match.playerB : match.playerA;
    for (const [kind, player] of [["winner", winner], ["loser", loser]]) {
      const next = (appearances.get(player.id) ?? []).find((entry) => entry.matchNumber > match.number);
      match[`${kind}Destination`] = next
        ? { type: "match", matchId: next.matchId, matchNumber: next.matchNumber }
        : { type: "placement", place: placements.get(player.id) ?? null };
    }
  }
}

function winnerOf(match) {
  return match.playerA.score > match.playerB.score ? match.playerA : match.playerB;
}

function makeWalkover(tournamentId, number, roundCode, player) {
  return {
    id: `walkover-${tournamentId}-${number}`,
    number,
    roundCode,
    roundName: englishRound(roundCode),
    stage: stageFor(roundCode),
    roundOrder: 0,
    tableNumber: null,
    status: "completed",
    startedAt: null,
    endedAt: null,
    synthetic: true,
    playerA: { ...player, score: 1 },
    playerB: { id: `walkover-${number}`, name: "Walk Over", score: 0 },
  };
}

function synthesizeWalkovers(matches, tournamentId) {
  const byNumber = new Map(matches.map((match) => [match.number, match]));
  const wb1 = matches.filter((match) => match.roundCode === "WB1").sort((a, b) => a.number - b.number);
  if (wb1.length) {
    const firstWinnersNumber = wb1[0].number;
    for (const target of wb1) {
      const offset = target.number - firstWinnersNumber;
      const sourceNumbers = [offset * 2 + 1, offset * 2 + 2];
      const existingWinners = sourceNumbers.map((number) => byNumber.get(number)).filter(Boolean).map(winnerOf);
      const candidates = [target.playerA, target.playerB].filter((player) => !existingWinners.some((winner) => winner.id === player.id));
      for (const sourceNumber of sourceNumbers) {
        if (sourceNumber >= firstWinnersNumber || byNumber.has(sourceNumber)) continue;
        const player = candidates.shift();
        if (!player) continue;
        const walkover = makeWalkover(tournamentId, sourceNumber, "R1", player);
        matches.push(walkover);
        byNumber.set(sourceNumber, walkover);
      }
    }
  }

  const lowerRounds = [...new Set(matches.map((match) => match.roundCode).filter((code) => /^LB\d+$/.test(code)))]
    .sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
  for (const roundCode of lowerRounds) {
    const roundNumber = Number(roundCode.slice(2));
    if (roundNumber <= 1 || lowerRounds.includes(`LB${roundNumber - 1}`)) continue;
    const targets = matches.filter((match) => match.roundCode === roundCode).sort((a, b) => a.number - b.number);
    const targetStart = targets[0]?.number;
    if (!targetStart) continue;
    const previousMax = Math.max(0, ...matches.filter((match) => match.number < targetStart).map((match) => match.number));
    const missingNumbers = Array.from({ length: targetStart - previousMax - 1 }, (_, index) => previousMax + index + 1);
    for (const [index, missingNumber] of missingNumbers.entries()) {
      const target = targets[index];
      if (!target) break;
      const candidate = [target.playerA, target.playerB].find((player) => {
        const previous = matches.filter((match) => match.number < target.number && [match.playerA.id, match.playerB.id].includes(player.id)).at(-1);
        return previous?.roundCode === "R1";
      }) ?? target.playerA;
      const walkover = makeWalkover(tournamentId, missingNumber, `LB${roundNumber - 1}`, candidate);
      matches.push(walkover);
      byNumber.set(missingNumber, walkover);
    }
  }

  const maximum = Math.max(...matches.map((match) => match.number));
  const ranges = maximum === 119
    ? [
        [1, 32, "R1"], [33, 48, "WB1"], [49, 64, "LB1"], [65, 80, "LB2"],
        [81, 88, "WB2"], [89, 96, "LB3"], [97, 104, "LB4"], [105, 112, "8F"],
        [113, 116, "QF"], [117, 118, "SF"], [119, 119, "F"],
      ]
    : maximum === 59
      ? [[1, 16, "R1"], [17, 24, "WB1"], [25, 32, "LB1"], [33, 40, "LB2"], [41, 44, "WB2"], [45, 48, "LB3"], [49, 52, "LB4"], [53, 56, "QF"], [57, 58, "SF"], [59, 59, "F"]]
      : [[1, 16, "R1"], [17, 24, "WB1"], [25, 32, "LB1"], [33, 40, "LB2"], [41, 48, "8F"], [49, 52, "QF"], [53, 54, "SF"], [55, 55, "F"]];
  const rangeFor = (code) => ranges.find((range) => range[2] === code);
  const targetFor = (number, code) => {
    const source = rangeFor(code);
    if (!source) return null;
    const offset = number - source[0];
    if (code === "LB1") return { code: "LB2", offset };
    if (code === "LB2" && rangeFor("LB3")) return { code: "LB3", offset: Math.floor(offset / 2) };
    if (code === "LB2" && rangeFor("8F")) return { code: "8F", offset };
    return null;
  };

  for (let pass = 0; pass < 2; pass += 1) {
    for (const [start, end, code] of ranges) {
      for (let number = start; number <= end; number += 1) {
      if (byNumber.has(number)) continue;
      const destination = targetFor(number, code);
      const targetRange = destination ? rangeFor(destination.code) : null;
      const target = targetRange ? byNumber.get(targetRange[0] + destination.offset) : null;
      if (!target) continue;
      const siblingWinners = matches.filter((match) => {
        const candidateDestination = targetFor(match.number, code);
        return match.roundCode === code && candidateDestination?.code === destination.code && candidateDestination.offset === destination.offset;
      }).map(winnerOf);
      const candidates = [target.playerA, target.playerB].filter((player) => !siblingWinners.some((winner) => winner.id === player.id));
      const candidate = code === "LB1"
        ? candidates.find((player) => matches.some((match) => match.number < target.number && match.roundCode === "R1" && [match.playerA.id, match.playerB.id].includes(player.id))) ?? candidates[0]
        : candidates[0];
      if (!candidate) continue;
      const walkover = makeWalkover(tournamentId, number, code, candidate);
      matches.push(walkover);
        byNumber.set(number, walkover);
      }
    }
  }
  matches.sort((a, b) => a.number - b.number);
}

async function main() {
  const ranking = JSON.parse(await readFile(join(sourceRoot, "docs/data/2026/ranking.json"), "utf8"));
  const tournamentIndex = JSON.parse(await readFile(join(sourceRoot, "docs/data/2026/tournaments.json"), "utf8"));
  const rankingNameById = new Map(ranking.players.map((player) => [String(player.player_id), player.player_name]));
  await mkdir(join(outputRoot, "tournaments"), { recursive: true });

  const tournamentSummaries = [];
  for (const tournament of tournamentIndex.tournaments) {
    const id = String(tournament.tournament_id);
    const matchesCsv = await readFile(join(sourceRoot, `data/2026/matches_${id}.csv`), "utf8");
    const standingsCsv = await readFile(join(sourceRoot, `data/2026/tournament_${id}.csv`), "utf8");
    const standings = parseCsv(standingsCsv).map((row) => ({
      playerId: row.player_id,
      name: rankingNameById.get(row.player_id) ?? row.player_name,
      country: row.country,
      city: row.city,
      place: row.place,
      points: Number(row.points),
    })).sort((a, b) => placementNumber(a.place) - placementNumber(b.place));
    const placements = new Map(standings.map((row) => [row.playerId, row.place]));
    const rawMatches = parseCsv(matchesCsv);
    const roundCodes = [...new Set(rawMatches.map((row) => row.round))];
    const matches = rawMatches.map((row) => ({
      id: row.match_id,
      number: Number(row.match_number),
      roundCode: row.round,
      roundName: englishRound(row.round),
      stage: stageFor(row.round),
      roundOrder: roundCodes.indexOf(row.round),
      tableNumber: row.table_number || null,
      status: row.ended_at ? "completed" : row.started_at ? "playing" : "pending",
      startedAt: row.started_at || null,
      endedAt: row.ended_at || null,
      playerA: { id: row.player_a_id, name: rankingNameById.get(row.player_a_id) ?? row.player_a_name, score: Number(row.player_a_score) },
      playerB: { id: row.player_b_id, name: rankingNameById.get(row.player_b_id) ?? row.player_b_name, score: Number(row.player_b_score) },
    })).sort((a, b) => a.number - b.number);
    synthesizeWalkovers(matches, id);
    const orderedRoundCodes = [...new Set(matches.map((match) => match.roundCode))].sort((a, b) => {
      const firstA = matches.find((match) => match.roundCode === a)?.number ?? 0;
      const firstB = matches.find((match) => match.roundCode === b)?.number ?? 0;
      return firstA - firstB;
    });
    matches.forEach((match) => { match.roundOrder = orderedRoundCodes.indexOf(match.roundCode); });
    reconstructRoutes(matches, placements);

    const playoffSize = roundCodes.includes("8F") ? 16 : 8;
    const payload = {
      id,
      name: tournament.tournament_name,
      date: tournament.tournament_date,
      venue: "Złota Biła · Warsaw",
      discipline: tournament.discipline,
      disciplineName: tournament.discipline_name,
      sourceUrl: tournament.source_url,
      entrantCount: Number(tournament.player_count),
      playoffSize,
      format: "Double elimination → single-elimination playoff",
      status: "completed",
      rounds: orderedRoundCodes.map((code, index) => ({ code, name: englishRound(code), stage: stageFor(code), order: index })),
      matches,
      standings,
    };
    await writeFile(join(outputRoot, "tournaments", `${id}.json`), `${JSON.stringify(payload)}\n`);
    tournamentSummaries.push({
      id,
      name: tournament.tournament_name,
      date: tournament.tournament_date,
      venue: payload.venue,
      discipline: tournament.discipline,
      disciplineName: tournament.discipline_name,
      entrants: payload.entrantCount,
      playoffSize,
      matchCount: matches.length,
      status: "completed",
    });
  }

  tournamentSummaries.sort((a, b) => b.date.localeCompare(a.date));
  const rankingPayload = {
    season: ranking.season,
    title: ranking.title,
    updatedAt: ranking.updated_at,
    tournamentCount: ranking.tournament_count,
    playerCount: ranking.player_count,
    annual: ranking.players.map((player) => ({
      id: String(player.player_id),
      rank: player.rank,
      name: player.player_name,
      country: player.country,
      events: player.tournaments,
      points: player.total_points,
      previousRank: player.previous_rank,
      movement: player.rank_change,
    })),
    periods: ranking.periods,
    disciplines: ranking.disciplines,
  };
  await Promise.all([
    writeFile(join(outputRoot, "ranking-2026.json"), `${JSON.stringify(rankingPayload)}\n`),
    writeFile(join(outputRoot, "tournaments-2026.json"), `${JSON.stringify(tournamentSummaries)}\n`),
    writeFile(join(outputRoot, "manifest.json"), `${JSON.stringify({
      generatedAt: new Date().toISOString(),
      source: "tournament-ratings copy",
      season: 2026,
      tournaments: tournamentSummaries.length,
      players: ranking.players.length,
      featuredTournamentId: tournamentSummaries[0]?.id,
    }, null, 2)}\n`),
  ]);
  console.log(`Imported ${tournamentSummaries.length} tournaments and ${ranking.players.length} players into ${outputRoot}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
