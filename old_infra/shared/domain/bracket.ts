import type { BracketMatch, MatchDestination, MatchPlayer, TournamentEntrant } from "../types";

export type BracketSize = 16 | 24 | 32 | 48 | 64;
export type PlayoffSize = 8 | 16;

export interface GeneratedBracket {
  bracketSize: BracketSize;
  rounds: Array<{ code: string; name: string; stage: string; order: number }>;
  matches: BracketMatch[];
}

interface Layer {
  key: string;
  code: string;
  name: string;
  stage: BracketMatch["stage"];
  count: number;
  order: number;
}

type Route = { type: "node"; key: string } | { type: "placement"; place: string | null };
type Node = { key: string; layer: Layer; index: number; number: number };

const bracketSizes: BracketSize[] = [16, 24, 32, 48, 64];
const placeholder = (id: string): MatchPlayer => ({ id, name: "TBD", score: 0 });
const walkover = (id: string): MatchPlayer => ({ id, name: "Walk Over", score: 0 });
const playerFromEntrant = (entrant: TournamentEntrant): MatchPlayer => ({ id: entrant.playerId, name: entrant.name, score: 0 });
const isKnown = (player: MatchPlayer) => player.name !== "TBD" && player.name !== "Walk Over";

export function selectBracketSize(entrantCount: number): BracketSize {
  if (!Number.isInteger(entrantCount) || entrantCount < 2 || entrantCount > 64) throw new RangeError("Bracket generation requires 2 to 64 registered players.");
  return bracketSizes.find((size) => entrantCount <= size) ?? 64;
}

export function selectAutomaticPlayoffSize(entrantCount: number): PlayoffSize {
  return selectBracketSize(entrantCount) === 16 ? 8 : 16;
}

function nextPowerOfTwo(value: number) {
  let result = 1;
  while (result < value) result *= 2;
  return result;
}

function shuffled<T>(values: T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function playoffLayers(playoffSize: PlayoffSize, startOrder: number): Layer[] {
  const layers: Layer[] = [];
  let count = playoffSize / 2;
  let order = startOrder;
  while (count >= 1) {
    const code = count === 8 ? "8F" : count === 4 ? "QF" : count === 2 ? "SF" : "F";
    const name = count === 8 ? "Round of 16" : count === 4 ? "Quarterfinal" : count === 2 ? "Semifinal" : "Final";
    layers.push({ key: `P${layers.length}`, code, name, stage: "playoff", count, order: order++ });
    count /= 2;
  }
  return layers;
}

function buildLayers(virtualSize: number, playoffSize: PlayoffSize): { layers: Layer[]; upperRounds: number } {
  if (virtualSize === playoffSize) return { layers: playoffLayers(playoffSize, 0), upperRounds: 0 };
  const upperRounds = Math.log2(virtualSize / playoffSize) + 1;
  const layers: Layer[] = [];
  let order = 0;
  layers.push({ key: "U0", code: "R1", name: "Opening round", stage: "winners", count: virtualSize / 2, order: order++ });
  for (let upper = 1; upper < upperRounds; upper += 1) {
    const count = virtualSize / 2 ** (upper + 1);
    layers.push({ key: `U${upper}`, code: `WB${upper}`, name: `Winners · round ${upper}`, stage: "winners", count, order: order++ });
    const firstLower = upper === 1 ? 0 : upper * 2 - 2;
    for (const lower of [firstLower, firstLower + 1]) {
      layers.push({ key: `L${lower}`, code: `LB${lower + 1}`, name: `Losers · round ${lower + 1}`, stage: "losers", count, order: order++ });
    }
  }
  return { layers: [...layers, ...playoffLayers(playoffSize, order)], upperRounds };
}

function placement(label: string | null): Route {
  return { type: "placement", place: label };
}

function buildRoutes(layers: Layer[], upperRounds: number): Map<string, { winner: Route; loser: Route }> {
  const routes = new Map<string, { winner: Route; loser: Route }>();
  const layerByKey = new Map(layers.map((layer) => [layer.key, layer]));
  const node = (key: string, index: number): Route => ({ type: "node", key: `${key}-${index}` });
  const firstPlayoff = layers.find((layer) => layer.key === "P0")!;
  if (upperRounds === 0) {
    for (const layer of layers) {
      for (let index = 0; index < layer.count; index += 1) {
        const next = layerByKey.get(`P${Number(layer.key.slice(1)) + 1}`);
        routes.set(`${layer.key}-${index}`, { winner: next ? node(next.key, Math.floor(index / 2)) : placement("1"), loser: placement(next ? (next.count === 1 ? "3-4" : next.count === 2 ? "5-8" : "9-16") : "2") });
      }
    }
    return routes;
  }
  const opening = layerByKey.get("U0")!;
  for (let index = 0; index < opening.count; index += 1) routes.set(`U0-${index}`, { winner: node("U1", Math.floor(index / 2)), loser: node("L0", Math.floor(index / 2)) });
  for (let upper = 1; upper < upperRounds; upper += 1) {
    const layer = layerByKey.get(`U${upper}`)!;
    const finalUpper = upper === upperRounds - 1;
    const lowerTarget = layerByKey.get(`L${upper * 2 - 1}`)!;
    for (let index = 0; index < layer.count; index += 1) {
      routes.set(`${layer.key}-${index}`, { winner: finalUpper ? node(firstPlayoff.key, index) : node(`U${upper + 1}`, Math.floor(index / 2)), loser: node(lowerTarget.key, lowerTarget.count - 1 - index) });
    }
  }
  const lowerCount = upperRounds * 2 - 2;
  for (let lower = 0; lower < lowerCount; lower += 1) {
    const layer = layerByKey.get(`L${lower}`)!;
    const finalLower = lower === lowerCount - 1;
    for (let index = 0; index < layer.count; index += 1) {
      const nextLower = layerByKey.get(`L${lower + 1}`);
      const winner = finalLower ? node(firstPlayoff.key, firstPlayoff.count - 1 - index) : node(nextLower!.key, lower % 2 === 1 ? Math.floor(index / 2) : index);
      const survivorsAfter = finalLower ? firstPlayoff.count * 2 : nextLower!.count * 2;
      routes.set(`${layer.key}-${index}`, { winner, loser: placement(`Eliminated · ${survivorsAfter + 1}+`) });
    }
  }
  const playoff = layers.filter((layer) => layer.stage === "playoff");
  for (let round = 0; round < playoff.length; round += 1) {
    const layer = playoff[round];
    const next = playoff[round + 1];
    for (let index = 0; index < layer.count; index += 1) routes.set(`${layer.key}-${index}`, { winner: next ? node(next.key, Math.floor(index / 2)) : placement("1"), loser: placement(next ? (next.count === 1 ? "3-4" : next.count === 2 ? "5-8" : "9-16") : "2") });
  }
  return routes;
}

function setDestinationPlayer(matches: BracketMatch[], destination: MatchDestination, player: MatchPlayer) {
  if (destination.type !== "match" || !destination.matchId || !destination.slot) return;
  const target = matches.find((match) => match.id === destination.matchId);
  if (target) target[destination.slot === "A" ? "playerA" : "playerB"] = { ...player, score: 0 };
}

function settleAutomaticMatches(matches: BracketMatch[], openingIds: Set<string>) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const match of matches) {
      if (match.status === "completed" || openingIds.has(match.id)) continue;
      const sources = matches.filter((source) => source.winnerDestination.matchId === match.id || source.loserDestination.matchId === match.id);
      if (!sources.length || sources.some((source) => source.status !== "completed")) continue;
      const known = [match.playerA, match.playerB].filter(isKnown);
      if (known.length === 2) {
        if (match.status === "pending") match.status = "ready";
        continue;
      }
      match.synthetic = true;
      match.status = "completed";
      if (known.length === 1) {
        match.playerA = { ...known[0], score: 1 };
        match.playerB = walkover(`${match.id}-walkover`);
        setDestinationPlayer(matches, match.winnerDestination, known[0]);
      } else {
        match.playerA = walkover(`${match.id}-empty-a`);
        match.playerB = walkover(`${match.id}-empty-b`);
      }
      changed = true;
    }
  }
}

function seedOpeningMatches(matches: BracketMatch[], opening: BracketMatch[], entrants: TournamentEntrant[], random: () => number) {
  const players = shuffled(entrants, random).map(playerFromEntrant);
  const matchOrder = shuffled(opening.map((_, index) => index), random);
  const pairs: Array<Array<MatchPlayer | undefined>> = opening.map(() => [undefined, undefined]);
  players.forEach((player, playerIndex) => {
    const pairIndex = matchOrder[playerIndex % opening.length];
    if (playerIndex < opening.length) pairs[pairIndex][random() < 0.5 ? 0 : 1] = player;
    else pairs[pairIndex][pairs[pairIndex][0] ? 1 : 0] = player;
  });
  opening.forEach((match, index) => {
    const known = pairs[index].filter(Boolean) as MatchPlayer[];
    if (known.length === 2) {
      match.playerA = known[0];
      match.playerB = known[1];
      match.status = "ready";
    } else if (known.length === 1) {
      match.playerA = { ...known[0], score: 1 };
      match.playerB = walkover(`${match.id}-walkover`);
      match.synthetic = true;
      match.status = "completed";
      setDestinationPlayer(matches, match.winnerDestination, known[0]);
    } else {
      match.playerA = walkover(`${match.id}-empty-a`);
      match.playerB = walkover(`${match.id}-empty-b`);
      match.synthetic = true;
      match.status = "completed";
    }
  });
}

export function generateRandomBracket(tournamentId: string, entrants: TournamentEntrant[], playoffSize: PlayoffSize, random: () => number = Math.random): GeneratedBracket {
  const bracketSize = selectBracketSize(entrants.length);
  const virtualSize = entrants.length <= playoffSize ? playoffSize : nextPowerOfTwo(bracketSize);
  const { layers, upperRounds } = buildLayers(virtualSize, playoffSize);
  const routes = buildRoutes(layers, upperRounds);
  const nodes: Node[] = [];
  for (const layer of layers) for (let index = 0; index < layer.count; index += 1) nodes.push({ key: `${layer.key}-${index}`, layer, index, number: nodes.length + 1 });
  const nodeByKey = new Map(nodes.map((item) => [item.key, item]));
  const incoming = new Map<string, number>();
  const destination = (route: Route): MatchDestination => {
    if (route.type === "placement") return { type: "placement", place: route.place };
    const target = nodeByKey.get(route.key)!;
    const count = incoming.get(route.key) ?? 0;
    if (count > 1) throw new Error(`Match #${target.number} has more than two incoming routes.`);
    incoming.set(route.key, count + 1);
    return { type: "match", matchId: `${tournamentId}-match-${target.number}`, matchNumber: target.number, slot: count === 0 ? "A" : "B" };
  };
  const matches = nodes.map((item): BracketMatch => {
    const route = routes.get(item.key)!;
    return { id: `${tournamentId}-match-${item.number}`, number: item.number, roundCode: item.layer.code, roundName: item.layer.name, stage: item.layer.stage, roundOrder: item.layer.order, tableNumber: null, status: "pending", playerA: placeholder(`${tournamentId}-match-${item.number}-a`), playerB: placeholder(`${tournamentId}-match-${item.number}-b`), winnerDestination: destination(route.winner), loserDestination: destination(route.loser) };
  });
  const openingLayer = layers[0];
  const opening = matches.filter((match) => match.roundCode === openingLayer.code);
  seedOpeningMatches(matches, opening, entrants, random);
  settleAutomaticMatches(matches, new Set(opening.map((match) => match.id)));
  return { bracketSize, rounds: layers.map(({ code, name, stage, order }) => ({ code, name, stage, order })), matches };
}

export function applyMatchResult(matches: BracketMatch[], matchId: string): BracketMatch[] {
  const updated = matches.map((match) => ({ ...match, playerA: { ...match.playerA }, playerB: { ...match.playerB }, winnerDestination: { ...match.winnerDestination }, loserDestination: { ...match.loserDestination } }));
  const match = updated.find((item) => item.id === matchId);
  if (!match || match.playerA.score === match.playerB.score || !isKnown(match.playerA) || !isKnown(match.playerB)) return matches;
  match.status = "completed";
  const winner = match.playerA.score > match.playerB.score ? match.playerA : match.playerB;
  const loser = match.playerA.score > match.playerB.score ? match.playerB : match.playerA;
  setDestinationPlayer(updated, match.winnerDestination, winner);
  setDestinationPlayer(updated, match.loserDestination, loser);
  settleAutomaticMatches(updated, new Set());
  return updated;
}
