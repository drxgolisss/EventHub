import {
  deleteChallengeCreatedMessage,
  editChallengeCreatedMessage,
  handleTelegramUpdate,
  sendChallengeAccepted,
  sendChallengeCreated,
  sendDirectChallenge,
  sendMatchCall,
  validateTelegramInitData,
  type TelegramIdentity,
} from "./telegram";
import { generateRandomBracket, selectAutomaticPlayoffSize } from "../../shared/domain/bracket";
import { challengeCapacity, challengeEloRange, hasChallengeWindowEnded, isChallengeGameType, isEloMatchedChallenge, isValidChallengeScore, isValidChallengeTimeWindow, requiresHostApproval, type ChallengeGameType } from "../../shared/domain/challenge";
import { calculateEloChange, isPlayerLevel, startingEloForLevel, type PlayerLevel } from "../../shared/domain/elo";
import { canonicalPlayerName, namesMatch } from "../../shared/domain/player";
import {
  calculateTournamentStandings,
  type LiveRankingSnapshot,
  type ScoringMatch,
  type ScoringParticipant,
  type TournamentStanding,
} from "../../shared/domain/scoring";

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  TELEGRAM_WEB_APP_URL: string;
  ORGANIZER_TELEGRAM_USERNAME: string;
  CHALLENGE_COMMUNITY_CHAT_ID: string;
  CHALLENGE_COMMUNITY_TOPIC_ID: string;
  TELEGRAM_BOT_URL: string;
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function clientTournamentStatus(status: string): "upcoming" | "in_progress" | "completed" {
  if (status === "IN_PROGRESS") return "in_progress";
  if (status === "COMPLETED") return "completed";
  return "upcoming";
}

function clientMatchStatus(status: string): "completed" | "playing" | "pending" | "ready" {
  if (status === "COMPLETED" || status === "CANCELLED") return "completed";
  if (status === "PLAYING" || status === "AWAITING_CONFIRMATION") return "playing";
  if (status === "READY") return "ready";
  return "pending";
}

function bearerInitData(request: Request): string | undefined {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("tma ")) return undefined;
  return authorization.slice(4);
}

async function authenticate(request: Request, env: Env): Promise<TelegramIdentity> {
  const initData = bearerInitData(request);
  if (!initData) throw new Error("Telegram authentication is required.");
  return validateTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
}

function isPrimaryOrganizer(identity: TelegramIdentity, env: Env): boolean {
  const actual = identity.username?.replace(/^@/, "").toLowerCase();
  const allowed = env.ORGANIZER_TELEGRAM_USERNAME.replace(/^@/, "").toLowerCase();
  return Boolean(actual && actual === allowed);
}

async function authenticateOrganizer(request: Request, env: Env): Promise<TelegramIdentity> {
  const identity = await authenticate(request, env);
  if (!isPrimaryOrganizer(identity, env)) throw new Error("Organizer access is required.");
  return identity;
}

function normalizedTelegramUsername(username?: string): string | undefined {
  const normalized = username?.trim().replace(/^@/, "").toLowerCase();
  return normalized || undefined;
}

async function canOrganizeTournament(identity: TelegramIdentity, env: Env, tournamentId: string): Promise<boolean> {
  if (isPrimaryOrganizer(identity, env)) return true;
  const username = normalizedTelegramUsername(identity.username);
  if (!username) return false;
  const assignment = await env.DB.prepare(
    `SELECT 1 AS allowed FROM tournament_organizers
      WHERE tournament_id = ? AND telegram_username = ? COLLATE NOCASE`,
  ).bind(tournamentId, username).first<{ allowed: number }>();
  return Boolean(assignment);
}

async function authenticateTournamentOrganizer(request: Request, env: Env, tournamentId: string): Promise<TelegramIdentity> {
  const identity = await authenticate(request, env);
  if (!await canOrganizeTournament(identity, env, tournamentId)) throw new Error("Organizer access is required for this tournament.");
  return identity;
}

interface DatabaseUser {
  id: number;
  display_name: string;
  first_name: string | null;
  last_name: string | null;
  telegram_id: string;
  telegram_username: string | null;
  language: "en" | "uk";
  skill_level: PlayerLevel | null;
  elo: number | null;
  initial_elo: number | null;
}

async function ensureUser(identity: TelegramIdentity, env: Env): Promise<DatabaseUser> {
  const telegramId = String(identity.id);
  const now = new Date().toISOString();
  const displayName = "";
  await env.DB.prepare(
    `INSERT INTO users (telegram_id, display_name, telegram_username, language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(telegram_id) DO UPDATE SET
       telegram_username = excluded.telegram_username,
       language = excluded.language,
       updated_at = excluded.updated_at`,
  ).bind(telegramId, displayName, identity.username ?? null, identity.language_code === "uk" ? "uk" : "en", now, now).run();
  const user = await env.DB.prepare(`SELECT id, display_name, first_name, last_name, telegram_id, telegram_username, language, skill_level, elo, initial_elo FROM users WHERE telegram_id = ?`).bind(telegramId).first<DatabaseUser>();
  if (!user) throw new Error("The Telegram player profile could not be created.");
  return user;
}

async function playersSnapshot(env: Env, currentUserId: number) {
  const players = await env.DB.prepare(
    `SELECT id, display_name, skill_level, elo
       FROM users
      WHERE skill_level IS NOT NULL AND elo IS NOT NULL
      ORDER BY elo DESC, display_name COLLATE NOCASE, id`,
  ).all<{ id: number; display_name: string; skill_level: PlayerLevel; elo: number }>();
  return players.results.map((player, index) => ({
    id: String(player.id),
    rank: index + 1,
    name: player.display_name,
    level: player.skill_level,
    elo: Number(player.elo),
    isCurrentUser: player.id === currentUserId,
  }));
}

async function tournamentRankingPlayers(env: Env, currentUserId: number, season = new Date().getUTCFullYear()) {
  const players = await env.DB.prepare(
    `SELECT re.user_id, re.rank, u.display_name, re.tournaments_played, re.points
       FROM ranking_entries re
       JOIN users u ON u.id = re.user_id
      WHERE re.season = ? AND re.discipline = 'annual'
      ORDER BY re.rank, u.display_name COLLATE NOCASE, re.user_id`,
  ).bind(season).all<{ user_id: number; rank: number; display_name: string; tournaments_played: number; points: number }>();
  return players.results.map((player) => ({
    id: String(player.user_id),
    rank: Number(player.rank),
    name: player.display_name,
    events: Number(player.tournaments_played),
    points: Number(player.points),
    isCurrentUser: player.user_id === currentUserId,
  }));
}

interface ChallengeRow {
  id: string;
  creator_user_id: number;
  creator_name: string;
  creator_elo: number;
  creator_telegram_username: string | null;
  invited_user_id: number | null;
  invited_name: string | null;
  game_type: ChallengeGameType;
  game_date: string;
  starts_at: string;
  ends_at: string;
  notes: string | null;
  min_elo: number | null;
  max_elo: number | null;
  max_players: number;
  share_telegram: number;
  status: "OPEN" | "FULL";
  participant_count: number;
  has_joined: number;
  opponent_name: string | null;
  closed_at: string | null;
  abandoned_at: string | null;
}

interface ChallengeMatchRow {
  id: string;
  challenge_id: string;
  player_a_user_id: number;
  player_a_name: string;
  player_b_user_id: number;
  player_b_name: string;
  score_a: number;
  score_b: number;
  submitted_by_user_id: number;
  played_at: string;
  player_a_elo_before: number | null;
  player_b_elo_before: number | null;
  elo_delta_a: number | null;
  elo_delta_b: number | null;
}

function clientChallenge(row: ChallengeRow, currentUser: DatabaseUser, matches: ChallengeMatchRow[], canManage = false) {
  const hasJoined = Boolean(row.has_joined);
  const isCreator = row.creator_user_id === currentUser.id;
  const eloMatched = isEloMatchedChallenge(row.game_type);
  return {
    id: row.id,
    gameType: row.game_type,
    creatorId: String(row.creator_user_id),
    creatorName: row.creator_name,
    creatorElo: Number(row.creator_elo),
    gameDate: row.game_date,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    notes: row.notes ?? undefined,
    minElo: row.min_elo === null ? undefined : Number(row.min_elo),
    maxElo: row.max_elo === null ? undefined : Number(row.max_elo),
    joinedPlayers: Number(row.participant_count) + 1,
    maxPlayers: Number(row.max_players),
    status: row.abandoned_at ? "abandoned" : row.status === "FULL" ? "full" : "open",
    isCreator,
    hasJoined,
    isEligible: row.invited_user_id !== null
      ? row.invited_user_id === currentUser.id
      : !eloMatched || (currentUser.elo !== null && currentUser.elo >= Number(row.min_elo) && currentUser.elo <= Number(row.max_elo)),
    creatorTelegramUsername: hasJoined && Boolean(row.share_telegram) && row.creator_telegram_username
      ? `@${row.creator_telegram_username.replace(/^@/, "")}`
      : undefined,
    invitedPlayerId: row.invited_user_id === null ? undefined : String(row.invited_user_id),
    invitedPlayerName: row.invited_name ?? undefined,
    opponentName: row.opponent_name ?? undefined,
    closedAt: row.closed_at ?? undefined,
    abandonedAt: row.abandoned_at ?? undefined,
    matches: matches.map((match) => ({
      id: match.id,
      playerAId: String(match.player_a_user_id),
      playerAName: match.player_a_name,
      playerBId: String(match.player_b_user_id),
      playerBName: match.player_b_name,
      scoreA: Number(match.score_a),
      scoreB: Number(match.score_b),
      submittedByCurrentUser: match.submitted_by_user_id === currentUser.id,
      playedAt: match.played_at,
      playerAEloBefore: match.player_a_elo_before === null ? undefined : Number(match.player_a_elo_before),
      playerBEloBefore: match.player_b_elo_before === null ? undefined : Number(match.player_b_elo_before),
      eloDeltaA: match.elo_delta_a === null ? undefined : Number(match.elo_delta_a),
      eloDeltaB: match.elo_delta_b === null ? undefined : Number(match.elo_delta_b),
    })),
    canManage,
  };
}

function warsawLocalDateAndTime(now = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return { date: `${value("year")}-${value("month")}-${value("day")}`, time: `${value("hour")}:${value("minute")}` };
}

async function abandonExpiredChallenges(env: Env): Promise<void> {
  const now = new Date();
  const local = warsawLocalDateAndTime(now);
  await env.DB.prepare(
    `UPDATE challenges
        SET abandoned_at = ?, updated_at = ?
      WHERE status = 'OPEN' AND abandoned_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM challenge_participants participant
           WHERE participant.challenge_id = challenges.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM challenge_contact_requests contact_request
           WHERE contact_request.challenge_id = challenges.id
        )
        AND (game_date < ? OR (game_date = ? AND ends_at <= ?))`,
  ).bind(now.toISOString(), now.toISOString(), local.date, local.date, local.time).run();
}

async function challengeSnapshot(env: Env, currentUser: DatabaseUser, includeAllMatches = false) {
  await abandonExpiredChallenges(env);
  const [rows, matches] = await Promise.all([
    env.DB.prepare(
      `SELECT c.id, c.creator_user_id, creator.display_name AS creator_name, creator.elo AS creator_elo,
            creator.telegram_username AS creator_telegram_username, c.game_type, c.game_date, c.starts_at, c.ends_at, c.notes,
            c.min_elo, c.max_elo, c.max_players, c.share_telegram, c.status, c.closed_at, c.abandoned_at,
            c.invited_user_id, invited.display_name AS invited_name,
            COUNT(cp.user_id) AS participant_count,
            EXISTS(SELECT 1 FROM challenge_participants own WHERE own.challenge_id = c.id AND own.user_id = ?) AS has_joined,
            (SELECT opponent.display_name FROM challenge_participants joined
              JOIN users opponent ON opponent.id = joined.user_id
             WHERE joined.challenge_id = c.id ORDER BY joined.joined_at LIMIT 1) AS opponent_name
       FROM challenges c
       JOIN users creator ON creator.id = c.creator_user_id
       LEFT JOIN users invited ON invited.id = c.invited_user_id
       LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id
      WHERE c.status IN ('OPEN', 'FULL')
        AND (? = 1 OR c.invited_user_id IS NULL OR c.creator_user_id = ? OR c.invited_user_id = ?)
        AND (
          ? = 1
          OR c.game_date >= substr(datetime('now'), 1, 10)
          OR c.creator_user_id = ?
          OR EXISTS(SELECT 1 FROM challenge_participants own_history WHERE own_history.challenge_id = c.id AND own_history.user_id = ?)
        )
      GROUP BY c.id
      ORDER BY c.game_date, c.starts_at, c.created_at`,
    ).bind(currentUser.id, includeAllMatches ? 1 : 0, currentUser.id, currentUser.id, includeAllMatches ? 1 : 0, currentUser.id, currentUser.id).all<ChallengeRow>(),
    env.DB.prepare(
      `SELECT cm.id, cm.challenge_id, cm.player_a_user_id, player_a.display_name AS player_a_name,
              cm.player_b_user_id, player_b.display_name AS player_b_name, cm.score_a, cm.score_b,
              cm.submitted_by_user_id, cm.played_at, elo.player_a_elo_before, elo.player_b_elo_before,
              elo.delta_a AS elo_delta_a, elo.delta_b AS elo_delta_b
         FROM challenge_matches cm
         JOIN challenges c ON c.id = cm.challenge_id
         JOIN users player_a ON player_a.id = cm.player_a_user_id
         JOIN users player_b ON player_b.id = cm.player_b_user_id
         LEFT JOIN challenge_elo_events elo ON elo.match_id = cm.id AND elo.voided_at IS NULL
        WHERE ? = 1
           OR c.creator_user_id = ?
           OR EXISTS(SELECT 1 FROM challenge_participants own WHERE own.challenge_id = c.id AND own.user_id = ?)
        ORDER BY cm.played_at, cm.created_at`,
    ).bind(includeAllMatches ? 1 : 0, currentUser.id, currentUser.id).all<ChallengeMatchRow>(),
  ]);
  return rows.results.map((row) => clientChallenge(row, currentUser, matches.results.filter((match) => match.challenge_id === row.id), includeAllMatches));
}

async function listChallenges(request: Request, env: Env): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  if (!user.skill_level || user.elo === null) return json({ error: "Create your player profile first." }, 409);
  return json({ challenges: await challengeSnapshot(env, user) });
}

async function createChallenge(request: Request, env: Env): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  if (!user.skill_level || user.elo === null) return json({ error: "Create your player profile first." }, 409);
  const body = (await request.json()) as {
    gameType?: unknown;
    gameDate?: string;
    startsAt?: string;
    endsAt?: string;
    notes?: unknown;
    minimumEloOffset?: number;
    maximumEloOffset?: number;
    shareTelegram?: boolean;
    invitedPlayerId?: unknown;
  };
  if (!isChallengeGameType(body.gameType)) return json({ error: "Choose a supported game type." }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.gameDate ?? "") || !isValidChallengeTimeWindow(body.startsAt, body.endsAt)) {
    return json({ error: "Choose a valid date and time window." }, 400);
  }
  if (body.gameDate! < new Date().toISOString().slice(0, 10)) {
    return json({ error: "The challenge must have a future end time after its start time." }, 400);
  }
  if (body.notes !== undefined && typeof body.notes !== "string") {
    return json({ error: "Notes must be text." }, 400);
  }
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (notes.length > 500) return json({ error: "Notes must be 500 characters or fewer." }, 400);
  let minElo: number | null = null;
  let maxElo: number | null = null;
  if (isEloMatchedChallenge(body.gameType)) {
    const minimumOffset = Number(body.minimumEloOffset);
    const maximumOffset = Number(body.maximumEloOffset);
    if (!Number.isInteger(minimumOffset) || !Number.isInteger(maximumOffset) || minimumOffset < -4000 || minimumOffset > 0 || maximumOffset < 0 || maximumOffset > 4000) {
      return json({ error: "1v1 Elo limits must stay between 0 and 4000 Elo." }, 400);
    }
    ({ minElo, maxElo } = challengeEloRange(user.elo, minimumOffset, maximumOffset));
  }
  let invitedPlayer: {
    id: number;
    display_name: string;
    telegram_id: string;
    telegram_username: string | null;
    language: "en" | "uk";
    elo: number;
  } | null = null;
  if (body.invitedPlayerId !== undefined && body.invitedPlayerId !== null && body.invitedPlayerId !== "") {
    if (body.gameType !== "one_v_one") return json({ error: "Direct player invitations are available for 1v1 challenges." }, 400);
    const invitedPlayerId = Number(body.invitedPlayerId);
    if (!Number.isSafeInteger(invitedPlayerId) || invitedPlayerId < 1 || invitedPlayerId === user.id) {
      return json({ error: "Choose another registered player for this invitation." }, 400);
    }
    invitedPlayer = await env.DB.prepare(
      `SELECT id, display_name, telegram_id, telegram_username, language, elo
         FROM users
        WHERE id = ? AND skill_level IS NOT NULL AND elo IS NOT NULL`,
    ).bind(invitedPlayerId).first<{
      id: number; display_name: string; telegram_id: string; telegram_username: string | null; language: "en" | "uk"; elo: number;
    }>();
    if (!invitedPlayer) return json({ error: "The selected player is no longer available." }, 404);
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO challenges (id, creator_user_id, invited_user_id, game_type, game_date, starts_at, ends_at, notes, min_elo, max_elo, max_players, share_telegram, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`,
  ).bind(
    id, user.id, invitedPlayer?.id ?? null, body.gameType, body.gameDate, body.startsAt, body.endsAt, notes || null, minElo, maxElo,
    challengeCapacity(body.gameType), body.shareTelegram === true && Boolean(identity.username) ? 1 : 0, now, now,
  ).run();
  let communityNotificationSent = false;
  let directNotificationSent = false;
  if (invitedPlayer) {
    try {
      await sendDirectChallenge(env.TELEGRAM_BOT_TOKEN, {
        telegramUserId: invitedPlayer.telegram_id,
        creatorName: user.display_name,
        creatorUsername: body.shareTelegram === true ? identity.username : undefined,
        creatorElo: user.elo,
        date: body.gameDate!,
        startsAt: body.startsAt!,
        endsAt: body.endsAt!,
        notes: notes || undefined,
        language: invitedPlayer.language,
        webAppUrl: env.TELEGRAM_WEB_APP_URL,
      });
      directNotificationSent = true;
    } catch (error) {
      console.error("Direct challenge notification failed.", error);
    }
  } else {
    try {
      const messageThreadId = Number(env.CHALLENGE_COMMUNITY_TOPIC_ID);
      if (!env.CHALLENGE_COMMUNITY_CHAT_ID || !Number.isSafeInteger(messageThreadId) || messageThreadId < 1) {
        throw new Error("Challenge community topic is not configured.");
      }
      const communityMessageId = await sendChallengeCreated(env.TELEGRAM_BOT_TOKEN, {
        communityChatId: env.CHALLENGE_COMMUNITY_CHAT_ID,
        messageThreadId,
        creatorName: user.display_name,
        gameType: body.gameType,
        date: body.gameDate!,
        startsAt: body.startsAt!,
        endsAt: body.endsAt!,
        notes: notes || undefined,
        minElo: minElo ?? undefined,
        maxElo: maxElo ?? undefined,
        language: identity.language_code === "uk" ? "uk" : "en",
        botUrl: env.TELEGRAM_BOT_URL,
      });
      await env.DB.prepare(`UPDATE challenges SET community_message_id = ? WHERE id = ?`).bind(communityMessageId, id).run();
      communityNotificationSent = true;
    } catch (error) {
      console.error("Community challenge notification failed.", error);
    }
  }
  const challenges = await challengeSnapshot(env, user);
  return json({ challenge: challenges.find((challenge) => challenge.id === id), challenges, communityNotificationSent, directNotificationSent }, 201);
}

async function acceptChallenge(request: Request, env: Env, challengeId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  if (!user.skill_level || user.elo === null) return json({ error: "Create your player profile first." }, 409);
  await abandonExpiredChallenges(env);
  const body = (await request.json().catch(() => ({}))) as { shareTelegram?: boolean };
  const challenge = await env.DB.prepare(
    `SELECT c.id, c.creator_user_id, c.game_type, c.game_date, c.starts_at, c.ends_at, c.min_elo, c.max_elo,
            c.max_players, c.status, c.share_telegram, creator.telegram_id AS creator_telegram_id,
            creator.telegram_username AS creator_telegram_username, creator.language AS creator_language,
            c.abandoned_at, c.invited_user_id
       FROM challenges c JOIN users creator ON creator.id = c.creator_user_id
      WHERE c.id = ?`,
  ).bind(challengeId).first<{
    id: string; creator_user_id: number; game_type: ChallengeGameType; game_date: string; starts_at: string; ends_at: string;
    min_elo: number | null; max_elo: number | null; max_players: number; status: string; share_telegram: number;
    creator_telegram_id: string; creator_telegram_username: string | null; creator_language: "en" | "uk"; abandoned_at: string | null;
    invited_user_id: number | null;
  }>();
  if (!challenge || challenge.status === "CANCELLED") return json({ error: "Challenge not found." }, 404);
  if (challenge.creator_user_id === user.id) return json({ error: "You cannot join your own challenge." }, 409);
  if (requiresHostApproval(challenge.game_type)) {
    return json({ error: "Open-table games must be arranged with the host or organizer in Telegram." }, 409);
  }
  if (challenge.invited_user_id !== null && challenge.invited_user_id !== user.id) return json({ error: "This challenge is reserved for another player." }, 403);
  if (challenge.abandoned_at) return json({ error: "This challenge was abandoned after its availability window ended without any acceptances." }, 409);
  const local = warsawLocalDateAndTime();
  if (hasChallengeWindowEnded(challenge.game_date, challenge.ends_at, local.date, local.time)) {
    return json({ error: "This challenge's availability window has ended." }, 409);
  }
  if (challenge.status !== "OPEN") return json({ error: "This challenge is already full." }, 409);
  if (challenge.invited_user_id === null && isEloMatchedChallenge(challenge.game_type) && (user.elo < Number(challenge.min_elo) || user.elo > Number(challenge.max_elo))) {
    return json({ error: "Your Elo is outside this 1v1 challenge range." }, 409);
  }
  const existing = await env.DB.prepare(
    `SELECT 1 AS joined FROM challenge_participants WHERE challenge_id = ? AND user_id = ?`,
  ).bind(challengeId, user.id).first<{ joined: number }>();
  if (existing) return json({ error: "You already joined this challenge." }, 409);
  const participantCount = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM challenge_participants WHERE challenge_id = ?`,
  ).bind(challengeId).first<{ count: number }>();
  if (Number(participantCount?.count ?? 0) + 1 >= challenge.max_players) return json({ error: "This challenge is already full." }, 409);

  const joinedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO challenge_participants (challenge_id, user_id, share_telegram, joined_at) VALUES (?, ?, ?, ?)`,
  ).bind(challengeId, user.id, body.shareTelegram === true && Boolean(identity.username) ? 1 : 0, joinedAt).run();
  const joinedPlayers = Number(participantCount?.count ?? 0) + 2;
  const status = joinedPlayers >= challenge.max_players ? "FULL" : "OPEN";
  if (status === "FULL") {
    await env.DB.prepare(`UPDATE challenges SET status = 'FULL', updated_at = ? WHERE id = ?`).bind(joinedAt, challengeId).run();
  }

  let notificationSent = false;
  try {
    await sendChallengeAccepted(env.TELEGRAM_BOT_TOKEN, {
      telegramUserId: challenge.creator_telegram_id,
      accepterName: user.display_name,
      accepterUsername: body.shareTelegram === true ? identity.username : undefined,
      date: challenge.game_date,
      startsAt: challenge.starts_at,
      endsAt: challenge.ends_at,
      language: challenge.creator_language,
    });
    notificationSent = true;
  } catch {
    notificationSent = false;
  }
  return json({
    accepted: true,
    joinedPlayers,
    status: status === "FULL" ? "full" : "open",
    notificationSent,
    creatorTelegramUsername: Boolean(challenge.share_telegram) && challenge.creator_telegram_username
      ? `@${challenge.creator_telegram_username.replace(/^@/, "")}`
      : undefined,
    challenges: await challengeSnapshot(env, user),
  });
}

async function contactOpenTableHost(request: Request, env: Env, challengeId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  if (!user.skill_level || user.elo === null) return json({ error: "Create your player profile first." }, 409);
  await abandonExpiredChallenges(env);
  const challenge = await env.DB.prepare(
    `SELECT c.creator_user_id, c.game_type, c.game_date, c.ends_at, c.status, c.closed_at, c.abandoned_at,
            creator.telegram_username AS creator_telegram_username
       FROM challenges c
       JOIN users creator ON creator.id = c.creator_user_id
      WHERE c.id = ?`,
  ).bind(challengeId).first<{
    creator_user_id: number;
    game_type: ChallengeGameType;
    game_date: string;
    ends_at: string;
    status: string;
    closed_at: string | null;
    abandoned_at: string | null;
    creator_telegram_username: string | null;
  }>();
  if (!challenge || challenge.status === "CANCELLED") return json({ error: "Challenge not found." }, 404);
  if (!requiresHostApproval(challenge.game_type)) return json({ error: "This challenge can be accepted directly." }, 409);
  if (challenge.creator_user_id === user.id) return json({ error: "This is your own open table." }, 409);
  if (challenge.closed_at) return json({ error: "This open table has already been closed." }, 409);
  if (challenge.abandoned_at) return json({ error: "This open table is no longer available." }, 409);
  const local = warsawLocalDateAndTime();
  if (hasChallengeWindowEnded(challenge.game_date, challenge.ends_at, local.date, local.time)) {
    return json({ error: "This open table's availability window has ended." }, 409);
  }

  const contactedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO challenge_contact_requests (challenge_id, user_id, contacted_at)
     VALUES (?, ?, ?)
     ON CONFLICT(challenge_id, user_id) DO UPDATE SET contacted_at = excluded.contacted_at`,
  ).bind(challengeId, user.id, contactedAt).run();

  const telegramUsername = (challenge.creator_telegram_username || env.ORGANIZER_TELEGRAM_USERNAME).replace(/^@/, "");
  return json({ telegramUsername: `@${telegramUsername}` });
}

async function cancelChallenge(request: Request, env: Env, challengeId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  const administrator = isPrimaryOrganizer(identity, env);
  const challenge = await env.DB.prepare(
    `SELECT c.creator_user_id, c.status, c.community_message_id,
            EXISTS(SELECT 1 FROM challenge_matches match WHERE match.challenge_id = c.id) AS has_matches,
            EXISTS(SELECT 1 FROM challenge_matches match JOIN challenge_elo_events event ON event.match_id = match.id
                    WHERE match.challenge_id = c.id AND event.voided_at IS NULL) AS has_rating_events
       FROM challenges c WHERE c.id = ?`,
  ).bind(challengeId).first<{
    creator_user_id: number;
    status: string;
    community_message_id: number | null;
    has_matches: number;
    has_rating_events: number;
  }>();
  if (!challenge || !["OPEN", "FULL"].includes(challenge.status)) return json({ error: "Challenge not found or cannot be cancelled." }, 404);
  if (!administrator && challenge.creator_user_id !== user.id) return json({ error: "Only the challenge creator can cancel it." }, 403);
  if (!administrator && Boolean(challenge.has_matches)) return json({ error: "A challenge with recorded matches cannot be cancelled." }, 409);
  if (challenge.community_message_id !== null) {
    try {
      await deleteChallengeCreatedMessage(env.TELEGRAM_BOT_TOKEN, env.CHALLENGE_COMMUNITY_CHAT_ID, challenge.community_message_id);
    } catch (error) {
      console.error("Community challenge message deletion failed.", error);
      return json({ error: "The community announcement could not be deleted, so the challenge was not cancelled. Please try again." }, 502);
    }
  }
  const now = new Date().toISOString();
  const result = await env.DB.prepare(
    `UPDATE challenges SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND status IN ('OPEN', 'FULL')`,
  ).bind(now, challengeId).run();
  if (!result.meta.changes) return json({ error: "Challenge not found or cannot be cancelled." }, 404);
  if (Boolean(challenge.has_rating_events)) {
    await env.DB.prepare(
      `UPDATE challenge_elo_events SET voided_at = ?
        WHERE match_id IN (SELECT id FROM challenge_matches WHERE challenge_id = ?) AND voided_at IS NULL`,
    ).bind(now, challengeId).run();
    await recalculateAllElo(env);
  }
  return json({ cancelled: true, communityMessageDeleted: true, challenges: await challengeSnapshot(env, user, administrator), ...await challengeRatingPayload(env, user.id) });
}

interface ScoreableChallenge {
  id: string;
  creator_user_id: number;
  game_type: ChallengeGameType;
  status: string;
  closed_at: string | null;
  opponent_user_id: number | null;
  participant_count: number;
}

async function scoreableChallenge(env: Env, challengeId: string): Promise<ScoreableChallenge | null> {
  return env.DB.prepare(
    `SELECT c.id, c.creator_user_id, c.game_type, c.status, c.closed_at,
            MIN(cp.user_id) AS opponent_user_id, COUNT(cp.user_id) AS participant_count
       FROM challenges c
       LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id
      WHERE c.id = ?
      GROUP BY c.id`,
  ).bind(challengeId).first<ScoreableChallenge>();
}

function mayManageChallenge(identity: TelegramIdentity, env: Env, user: DatabaseUser, challenge: ScoreableChallenge): boolean {
  return isPrimaryOrganizer(identity, env)
    || challenge.creator_user_id === user.id
    || challenge.opponent_user_id === user.id;
}

async function organizerChallenges(request: Request, env: Env): Promise<Response> {
  const identity = await authenticateOrganizer(request, env);
  const user = await ensureUser(identity, env);
  return json({ challenges: await challengeSnapshot(env, user, true) });
}

async function updateChallengeTime(request: Request, env: Env, challengeId: string): Promise<Response> {
  const identity = await authenticateOrganizer(request, env);
  const user = await ensureUser(identity, env);
  const body = (await request.json()) as { startsAt?: string; endsAt?: string };
  if (!isValidChallengeTimeWindow(body.startsAt, body.endsAt)) {
    return json({ error: "Choose a valid time window with an end time after the start time." }, 400);
  }
  const challenge = await env.DB.prepare(
    `SELECT c.id, c.game_type, c.game_date, c.notes, c.min_elo, c.max_elo, c.status, c.closed_at,
            c.abandoned_at, c.community_message_id, creator.display_name AS creator_name, creator.language AS creator_language
       FROM challenges c
       JOIN users creator ON creator.id = c.creator_user_id
      WHERE c.id = ?`,
  ).bind(challengeId).first<{
    id: string;
    game_type: ChallengeGameType;
    game_date: string;
    notes: string | null;
    min_elo: number | null;
    max_elo: number | null;
    status: string;
    closed_at: string | null;
    abandoned_at: string | null;
    community_message_id: number | null;
    creator_name: string;
    creator_language: "en" | "uk";
  }>();
  if (!challenge || challenge.status === "CANCELLED") return json({ error: "Challenge not found." }, 404);
  if (challenge.closed_at) return json({ error: "A closed challenge's time cannot be changed." }, 409);

  const local = warsawLocalDateAndTime();
  const remainsAbandoned = challenge.abandoned_at !== null
    && hasChallengeWindowEnded(challenge.game_date, body.endsAt!, local.date, local.time);
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE challenges
        SET starts_at = ?, ends_at = ?, abandoned_at = ?, updated_at = ?
      WHERE id = ?`,
  ).bind(body.startsAt, body.endsAt, remainsAbandoned ? challenge.abandoned_at : null, now, challenge.id).run();

  let communityMessageUpdated: boolean | undefined;
  if (challenge.community_message_id !== null) {
    communityMessageUpdated = false;
    try {
      await editChallengeCreatedMessage(env.TELEGRAM_BOT_TOKEN, {
        communityChatId: env.CHALLENGE_COMMUNITY_CHAT_ID,
        messageId: challenge.community_message_id,
        creatorName: challenge.creator_name,
        gameType: challenge.game_type,
        date: challenge.game_date,
        startsAt: body.startsAt!,
        endsAt: body.endsAt!,
        notes: challenge.notes ?? undefined,
        minElo: challenge.min_elo ?? undefined,
        maxElo: challenge.max_elo ?? undefined,
        language: challenge.creator_language,
        botUrl: env.TELEGRAM_BOT_URL,
      });
      communityMessageUpdated = true;
    } catch (error) {
      console.error("Community challenge time update failed.", error);
    }
  }

  return json({ changed: true, communityMessageUpdated, challenges: await challengeSnapshot(env, user, true) });
}

interface EloReplayMatch {
  source: "challenge" | "tournament";
  match_id: string;
  player_a_user_id: number;
  player_b_user_id: number;
  score_a: number;
  score_b: number;
  created_at: string;
}

async function recalculateAllElo(env: Env): Promise<void> {
  const [players, events] = await Promise.all([
    env.DB.prepare(
      `SELECT id, initial_elo FROM users WHERE initial_elo IS NOT NULL`,
    ).all<{ id: number; initial_elo: number }>(),
    env.DB.prepare(
      `SELECT * FROM (
         SELECT 'challenge' AS source, event.match_id, event.player_a_user_id, event.player_b_user_id,
                match.score_a, match.score_b, event.created_at
           FROM challenge_elo_events event
           JOIN challenge_matches match ON match.id = event.match_id
           JOIN challenges challenge ON challenge.id = match.challenge_id
          WHERE event.voided_at IS NULL AND challenge.status != 'CANCELLED'
         UNION ALL
         SELECT 'tournament' AS source, event.match_id, event.player_a_user_id, event.player_b_user_id,
                match.score_a, match.score_b, event.created_at
           FROM tournament_elo_events event
           JOIN matches match ON match.id = event.match_id
          WHERE event.voided_at IS NULL AND match.status = 'COMPLETED'
       ) ORDER BY created_at, source, match_id`,
    ).all<EloReplayMatch>(),
  ]);
  const ratings = new Map(players.results.map((player) => [player.id, Number(player.initial_elo)]));
  const eventUpdates: D1PreparedStatement[] = [];
  for (const event of events.results) {
    const ratingA = ratings.get(event.player_a_user_id);
    const ratingB = ratings.get(event.player_b_user_id);
    if (ratingA === undefined || ratingB === undefined) continue;
    const change = calculateEloChange(ratingA, ratingB, event.score_a > event.score_b);
    ratings.set(event.player_a_user_id, change.nextA);
    ratings.set(event.player_b_user_id, change.nextB);
    const eventTable = event.source === "challenge" ? "challenge_elo_events" : "tournament_elo_events";
    eventUpdates.push(env.DB.prepare(
      `UPDATE ${eventTable}
          SET player_a_elo_before = ?, player_b_elo_before = ?, delta_a = ?, delta_b = ?
        WHERE match_id = ?`,
    ).bind(ratingA, ratingB, change.deltaA, change.deltaB, event.match_id));
  }
  const statements = [
    ...eventUpdates,
    ...[...ratings.entries()].map(([userId, elo]) => env.DB.prepare(`UPDATE users SET elo = ?, updated_at = ? WHERE id = ?`).bind(elo, new Date().toISOString(), userId)),
  ];
  for (let offset = 0; offset < statements.length; offset += 50) {
    await env.DB.batch(statements.slice(offset, offset + 50));
  }
}

async function challengeRatingPayload(env: Env, currentUserId: number) {
  const profile = await env.DB.prepare(`SELECT elo FROM users WHERE id = ?`).bind(currentUserId).first<{ elo: number | null }>();
  return { profileElo: profile?.elo ?? undefined, players: await playersSnapshot(env, currentUserId) };
}

interface ProfileMatchRow {
  id: string;
  source: "challenge" | "tournament";
  competition_name: string | null;
  discipline: string | null;
  player_a_user_id: number;
  player_a_name: string;
  player_b_user_id: number;
  player_b_name: string;
  score_a: number;
  score_b: number;
  played_at: string;
  delta_a: number | null;
  delta_b: number | null;
  total_count: number;
}

async function profileMatches(request: Request, env: Env, requestedPlayerId?: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  let playerId = user.id;
  if (requestedPlayerId !== undefined) {
    const parsedPlayerId = Number(requestedPlayerId);
    if (!Number.isSafeInteger(parsedPlayerId) || parsedPlayerId <= 0) return json({ error: "Choose a valid player." }, 400);
    const player = await env.DB.prepare(
      `SELECT id FROM users WHERE id = ? AND skill_level IS NOT NULL AND elo IS NOT NULL`,
    ).bind(parsedPlayerId).first<{ id: number }>();
    if (!player) return json({ error: "Player not found." }, 404);
    playerId = player.id;
  }
  const url = new URL(request.url);
  const showAll = url.searchParams.get("all") === "true";
  const requestedLimit = Number(url.searchParams.get("limit") ?? 5);
  const requestedOffset = Number(url.searchParams.get("offset") ?? 0);
  const limit = showAll ? -1 : Number.isInteger(requestedLimit) ? Math.min(20, Math.max(1, requestedLimit)) : 5;
  const offset = Number.isInteger(requestedOffset) ? Math.max(0, requestedOffset) : 0;
  const rows = await env.DB.prepare(
    `WITH personal_matches AS (
       SELECT cm.id, 'challenge' AS source, NULL AS competition_name, NULL AS discipline,
              cm.player_a_user_id, player_a.display_name AS player_a_name,
              cm.player_b_user_id, player_b.display_name AS player_b_name,
              cm.score_a, cm.score_b, cm.played_at, elo.delta_a, elo.delta_b
         FROM challenge_matches cm
         JOIN challenges challenge ON challenge.id = cm.challenge_id
         JOIN users player_a ON player_a.id = cm.player_a_user_id
         JOIN users player_b ON player_b.id = cm.player_b_user_id
         LEFT JOIN challenge_elo_events elo ON elo.match_id = cm.id AND elo.voided_at IS NULL
        WHERE challenge.status != 'CANCELLED' AND (cm.player_a_user_id = ? OR cm.player_b_user_id = ?)
       UNION ALL
       SELECT match.id, 'tournament' AS source, tournament.name AS competition_name, tournament.discipline,
              match.player_a_id, player_a.display_name AS player_a_name,
              match.player_b_id, player_b.display_name AS player_b_name,
              match.score_a, match.score_b,
              COALESCE(match.completed_at, match.started_at, match.scheduled_at, tournament.starts_at) AS played_at,
              elo.delta_a, elo.delta_b
         FROM matches match
         JOIN tournaments tournament ON tournament.id = match.tournament_id
         JOIN users player_a ON player_a.id = match.player_a_id
         JOIN users player_b ON player_b.id = match.player_b_id
         LEFT JOIN tournament_elo_events elo ON elo.match_id = match.id AND elo.voided_at IS NULL
        WHERE match.status = 'COMPLETED' AND (match.player_a_id = ? OR match.player_b_id = ?)
     )
     SELECT personal_matches.*, COUNT(*) OVER() AS total_count
       FROM personal_matches
      ORDER BY played_at DESC, id DESC
      LIMIT ? OFFSET ?`,
  ).bind(playerId, playerId, playerId, playerId, limit, offset).all<ProfileMatchRow>();
  const total = Number(rows.results[0]?.total_count ?? 0);
  return json({
    matches: rows.results.map((match) => {
      const playerIsA = match.player_a_user_id === playerId;
      const playerScore = Number(playerIsA ? match.score_a : match.score_b);
      const opponentScore = Number(playerIsA ? match.score_b : match.score_a);
      const eloDelta = playerIsA ? match.delta_a : match.delta_b;
      return {
        id: match.id,
        source: match.source,
        competitionName: match.competition_name ?? undefined,
        discipline: match.discipline ?? undefined,
        opponentName: playerIsA ? match.player_b_name : match.player_a_name,
        playerScore,
        opponentScore,
        won: playerScore > opponentScore,
        playedAt: match.played_at,
        eloDelta: eloDelta === null ? undefined : Number(eloDelta),
      };
    }),
    total,
    hasMore: !showAll && offset + rows.results.length < total,
  });
}

async function recordChallengeMatch(request: Request, env: Env, challengeId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  const challenge = await scoreableChallenge(env, challengeId);
  if (!challenge) return json({ error: "Challenge not found." }, 404);
  if (!mayManageChallenge(identity, env, user, challenge)) return json({ error: "Only the two challenge players can add a match." }, 403);
  if (challenge.game_type !== "one_v_one" || challenge.participant_count !== 1 || challenge.status !== "FULL") {
    return json({ error: "Scores can only be added to a complete 1v1 challenge." }, 409);
  }
  if (challenge.closed_at) return json({ error: "This challenge is closed." }, 409);
  const body = (await request.json().catch(() => ({}))) as { scoreA?: unknown; scoreB?: unknown };
  const scoreA = Number(body.scoreA);
  const scoreB = Number(body.scoreB);
  if (!isValidChallengeScore(scoreA, scoreB)) return json({ error: "Enter two different whole-number scores from 0 to 999." }, 400);
  const ratings = await env.DB.prepare(
    `SELECT id, elo FROM users WHERE id IN (?, ?)`,
  ).bind(challenge.creator_user_id, challenge.opponent_user_id).all<{ id: number; elo: number | null }>();
  const ratingA = ratings.results.find((player) => player.id === challenge.creator_user_id)?.elo;
  const ratingB = ratings.results.find((player) => player.id === challenge.opponent_user_id)?.elo;
  if (ratingA === null || ratingA === undefined || ratingB === null || ratingB === undefined) {
    return json({ error: "Both players need an Elo profile before recording a rated match." }, 409);
  }
  const change = calculateEloChange(Number(ratingA), Number(ratingB), scoreA > scoreB);
  const now = new Date().toISOString();
  const matchId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO challenge_matches
        (id, challenge_id, player_a_user_id, player_b_user_id, score_a, score_b, submitted_by_user_id, played_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(matchId, challenge.id, challenge.creator_user_id, challenge.opponent_user_id, scoreA, scoreB, user.id, now, now),
    env.DB.prepare(
      `INSERT INTO challenge_elo_events
        (match_id, player_a_user_id, player_b_user_id, player_a_elo_before, player_b_elo_before, delta_a, delta_b, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(matchId, challenge.creator_user_id, challenge.opponent_user_id, ratingA, ratingB, change.deltaA, change.deltaB, now),
    env.DB.prepare(`UPDATE users SET elo = ?, updated_at = ? WHERE id = ?`).bind(change.nextA, now, challenge.creator_user_id),
    env.DB.prepare(`UPDATE users SET elo = ?, updated_at = ? WHERE id = ?`).bind(change.nextB, now, challenge.opponent_user_id),
  ]);
  const administrator = isPrimaryOrganizer(identity, env);
  return json({ recorded: true, challenges: await challengeSnapshot(env, user, administrator), ...await challengeRatingPayload(env, user.id) }, 201);
}

async function closeChallenge(request: Request, env: Env, challengeId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  const challenge = await scoreableChallenge(env, challengeId);
  if (!challenge) return json({ error: "Challenge not found." }, 404);
  if (!mayManageChallenge(identity, env, user, challenge)) return json({ error: "Only the two challenge players can close it." }, 403);
  if (challenge.game_type !== "one_v_one" || challenge.participant_count !== 1 || challenge.status !== "FULL") {
    return json({ error: "Only a complete 1v1 challenge can be closed." }, 409);
  }
  const matchCount = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM challenge_matches WHERE challenge_id = ?`,
  ).bind(challenge.id).first<{ count: number }>();
  if (Number(matchCount?.count ?? 0) < 1) return json({ error: "Record at least one match before closing the challenge." }, 409);
  const now = new Date().toISOString();
  await env.DB.prepare(`UPDATE challenges SET closed_at = ?, updated_at = ? WHERE id = ?`).bind(now, now, challenge.id).run();
  const administrator = isPrimaryOrganizer(identity, env);
  return json({ closed: true, challenges: await challengeSnapshot(env, user, administrator) });
}

async function updateChallengeMatch(request: Request, env: Env, matchId: string): Promise<Response> {
  const identity = await authenticateOrganizer(request, env);
  const user = await ensureUser(identity, env);
  const body = (await request.json().catch(() => ({}))) as { scoreA?: unknown; scoreB?: unknown };
  const scoreA = Number(body.scoreA);
  const scoreB = Number(body.scoreB);
  if (!isValidChallengeScore(scoreA, scoreB)) return json({ error: "Enter two different whole-number scores from 0 to 999." }, 400);
  const existing = await env.DB.prepare(
    `SELECT score_a, score_b FROM challenge_matches WHERE id = ?`,
  ).bind(matchId).first<{ score_a: number; score_b: number }>();
  if (!existing) return json({ error: "Recorded match not found." }, 404);
  const result = await env.DB.prepare(`UPDATE challenge_matches SET score_a = ?, score_b = ? WHERE id = ?`).bind(scoreA, scoreB, matchId).run();
  if (!result.meta.changes) return json({ error: "Recorded match not found." }, 404);
  if ((existing.score_a > existing.score_b) !== (scoreA > scoreB)) await recalculateAllElo(env);
  return json({ updated: true, challenges: await challengeSnapshot(env, user, true), ...await challengeRatingPayload(env, user.id) });
}

async function rankingSnapshot(env: Env, season: number): Promise<LiveRankingSnapshot> {
  const [entries, tournamentCounts] = await Promise.all([
    env.DB.prepare(
      `SELECT re.user_id, u.display_name, re.discipline, re.points, re.tournaments_played
         FROM ranking_entries re JOIN users u ON u.id = re.user_id
        WHERE re.season = ?
        ORDER BY re.discipline, re.rank, u.display_name`,
    ).bind(season).all<{
      user_id: number;
      display_name: string;
      discipline: string;
      points: number;
      tournaments_played: number;
    }>(),
    env.DB.prepare(
      `SELECT t.discipline, COUNT(DISTINCT tr.tournament_id) AS tournament_count
         FROM tournament_results tr JOIN tournaments t ON t.id = tr.tournament_id
        WHERE CAST(substr(t.starts_at, 1, 4) AS INTEGER) = ?
          AND t.is_rated = 1
        GROUP BY t.discipline`,
    ).bind(season).all<{ discipline: string; tournament_count: number }>(),
  ]);
  return {
    entries: entries.results.map((entry) => ({
      userId: String(entry.user_id),
      name: entry.display_name,
      country: "",
      discipline: entry.discipline,
      points: Number(entry.points),
      tournamentsPlayed: Number(entry.tournaments_played),
    })),
    tournamentCounts: Object.fromEntries(tournamentCounts.results.map((entry) => [entry.discipline, Number(entry.tournament_count)])),
  };
}

async function playerNextMatch(env: Env, userId: number) {
  const match = await env.DB.prepare(
    `SELECT m.id, m.match_number, m.status, m.table_number, t.id AS tournament_id, t.name AS tournament_name,
            opponent.display_name AS opponent_name
       FROM matches m
       JOIN tournaments t ON t.id = m.tournament_id
       LEFT JOIN users opponent ON opponent.id = CASE WHEN m.player_a_id = ? THEN m.player_b_id ELSE m.player_a_id END
      WHERE t.status = 'IN_PROGRESS'
        AND (m.player_a_id = ? OR m.player_b_id = ?)
        AND m.status IN ('PENDING', 'READY', 'PLAYING', 'AWAITING_CONFIRMATION')
      ORDER BY CASE m.status WHEN 'PLAYING' THEN 0 WHEN 'AWAITING_CONFIRMATION' THEN 1 WHEN 'READY' THEN 2 ELSE 3 END,
               m.round_number, m.match_number
      LIMIT 1`,
  ).bind(userId, userId, userId).first<{
    id: string;
    match_number: number;
    status: string;
    table_number: string | null;
    tournament_id: string;
    tournament_name: string;
    opponent_name: string | null;
  }>();
  if (match) return {
    id: match.id,
    tournamentId: match.tournament_id,
    tournamentName: match.tournament_name,
    number: match.match_number,
    opponentName: match.opponent_name ?? undefined,
    tableNumber: match.table_number ?? undefined,
    status: clientMatchStatus(match.status),
  };
  const registration = await env.DB.prepare(
    `SELECT t.id, t.name
       FROM tournament_registrations tr JOIN tournaments t ON t.id = tr.tournament_id
      WHERE tr.user_id = ? AND tr.status = 'REGISTERED' AND t.status = 'IN_PROGRESS'
      ORDER BY t.starts_at DESC LIMIT 1`,
  ).bind(userId).first<{ id: string; name: string }>();
  return registration ? { tournamentId: registration.id, tournamentName: registration.name } : undefined;
}

async function headToHead(request: Request, env: Env): Promise<Response> {
  const identity = await authenticate(request, env);
  await ensureUser(identity, env);
  const url = new URL(request.url);
  const playerAId = Number(url.searchParams.get("playerA"));
  const playerBId = Number(url.searchParams.get("playerB"));
  if (!Number.isInteger(playerAId) || playerAId <= 0 || !Number.isInteger(playerBId) || playerBId <= 0) {
    return json({ error: "Choose two players." }, 400);
  }
  if (playerAId === playerBId) {
    return json({ matches: [] });
  }
  const selectedPlayers = await env.DB.prepare(
    `SELECT id FROM users WHERE id IN (?, ?) AND skill_level IS NOT NULL AND elo IS NOT NULL`,
  ).bind(playerAId, playerBId).all<{ id: number }>();
  if (selectedPlayers.results.length !== 2) return json({ error: "Player not found." }, 404);
  const matches = await env.DB.prepare(
    `WITH meetings AS (
       SELECT cm.id, 'challenge' AS source, cm.challenge_id AS competition_id,
              NULL AS competition_name, 'personal' AS discipline,
              cm.player_a_user_id, player_a.display_name AS player_a_name,
              cm.player_b_user_id, player_b.display_name AS player_b_name,
              cm.score_a, cm.score_b, cm.played_at, elo.delta_a, elo.delta_b
         FROM challenge_matches cm
         JOIN challenges challenge ON challenge.id = cm.challenge_id
         JOIN users player_a ON player_a.id = cm.player_a_user_id
         JOIN users player_b ON player_b.id = cm.player_b_user_id
         LEFT JOIN challenge_elo_events elo ON elo.match_id = cm.id AND elo.voided_at IS NULL
        WHERE challenge.status != 'CANCELLED'
          AND ((cm.player_a_user_id = ? AND cm.player_b_user_id = ?)
            OR (cm.player_a_user_id = ? AND cm.player_b_user_id = ?))
       UNION ALL
       SELECT match.id, 'tournament' AS source, match.tournament_id AS competition_id,
              tournament.name AS competition_name, tournament.discipline,
              match.player_a_id, player_a.display_name AS player_a_name,
              match.player_b_id, player_b.display_name AS player_b_name,
              match.score_a, match.score_b,
              COALESCE(match.completed_at, match.started_at, match.scheduled_at, tournament.starts_at) AS played_at,
              elo.delta_a, elo.delta_b
         FROM matches match
         JOIN tournaments tournament ON tournament.id = match.tournament_id
         JOIN users player_a ON player_a.id = match.player_a_id
         JOIN users player_b ON player_b.id = match.player_b_id
         JOIN tournament_elo_events elo ON elo.match_id = match.id AND elo.voided_at IS NULL
        WHERE match.status = 'COMPLETED'
          AND ((match.player_a_id = ? AND match.player_b_id = ?)
            OR (match.player_a_id = ? AND match.player_b_id = ?))
     )
     SELECT * FROM meetings ORDER BY played_at DESC, id DESC`,
  ).bind(
    playerAId, playerBId, playerBId, playerAId,
    playerAId, playerBId, playerBId, playerAId,
  ).all<{
    id: string; source: "challenge" | "tournament"; competition_id: string; competition_name: string | null;
    discipline: string; player_a_name: string; player_b_name: string; score_a: number; score_b: number;
    played_at: string; delta_a: number | null; delta_b: number | null;
  }>();
  return json({
    matches: matches.results.map((match) => ({
      id: `${match.source}-${match.id}`,
      source: match.source,
      tournamentId: match.competition_id,
      tournamentName: match.competition_name ?? undefined,
      date: match.played_at,
      discipline: match.discipline,
      playerAName: canonicalPlayerName(match.player_a_name),
      playerBName: canonicalPlayerName(match.player_b_name),
      scoreA: Number(match.score_a),
      scoreB: Number(match.score_b),
      winnerName: canonicalPlayerName(Number(match.score_a) > Number(match.score_b) ? match.player_a_name : match.player_b_name),
      eloDeltaA: match.delta_a === null ? undefined : Number(match.delta_a),
      eloDeltaB: match.delta_b === null ? undefined : Number(match.delta_b),
    })),
  });
}

function normalizedPersonName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().replace(/\s+/g, " ");
  return normalized.length >= 1 && normalized.length <= 40 && !/[\u0000-\u001f\u007f]/.test(normalized) ? normalized : undefined;
}

async function updateProfile(request: Request, env: Env): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  const body = (await request.json()) as { displayName?: string; firstName?: unknown; lastName?: unknown; level?: unknown };
  const needsOnboarding = !user.skill_level || user.elo === null;
  const firstName = needsOnboarding ? normalizedPersonName(body.firstName) : undefined;
  const lastName = needsOnboarding ? normalizedPersonName(body.lastName) : undefined;
  if (needsOnboarding && (!firstName || !lastName)) {
    return json({ error: "First name and surname are required." }, 400);
  }
  const displayName = needsOnboarding
    ? `${firstName} ${lastName}`
    : body.displayName?.trim().replace(/\s+/g, " ");
  if (!displayName || displayName.length < 2 || displayName.length > 80 || /[\u0000-\u001f\u007f]/.test(displayName)) {
    return json({ error: "Player name must contain 2 to 80 visible characters." }, 400);
  }
  if (needsOnboarding && !isPlayerLevel(body.level)) {
    return json({ error: "Choose beginner, amateur, or pro." }, 400);
  }
  const level = needsOnboarding ? body.level as PlayerLevel : user.skill_level!;
  const elo = needsOnboarding ? startingEloForLevel(level) : user.elo!;
  const displayParts = displayName.split(" ");
  const storedFirstName = needsOnboarding ? firstName! : displayParts[0];
  const storedLastName = needsOnboarding ? lastName! : displayParts.slice(1).join(" ");
  await env.DB.prepare(`UPDATE users SET first_name = ?, last_name = ?, display_name = ?, skill_level = ?, elo = ?, initial_elo = COALESCE(initial_elo, ?), updated_at = ? WHERE id = ?`)
    .bind(storedFirstName, storedLastName, displayName, level, elo, elo, new Date().toISOString(), user.id).run();
  return json({ id: String(user.id), displayName, level, elo, onboarded: true });
}

async function updateOrganizerPlayer(request: Request, env: Env, requestedPlayerId: string): Promise<Response> {
  const identity = await authenticateOrganizer(request, env);
  const organizer = await ensureUser(identity, env);
  const playerId = Number(requestedPlayerId);
  if (!Number.isSafeInteger(playerId) || playerId <= 0) return json({ error: "Choose a valid player." }, 400);
  const player = await env.DB.prepare(
    `SELECT id, elo, initial_elo FROM users WHERE id = ? AND skill_level IS NOT NULL AND elo IS NOT NULL`,
  ).bind(playerId).first<{ id: number; elo: number; initial_elo: number | null }>();
  if (!player) return json({ error: "Player not found." }, 404);

  const body = (await request.json()) as { firstName?: unknown; lastName?: unknown; level?: unknown; elo?: unknown };
  const firstName = normalizedPersonName(body.firstName);
  const lastName = normalizedPersonName(body.lastName);
  const elo = Number(body.elo);
  if (!firstName || !lastName) return json({ error: "First name and surname are required." }, 400);
  if (!isPlayerLevel(body.level)) return json({ error: "Choose beginner, amateur, or pro." }, 400);
  if (!Number.isInteger(elo) || elo < 0 || elo > 4000) return json({ error: "Elo must be a whole number between 0 and 4000." }, 400);

  const currentElo = Number(player.elo);
  const previousInitialElo = Number(player.initial_elo ?? currentElo);
  const adjustedInitialElo = Math.max(0, Math.min(4000, previousInitialElo + elo - currentElo));
  const displayName = `${firstName} ${lastName}`;
  await env.DB.prepare(
    `UPDATE users
        SET first_name = ?, last_name = ?, display_name = ?, skill_level = ?, elo = ?, initial_elo = ?, updated_at = ?
      WHERE id = ?`,
  ).bind(firstName, lastName, displayName, body.level, elo, adjustedInitialElo, new Date().toISOString(), player.id).run();
  const players = await playersSnapshot(env, organizer.id);
  return json({ player: players.find((item) => item.id === String(player.id)), players });
}

async function bootstrap(request: Request, env: Env): Promise<Response> {
  const identity = await authenticate(request, env);
  const telegramId = String(identity.id);
  const currentUser = await ensureUser(identity, env);
  const primaryOrganizer = isPrimaryOrganizer(identity, env);
  const username = normalizedTelegramUsername(identity.username) ?? "";

  const profile = await env.DB.prepare(
    `SELECT id, display_name, telegram_username, language, skill_level, elo
       FROM users WHERE telegram_id = ?`,
  )
    .bind(telegramId)
    .first();

  const tournaments = await env.DB.prepare(
    `SELECT t.id, t.name, t.description, t.starts_at, t.registration_closes_at, t.status, t.playoff_size, t.bracket_size, t.discipline,
            c.name AS club_name, c.city,
            (SELECT COUNT(*) FROM tournament_registrations tr WHERE tr.tournament_id = t.id AND tr.status = 'REGISTERED') AS entrant_count,
            EXISTS(SELECT 1 FROM tournament_registrations own WHERE own.tournament_id = t.id AND own.user_id = ? AND own.status = 'REGISTERED') AS is_registered,
            EXISTS(SELECT 1 FROM tournament_organizers tor WHERE tor.tournament_id = t.id AND tor.telegram_username = ? COLLATE NOCASE) AS is_tournament_organizer,
            (SELECT COUNT(*) FROM matches m WHERE m.tournament_id = t.id) AS match_count
       FROM tournaments t JOIN clubs c ON c.id = t.club_id
      WHERE t.status NOT IN ('DRAFT', 'CANCELLED')
      ORDER BY t.starts_at DESC LIMIT 50`,
  ).bind(currentUser.id, username).all<{
    id: string; name: string; description: string; starts_at: string; registration_closes_at: string | null; status: string; playoff_size: 8 | 16;
    bracket_size: 16 | 24 | 32 | 48 | 64 | null; discipline: string; club_name: string; city: string;
    entrant_count: number; match_count: number;
    is_registered: number; is_tournament_organizer: number;
  }>();

  const hasTournamentRole = tournaments.results.some((item) => Boolean(item.is_tournament_organizer));
  return json({
    profile,
    organizerAccess: { isOrganizer: primaryOrganizer || hasTournamentRole, canCreateTournaments: primaryOrganizer },
    players: await playersSnapshot(env, currentUser.id),
    tournamentRanking: await tournamentRankingPlayers(env, currentUser.id),
    nextMatch: await playerNextMatch(env, currentUser.id),
    tournaments: tournaments.results.map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      date: item.starts_at.slice(0, 10),
      startsAt: item.starts_at,
      registrationClosesAt: item.registration_closes_at ?? item.starts_at,
      venue: `${item.club_name} · ${item.city}`,
      entrants: Number(item.entrant_count),
      playoffSize: item.playoff_size,
      bracketSize: item.bracket_size ?? undefined,
      matchCount: Number(item.match_count),
      isRegistered: Boolean(item.is_registered),
      canOrganize: primaryOrganizer || Boolean(item.is_tournament_organizer),
      status: clientTournamentStatus(item.status),
      discipline: item.discipline,
    })),
  });
}

async function tournamentDetail(request: Request, env: Env, tournamentId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const currentUser = await ensureUser(identity, env);
  const tournament = await env.DB.prepare(
    `SELECT t.id, t.name, t.description, t.starts_at, t.registration_closes_at, t.status, t.playoff_size, t.bracket_size, t.discipline,
            c.name AS club_name, c.city
       FROM tournaments t JOIN clubs c ON c.id = t.club_id
      WHERE t.id = ? AND t.status NOT IN ('DRAFT', 'CANCELLED')`,
  ).bind(tournamentId).first<{
    id: string; name: string; description: string; starts_at: string; registration_closes_at: string | null; status: string; playoff_size: 8 | 16;
    bracket_size: 16 | 24 | 32 | 48 | 64 | null; discipline: string; club_name: string; city: string;
  }>();
  if (!tournament) return json({ error: "Tournament not found." }, 404);
  const canManage = await canOrganizeTournament(identity, env, tournamentId);
  const assignedOrganizers = canManage
    ? await env.DB.prepare(
      `SELECT telegram_username FROM tournament_organizers WHERE tournament_id = ? ORDER BY telegram_username COLLATE NOCASE`,
    ).bind(tournamentId).all<{ telegram_username: string }>()
    : { results: [] as Array<{ telegram_username: string }> };

  const entrants = await env.DB.prepare(
    `SELECT u.id, u.display_name, u.city, tr.registered_at
       FROM tournament_registrations tr JOIN users u ON u.id = tr.user_id
      WHERE tr.tournament_id = ? AND tr.status = 'REGISTERED'
      ORDER BY tr.registered_at`,
  ).bind(tournamentId).all<{ id: number; display_name: string; city: string | null; registered_at: string }>();

  const matchRows = await env.DB.prepare(
    `SELECT m.id, m.stage, m.round_number, m.round_code, m.round_name, m.match_number, m.table_number, m.status,
            m.player_a_id, a.display_name AS player_a_name, m.score_a,
            m.player_b_id, b.display_name AS player_b_name, m.score_b,
            m.winner_next_match_id, m.winner_next_slot, wn.match_number AS winner_next_number,
            m.loser_next_match_id, m.loser_next_slot, ln.match_number AS loser_next_number
       FROM matches m
       LEFT JOIN users a ON a.id = m.player_a_id
       LEFT JOIN users b ON b.id = m.player_b_id
       LEFT JOIN matches wn ON wn.id = m.winner_next_match_id
       LEFT JOIN matches ln ON ln.id = m.loser_next_match_id
      WHERE m.tournament_id = ? ORDER BY m.match_number`,
  ).bind(tournamentId).all<{
    id: string; stage: string; round_number: number; round_code: string; round_name: string; match_number: number;
    table_number: string | null; status: string; player_a_id: number | null; player_a_name: string | null; score_a: number | null;
    player_b_id: number | null; player_b_name: string | null; score_b: number | null; winner_next_match_id: string | null;
    winner_next_slot: "A" | "B" | null; winner_next_number: number | null; loser_next_match_id: string | null;
    loser_next_slot: "A" | "B" | null; loser_next_number: number | null;
  }>();

  const matches = matchRows.results.map((match) => ({
    id: match.id,
    number: match.match_number,
    roundCode: match.round_code,
    roundName: match.round_name,
    stage: match.stage === "WINNERS" ? "winners" : match.stage === "LOSERS" ? "losers" : "playoff",
    roundOrder: match.round_number,
    tableNumber: match.table_number,
    status: clientMatchStatus(match.status),
    synthetic: match.status === "CANCELLED" || ((match.status === "COMPLETED") && (!match.player_a_id || !match.player_b_id)),
    playerA: { id: match.player_a_id ? String(match.player_a_id) : `${match.id}-a`, name: match.player_a_name ?? (match.status === "COMPLETED" ? "Walk Over" : "TBD"), score: Number(match.score_a ?? 0) },
    playerB: { id: match.player_b_id ? String(match.player_b_id) : `${match.id}-b`, name: match.player_b_name ?? (match.status === "COMPLETED" ? "Walk Over" : "TBD"), score: Number(match.score_b ?? 0) },
    winnerDestination: match.winner_next_match_id
      ? { type: "match", matchId: match.winner_next_match_id, matchNumber: match.winner_next_number, slot: match.winner_next_slot }
      : { type: "placement", place: match.stage === "FINAL" ? "1" : null },
    loserDestination: match.loser_next_match_id
      ? { type: "match", matchId: match.loser_next_match_id, matchNumber: match.loser_next_number, slot: match.loser_next_slot }
      : { type: "placement", place: match.stage === "FINAL" ? "2" : null },
  }));
  const rounds = [...new Map(matches.map((match) => [match.roundCode, { code: match.roundCode, name: match.roundName, stage: match.stage, order: match.roundOrder }])).values()];
  const resultRows = await env.DB.prepare(
    `SELECT tr.user_id, u.display_name, u.city, tr.place, tr.points
       FROM tournament_results tr JOIN users u ON u.id = tr.user_id
      WHERE tr.tournament_id = ?
      ORDER BY CAST(tr.place AS INTEGER), u.display_name`,
  ).bind(tournamentId).all<{ user_id: number; display_name: string; city: string | null; place: string; points: number }>();

  return json({
    id: tournament.id,
    name: tournament.name,
    description: tournament.description,
    date: tournament.starts_at.slice(0, 10),
    startsAt: tournament.starts_at,
    registrationClosesAt: tournament.registration_closes_at ?? tournament.starts_at,
    venue: `${tournament.club_name} · ${tournament.city}`,
    discipline: tournament.discipline,
    entrantCount: entrants.results.length,
    playoffSize: tournament.playoff_size,
    bracketSize: tournament.bracket_size ?? undefined,
    format: "Double elimination → single-elimination playoff",
    status: clientTournamentStatus(tournament.status),
    canOrganize: canManage,
    organizers: canManage
      ? [`@${env.ORGANIZER_TELEGRAM_USERNAME.replace(/^@/, "")}`, ...assignedOrganizers.results.map((row) => `@${row.telegram_username}`)]
      : undefined,
    rounds,
    matches,
    standings: resultRows.results.map((row) => ({
      playerId: String(row.user_id), name: row.display_name, country: "", city: row.city ?? "", place: row.place, points: Number(row.points),
    })),
    entrants: entrants.results.map((entrant) => ({ playerId: String(entrant.id), name: entrant.display_name, city: entrant.city ?? undefined, registeredAt: entrant.registered_at, isCurrentUser: entrant.id === currentUser.id })),
  });
}

async function callPlayers(request: Request, env: Env, matchId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const match = await env.DB.prepare(
    `SELECT m.id, m.tournament_id, m.status, m.table_number, m.player_a_id, m.player_b_id,
            a.telegram_id AS player_a_telegram_id, a.display_name AS player_a_name, a.language AS player_a_language,
            b.telegram_id AS player_b_telegram_id, b.display_name AS player_b_name, b.language AS player_b_language
       FROM matches m
       JOIN users a ON a.id = m.player_a_id
       JOIN users b ON b.id = m.player_b_id
      WHERE m.id = ?`,
  )
    .bind(matchId)
    .first<{
      id: string;
      tournament_id: string;
      status: string;
      table_number: string | null;
      player_a_id: number;
      player_b_id: number;
      player_a_telegram_id: string;
      player_a_name: string;
      player_a_language: "en" | "uk";
      player_b_telegram_id: string;
      player_b_name: string;
      player_b_language: "en" | "uk";
  }>();
  if (!match) return json({ error: "A paired match was not found." }, 404);
  if (!await canOrganizeTournament(identity, env, match.tournament_id)) return json({ error: "Organizer access is required for this tournament." }, 403);
  if (match.status === "COMPLETED" || match.status === "CANCELLED") return json({ error: "A completed match cannot be called." }, 409);
  if (!match.table_number) return json({ error: "Assign a table before calling the players." }, 409);

  const players = [
    { userId: match.player_a_id, telegramUserId: match.player_a_telegram_id, name: match.player_a_name, language: match.player_a_language, opponentName: match.player_b_name },
    { userId: match.player_b_id, telegramUserId: match.player_b_telegram_id, name: match.player_b_name, language: match.player_b_language, opponentName: match.player_a_name },
  ];
  const attempts = await Promise.allSettled(players.map((player) => sendMatchCall(env.TELEGRAM_BOT_TOKEN, {
    telegramUserId: player.telegramUserId,
    opponentName: player.opponentName,
    language: player.language,
    tableNumber: match.table_number!,
  })));
  const successfulPlayers = players.filter((_, index) => attempts[index].status === "fulfilled");
  if (successfulPlayers.length) {
    const now = new Date().toISOString();
    await env.DB.batch(successfulPlayers.map((player) => env.DB.prepare(
      `INSERT INTO notification_events (user_id, match_id, kind, sent_at) VALUES (?, ?, 'MATCH_CALL', ?)`,
    ).bind(player.userId, matchId, now)));
  }
  return json({
    sentCount: successfulPlayers.length,
    failedPlayers: players.filter((_, index) => attempts[index].status === "rejected").map((player) => player.name),
  });
}

async function startMatch(request: Request, env: Env, matchId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const body = (await request.json()) as { tableNumber?: string };
  const tableNumber = body.tableNumber?.trim().replace(/\s+/g, " ");
  if (!tableNumber || tableNumber.length > 20 || /[\u0000-\u001f\u007f]/.test(tableNumber)) {
    return json({ error: "A table number of 1 to 20 visible characters is required." }, 400);
  }
  const match = await env.DB.prepare(
    `SELECT tournament_id, status, player_a_id, player_b_id FROM matches WHERE id = ?`,
  ).bind(matchId).first<{ tournament_id: string; status: string; player_a_id: number | null; player_b_id: number | null }>();
  if (!match) return json({ error: "Match not found." }, 404);
  if (!await canOrganizeTournament(identity, env, match.tournament_id)) return json({ error: "Organizer access is required for this tournament." }, 403);
  if (!match.player_a_id || !match.player_b_id) return json({ error: "Both players must be known before starting the match." }, 409);
  if (match.status !== "READY" && match.status !== "PENDING") return json({ error: "Only a ready match can be started." }, 409);
  const startedAt = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE matches SET status = 'PLAYING', table_number = ?, started_at = ? WHERE id = ?`,
  ).bind(tableNumber, startedAt, matchId).run();
  return json({ started: true, matchId, tableNumber, startedAt });
}

async function settleDatabaseBracket(env: Env, tournamentId: string): Promise<void> {
  for (let pass = 0; pass < 64; pass += 1) {
    const candidates = await env.DB.prepare(
      `SELECT m.id, m.player_a_id, m.player_b_id, m.winner_next_match_id, m.winner_next_slot
         FROM matches m
        WHERE m.tournament_id = ? AND m.status = 'PENDING'
          AND EXISTS (
            SELECT 1 FROM matches source
             WHERE source.winner_next_match_id = m.id OR source.loser_next_match_id = m.id
          )
          AND NOT EXISTS (
            SELECT 1 FROM matches source
             WHERE (source.winner_next_match_id = m.id OR source.loser_next_match_id = m.id)
               AND source.status NOT IN ('COMPLETED', 'CANCELLED')
          )`,
    ).bind(tournamentId).all<{
      id: string;
      player_a_id: number | null;
      player_b_id: number | null;
      winner_next_match_id: string | null;
      winner_next_slot: "A" | "B" | null;
    }>();
    if (!candidates.results.length) return;
    const statements: D1PreparedStatement[] = [];
    for (const match of candidates.results) {
      if (match.player_a_id && match.player_b_id) {
        statements.push(env.DB.prepare(`UPDATE matches SET status = 'READY' WHERE id = ?`).bind(match.id));
        continue;
      }
      const winnerId = match.player_a_id ?? match.player_b_id;
      if (!winnerId) {
        statements.push(env.DB.prepare(`UPDATE matches SET status = 'CANCELLED' WHERE id = ?`).bind(match.id));
        continue;
      }
      statements.push(env.DB.prepare(
        `UPDATE matches SET status = 'COMPLETED', score_a = ?, score_b = ?, winner_id = ?, completed_at = ? WHERE id = ?`,
      ).bind(match.player_a_id ? 1 : 0, match.player_b_id ? 1 : 0, winnerId, new Date().toISOString(), match.id));
      if (match.winner_next_match_id && match.winner_next_slot) {
        const column = match.winner_next_slot === "A" ? "player_a_id" : "player_b_id";
        statements.push(env.DB.prepare(`UPDATE matches SET ${column} = ? WHERE id = ?`).bind(winnerId, match.winner_next_match_id));
      }
    }
    await env.DB.batch(statements);
  }
}

async function finalizeTournament(env: Env, tournamentId: string, awardedAt: string): Promise<{
  standings: TournamentStanding[];
  rankings: LiveRankingSnapshot;
}> {
  const tournament = await env.DB.prepare(
    `SELECT starts_at, playoff_size, discipline, is_rated FROM tournaments WHERE id = ?`,
  ).bind(tournamentId).first<{ starts_at: string; playoff_size: 8 | 16; discipline: string; is_rated: number }>();
  if (!tournament) throw new Error("Tournament not found while assigning rating points.");

  const [entrantRows, matchRows, existingRows] = await Promise.all([
    env.DB.prepare(
      `SELECT u.id, u.display_name, u.city
         FROM tournament_registrations tr JOIN users u ON u.id = tr.user_id
        WHERE tr.tournament_id = ? AND tr.status = 'REGISTERED'`,
    ).bind(tournamentId).all<{ id: number; display_name: string; city: string | null }>(),
    env.DB.prepare(
      `SELECT stage, round_code, status, player_a_id, player_b_id, winner_id, loser_next_match_id
         FROM matches WHERE tournament_id = ?`,
    ).bind(tournamentId).all<{
      stage: string;
      round_code: string;
      status: string;
      player_a_id: number | null;
      player_b_id: number | null;
      winner_id: number | null;
      loser_next_match_id: string | null;
    }>(),
    env.DB.prepare(`SELECT user_id FROM tournament_results WHERE tournament_id = ?`)
      .bind(tournamentId).all<{ user_id: number }>(),
  ]);

  const participants: ScoringParticipant[] = entrantRows.results.map((player) => ({
    id: String(player.id), name: player.display_name, city: player.city ?? undefined,
  }));
  const scoringMatches: ScoringMatch[] = matchRows.results.map((match) => ({
    stage: match.stage === "WINNERS" ? "winners" : match.stage === "LOSERS" ? "losers" : "playoff",
    roundCode: match.round_code,
    status: clientMatchStatus(match.status),
    playerAId: match.player_a_id ? String(match.player_a_id) : undefined,
    playerBId: match.player_b_id ? String(match.player_b_id) : undefined,
    winnerId: match.winner_id ? String(match.winner_id) : undefined,
    loserEliminated: !match.loser_next_match_id,
  }));
  const standings = calculateTournamentStandings(participants, scoringMatches, tournament.playoff_size);
  if (!standings.some((standing) => standing.place === "1")) throw new Error("The final result is incomplete; rating points were not assigned.");

  const season = Number(tournament.starts_at.slice(0, 4));
  const existingUserIds = new Set(existingRows.results.map((row) => String(row.user_id)));
  const pending = standings.filter((standing) => !existingUserIds.has(standing.playerId));
  for (let offset = 0; offset < pending.length; offset += 40) {
    const statements: D1PreparedStatement[] = [];
    for (const standing of pending.slice(offset, offset + 40)) {
      const userId = Number(standing.playerId);
      if (tournament.is_rated) {
        statements.push(env.DB.prepare(
          `INSERT INTO ranking_entries (season, discipline, user_id, points, tournaments_played, rank, updated_at)
           VALUES (?, 'annual', ?, ?, 1, 1, ?), (?, ?, ?, ?, 1, 1, ?)
           ON CONFLICT(season, discipline, user_id) DO UPDATE SET
             points = ranking_entries.points + excluded.points,
             tournaments_played = ranking_entries.tournaments_played + 1,
             updated_at = excluded.updated_at`,
        ).bind(season, userId, standing.points, awardedAt, season, tournament.discipline, userId, standing.points, awardedAt));
      }
      statements.push(env.DB.prepare(
        `INSERT INTO tournament_results (tournament_id, user_id, place, points, awarded_at) VALUES (?, ?, ?, ?, ?)`,
      ).bind(tournamentId, userId, standing.place, standing.points, awardedAt));
    }
    if (statements.length) await env.DB.batch(statements);
  }

  const finalStatements = [env.DB.prepare(`UPDATE tournaments SET status = 'COMPLETED', updated_at = ? WHERE id = ?`).bind(awardedAt, tournamentId)];
  if (tournament.is_rated) {
    finalStatements.unshift(env.DB.prepare(
      `UPDATE ranking_entries AS target
          SET rank = (SELECT 1 + COUNT(*) FROM ranking_entries AS other
                       WHERE other.season = target.season AND other.discipline = target.discipline
                         AND (other.points > target.points OR (other.points = target.points AND other.user_id < target.user_id)))
        WHERE target.season = ? AND target.discipline IN ('annual', ?)`,
    ).bind(season, tournament.discipline));
  }
  await env.DB.batch(finalStatements);
  return { standings, rankings: await rankingSnapshot(env, season) };
}

async function completeMatch(request: Request, env: Env, matchId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const currentUser = await ensureUser(identity, env);
  const body = (await request.json()) as { scoreA?: number; scoreB?: number };
  const scoreA = Number(body.scoreA);
  const scoreB = Number(body.scoreB);
  if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0 || scoreA > 99 || scoreB > 99 || scoreA === scoreB) {
    return json({ error: "Scores must be different whole numbers from 0 to 99." }, 400);
  }

  const match = await env.DB.prepare(
    `SELECT tournament_id, stage, status, player_a_id, player_b_id, winner_id, winner_next_match_id, winner_next_slot,
            loser_next_match_id, loser_next_slot
       FROM matches WHERE id = ?`,
  ).bind(matchId).first<{
    tournament_id: string;
    stage: string;
    status: string;
    player_a_id: number | null;
    player_b_id: number | null;
    winner_id: number | null;
    winner_next_match_id: string | null;
    winner_next_slot: "A" | "B" | null;
    loser_next_match_id: string | null;
    loser_next_slot: "A" | "B" | null;
  }>();
  if (!match?.player_a_id || !match.player_b_id) return json({ error: "Both players must be assigned before completing a match." }, 409);
  if (!await canOrganizeTournament(identity, env, match.tournament_id)) return json({ error: "Organizer access is required for this tournament." }, 403);
  const correcting = match.status === "COMPLETED";
  if (!correcting && match.status !== "PLAYING") return json({ error: "Start the match and assign its table before entering the final score." }, 409);

  const winnerId = scoreA > scoreB ? match.player_a_id : match.player_b_id;
  const loserId = scoreA > scoreB ? match.player_b_id : match.player_a_id;
  const winnerChanged = correcting && match.winner_id !== winnerId;
  const destinationIds = [...new Set([match.winner_next_match_id, match.loser_next_match_id].filter((id): id is string => Boolean(id)))];
  if (winnerChanged) {
    const tournament = await env.DB.prepare(`SELECT status FROM tournaments WHERE id = ?`)
      .bind(match.tournament_id).first<{ status: string }>();
    if (tournament?.status === "COMPLETED") {
      return json({ error: "The winner cannot be changed after tournament points have been awarded.", code: "tournament_completed" }, 409);
    }
    if (destinationIds.length) {
      const downstream = await env.DB.prepare(
        `SELECT id, status FROM matches WHERE id IN (${destinationIds.map(() => "?").join(",")})`,
      ).bind(...destinationIds).all<{ id: string; status: string }>();
      if (downstream.results.some((item) => !["PENDING", "READY"].includes(item.status))) {
        return json({ error: "The winner cannot be changed because a following match has already started.", code: "downstream_started" }, 409);
      }
    }
  }
  const now = new Date().toISOString();
  const statements = [env.DB.prepare(
    `UPDATE matches SET score_a = ?, score_b = ?, winner_id = ?, status = 'COMPLETED',
            completed_at = COALESCE(completed_at, ?), result_updated_by_telegram_id = ?
      WHERE id = ?`,
  ).bind(scoreA, scoreB, winnerId, now, String(identity.id), matchId)];

  const trackedEloEvent = correcting
    ? await env.DB.prepare(`SELECT 1 AS tracked FROM tournament_elo_events WHERE match_id = ? AND voided_at IS NULL`)
      .bind(matchId).first<{ tracked: number }>()
    : null;
  if (!correcting) {
    const ratings = await env.DB.prepare(
      `SELECT id, elo FROM users WHERE id IN (?, ?)`,
    ).bind(match.player_a_id, match.player_b_id).all<{ id: number; elo: number | null }>();
    const ratingA = ratings.results.find((player) => player.id === match.player_a_id)?.elo;
    const ratingB = ratings.results.find((player) => player.id === match.player_b_id)?.elo;
    if (ratingA === null || ratingA === undefined || ratingB === null || ratingB === undefined) {
      return json({ error: "Both tournament players need an Elo profile before recording a result." }, 409);
    }
    const change = calculateEloChange(Number(ratingA), Number(ratingB), scoreA > scoreB);
    statements.push(
      env.DB.prepare(
        `INSERT INTO tournament_elo_events
          (match_id, tournament_id, player_a_user_id, player_b_user_id, player_a_elo_before, player_b_elo_before, delta_a, delta_b, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(matchId, match.tournament_id, match.player_a_id, match.player_b_id, ratingA, ratingB, change.deltaA, change.deltaB, now),
      env.DB.prepare(`UPDATE users SET elo = ?, updated_at = ? WHERE id = ?`).bind(change.nextA, now, match.player_a_id),
      env.DB.prepare(`UPDATE users SET elo = ?, updated_at = ? WHERE id = ?`).bind(change.nextB, now, match.player_b_id),
    );
  }

  if (!correcting || winnerChanged) {
    for (const [nextId, slot, playerId] of [
      [match.winner_next_match_id, match.winner_next_slot, winnerId],
      [match.loser_next_match_id, match.loser_next_slot, loserId],
    ] as const) {
      if (!nextId || !slot) continue;
      const column = slot === "A" ? "player_a_id" : "player_b_id";
      statements.push(env.DB.prepare(`UPDATE matches SET ${column} = ? WHERE id = ?`).bind(playerId, nextId));
    }
    if (winnerChanged) {
      for (const destinationId of destinationIds) {
        statements.push(env.DB.prepare(
          `UPDATE matches
              SET status = CASE WHEN player_a_id IS NOT NULL AND player_b_id IS NOT NULL THEN 'READY' ELSE 'PENDING' END,
                  score_a = NULL, score_b = NULL, winner_id = NULL, table_number = NULL,
                  started_at = NULL, completed_at = NULL
            WHERE id = ?`,
        ).bind(destinationId));
      }
    }
  }
  await env.DB.batch(statements);
  if (winnerChanged && trackedEloEvent) await recalculateAllElo(env);
  await settleDatabaseBracket(env, match.tournament_id);
  if (!correcting && match.stage === "FINAL" && !match.winner_next_match_id) {
    const finalized = await finalizeTournament(env, match.tournament_id, now);
    return json({ completed: true, matchId, scoreA, scoreB, winnerId, tournamentCompleted: true, ...finalized, ...await challengeRatingPayload(env, currentUser.id), tournamentRanking: await tournamentRankingPlayers(env, currentUser.id) });
  }
  return json({ completed: true, corrected: correcting, matchId, scoreA, scoreB, winnerId, tournamentCompleted: correcting && match.stage === "FINAL" && !match.winner_next_match_id, ...await challengeRatingPayload(env, currentUser.id) });
}

async function deleteTournament(request: Request, env: Env, tournamentId: string): Promise<Response> {
  const identity = await authenticateOrganizer(request, env);
  const currentUser = await ensureUser(identity, env);
  const tournament = await env.DB.prepare(
    `SELECT starts_at, discipline, is_rated FROM tournaments WHERE id = ?`,
  ).bind(tournamentId).first<{ starts_at: string; discipline: string; is_rated: number }>();
  if (!tournament) return json({ error: "Tournament not found." }, 404);

  const results = tournament.is_rated
    ? await env.DB.prepare(`SELECT user_id, points FROM tournament_results WHERE tournament_id = ?`)
      .bind(tournamentId).all<{ user_id: number; points: number }>()
    : { results: [] as Array<{ user_id: number; points: number }> };
  const now = new Date().toISOString();
  const season = Number(tournament.starts_at.slice(0, 4));
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(`DELETE FROM notification_events WHERE match_id IN (SELECT id FROM matches WHERE tournament_id = ?)`).bind(tournamentId),
  ];
  for (const result of results.results) {
    statements.push(env.DB.prepare(
      `UPDATE ranking_entries
          SET points = MAX(0, points - ?), tournaments_played = MAX(0, tournaments_played - 1), updated_at = ?
        WHERE season = ? AND discipline IN ('annual', ?) AND user_id = ?`,
    ).bind(result.points, now, season, tournament.discipline, result.user_id));
  }
  statements.push(
    env.DB.prepare(`DELETE FROM tournaments WHERE id = ?`).bind(tournamentId),
    env.DB.prepare(`DELETE FROM ranking_entries WHERE tournaments_played <= 0`),
    env.DB.prepare(
      `UPDATE ranking_entries AS target
          SET rank = (SELECT 1 + COUNT(*) FROM ranking_entries AS other
                       WHERE other.season = target.season AND other.discipline = target.discipline
                         AND (other.points > target.points OR (other.points = target.points AND other.user_id < target.user_id)))
        WHERE target.season = ? AND target.discipline IN ('annual', ?)`,
    ).bind(season, tournament.discipline),
  );
  await env.DB.batch(statements);
  await recalculateAllElo(env);
  return json({ deleted: true, tournamentId, ...await challengeRatingPayload(env, currentUser.id), tournamentRanking: await tournamentRankingPlayers(env, currentUser.id) });
}

async function addTournamentOrganizer(request: Request, env: Env, tournamentId: string): Promise<Response> {
  const identity = await authenticateTournamentOrganizer(request, env, tournamentId);
  const addedBy = await ensureUser(identity, env);
  const body = (await request.json()) as { username?: string };
  const username = normalizedTelegramUsername(body.username);
  if (!username || !/^[a-z0-9_]{5,32}$/.test(username)) {
    return json({ error: "Enter a valid Telegram username containing 5 to 32 letters, numbers, or underscores." }, 400);
  }
  const primaryUsername = normalizedTelegramUsername(env.ORGANIZER_TELEGRAM_USERNAME)!;
  if (username !== primaryUsername) {
    await env.DB.prepare(
      `INSERT INTO tournament_organizers (tournament_id, telegram_username, added_by_user_id, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(tournament_id, telegram_username) DO NOTHING`,
    ).bind(tournamentId, username, addedBy.id, new Date().toISOString()).run();
  }
  const organizers = await env.DB.prepare(
    `SELECT telegram_username FROM tournament_organizers WHERE tournament_id = ? ORDER BY telegram_username COLLATE NOCASE`,
  ).bind(tournamentId).all<{ telegram_username: string }>();
  return json({ organizers: [`@${env.ORGANIZER_TELEGRAM_USERNAME.replace(/^@/, "")}`, ...organizers.results.map((row) => `@${row.telegram_username}`)] });
}

async function updateRegistrationDeadline(request: Request, env: Env, tournamentId: string): Promise<Response> {
  await authenticateTournamentOrganizer(request, env, tournamentId);
  const body = (await request.json()) as { registrationClosesAt?: string };
  const registrationClosesAt = body.registrationClosesAt?.trim();
  if (!registrationClosesAt || !Number.isFinite(Date.parse(registrationClosesAt)) || Date.parse(registrationClosesAt) <= Date.now()) {
    return json({ error: "Choose a future registration deadline." }, 400);
  }
  const tournament = await env.DB.prepare(
    `SELECT status, (SELECT COUNT(*) FROM matches WHERE tournament_id = tournaments.id) AS match_count
       FROM tournaments WHERE id = ?`,
  ).bind(tournamentId).first<{ status: string; match_count: number }>();
  if (!tournament) return json({ error: "Tournament not found." }, 404);
  if (tournament.status !== "REGISTRATION_OPEN" || Number(tournament.match_count) > 0) {
    return json({ error: "The registration deadline cannot be changed after the bracket is generated.", code: "bracket_generated" }, 409);
  }
  const updatedAt = new Date().toISOString();
  await env.DB.prepare(`UPDATE tournaments SET registration_closes_at = ?, updated_at = ? WHERE id = ?`)
    .bind(registrationClosesAt, updatedAt, tournamentId).run();
  return json({ registrationClosesAt, updatedAt });
}

const allowedDisciplines = new Set(["dynamic", "free_continuation", "free", "combined", "multi"]);

async function createTournament(request: Request, env: Env): Promise<Response> {
  await authenticateOrganizer(request, env);
  const body = (await request.json()) as {
    id?: string;
    name?: string;
    description?: string;
    startsAt?: string;
    discipline?: string;
  };
  const name = body.name?.trim();
  const description = body.description?.trim();
  const fieldLimit = 64;
  if (!name || name.length > 80 || !description || description.length > 1200) return json({ error: "A name and description are required." }, 400);
  if (!body.discipline || !allowedDisciplines.has(body.discipline)) return json({ error: "Unsupported discipline." }, 400);
  if (!body.startsAt || Number.isNaN(Date.parse(body.startsAt)) || Date.parse(body.startsAt) <= Date.now()) return json({ error: "A future start date is required." }, 400);
  const id = body.id && /^[a-zA-Z0-9-]{8,80}$/.test(body.id) ? body.id : crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO tournaments (id, club_id, name, description, starts_at, registration_closes_at, status, field_limit, playoff_size, discipline, created_at, updated_at)
     VALUES (?, 'zlota-bila-warsaw', ?, ?, ?, ?, 'REGISTRATION_OPEN', ?, ?, ?, ?, ?)`,
  ).bind(id, name, description, body.startsAt, body.startsAt, fieldLimit, 8, body.discipline, now, now).run();
  return json({ id, name, description, startsAt: body.startsAt, registrationClosesAt: body.startsAt, discipline: body.discipline, fieldLimit, status: "upcoming" }, 201);
}

async function registerForTournament(request: Request, env: Env, tournamentId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  if (!user.skill_level || user.elo === null) return json({ error: "Create your player profile before registering for a tournament." }, 409);
  const tournament = await env.DB.prepare(
    `SELECT t.status, t.starts_at, t.registration_closes_at, t.field_limit,
            (SELECT COUNT(*) FROM tournament_registrations tr WHERE tr.tournament_id = t.id AND tr.status = 'REGISTERED') AS entrant_count
       FROM tournaments t WHERE t.id = ?`,
  ).bind(tournamentId).first<{ status: string; starts_at: string; registration_closes_at: string | null; field_limit: number; entrant_count: number }>();
  if (!tournament) return json({ error: "Tournament not found." }, 404);
  if (tournament.status !== "REGISTRATION_OPEN" || Date.parse(tournament.registration_closes_at ?? tournament.starts_at) <= Date.now()) return json({ error: "Registration is not open." }, 409);
  const existing = await env.DB.prepare(
    `SELECT status FROM tournament_registrations WHERE tournament_id = ? AND user_id = ?`,
  ).bind(tournamentId, user.id).first<{ status: string }>();
  if (existing?.status === "REGISTERED") return json({ registered: true, player: { id: user.id, name: user.display_name }, entrantCount: Number(tournament.entrant_count) });
  if (Number(tournament.entrant_count) >= tournament.field_limit) return json({ error: "Tournament is full." }, 409);
  await env.DB.prepare(
    `INSERT INTO tournament_registrations (tournament_id, user_id, status, registered_at)
     VALUES (?, ?, 'REGISTERED', ?)
     ON CONFLICT(tournament_id, user_id) DO UPDATE SET status = 'REGISTERED'`,
  ).bind(tournamentId, user.id, new Date().toISOString()).run();
  return json({ registered: true, player: { id: user.id, name: user.display_name }, entrantCount: Number(tournament.entrant_count) + 1 });
}

async function cancelTournamentRegistration(request: Request, env: Env, tournamentId: string): Promise<Response> {
  const identity = await authenticate(request, env);
  const user = await ensureUser(identity, env);
  const tournament = await env.DB.prepare(`SELECT status, starts_at, registration_closes_at FROM tournaments WHERE id = ?`).bind(tournamentId).first<{ status: string; starts_at: string; registration_closes_at: string | null }>();
  if (!tournament) return json({ error: "Tournament not found." }, 404);
  if (tournament.status !== "REGISTRATION_OPEN" || Date.parse(tournament.registration_closes_at ?? tournament.starts_at) <= Date.now()) return json({ error: "Registration is not open." }, 409);
  const result = await env.DB.prepare(
    `UPDATE tournament_registrations SET status = 'WITHDRAWN' WHERE tournament_id = ? AND user_id = ? AND status = 'REGISTERED'`,
  ).bind(tournamentId, user.id).run();
  if (!result.meta.changes) return json({ error: "Active registration not found." }, 404);
  const count = await env.DB.prepare(
    `SELECT COUNT(*) AS entrant_count FROM tournament_registrations WHERE tournament_id = ? AND status = 'REGISTERED'`,
  ).bind(tournamentId).first<{ entrant_count: number }>();
  return json({ registered: false, entrantCount: Number(count?.entrant_count ?? 0) });
}

async function addTournamentEntrant(request: Request, env: Env, tournamentId: string): Promise<Response> {
  await authenticateTournamentOrganizer(request, env, tournamentId);
  const body = (await request.json()) as { playerId?: unknown };
  const playerId = Number(body.playerId);
  if (!Number.isSafeInteger(playerId) || playerId < 1) return json({ error: "Choose a valid player." }, 400);
  const [tournament, player, existing] = await Promise.all([
    env.DB.prepare(
      `SELECT status, field_limit,
              (SELECT COUNT(*) FROM matches WHERE tournament_id = tournaments.id) AS match_count,
              (SELECT COUNT(*) FROM tournament_registrations WHERE tournament_id = tournaments.id AND status = 'REGISTERED') AS entrant_count
         FROM tournaments WHERE id = ?`,
    ).bind(tournamentId).first<{ status: string; field_limit: number; match_count: number; entrant_count: number }>(),
    env.DB.prepare(
      `SELECT id, display_name, city FROM users WHERE id = ? AND skill_level IS NOT NULL AND elo IS NOT NULL`,
    ).bind(playerId).first<{ id: number; display_name: string; city: string | null }>(),
    env.DB.prepare(
      `SELECT status FROM tournament_registrations WHERE tournament_id = ? AND user_id = ?`,
    ).bind(tournamentId, playerId).first<{ status: string }>(),
  ]);
  if (!tournament) return json({ error: "Tournament not found." }, 404);
  if (tournament.status !== "REGISTRATION_OPEN" || Number(tournament.match_count) > 0) {
    return json({ error: "Players can only be added before the bracket is generated." }, 409);
  }
  if (!player) return json({ error: "Player not found." }, 404);
  if (existing?.status !== "REGISTERED" && Number(tournament.entrant_count) >= Number(tournament.field_limit)) {
    return json({ error: "Tournament is full." }, 409);
  }
  await env.DB.prepare(
    `INSERT INTO tournament_registrations (tournament_id, user_id, status, registered_at)
     VALUES (?, ?, 'REGISTERED', ?)
     ON CONFLICT(tournament_id, user_id) DO UPDATE SET status = 'REGISTERED', registered_at = excluded.registered_at`,
  ).bind(tournamentId, player.id, new Date().toISOString()).run();
  return json({ player: { id: player.id, name: player.display_name, city: player.city ?? undefined } });
}

async function removeTournamentEntrant(request: Request, env: Env, tournamentId: string, userIdValue: string): Promise<Response> {
  await authenticateTournamentOrganizer(request, env, tournamentId);
  const userId = Number(userIdValue);
  if (!Number.isInteger(userId) || userId < 1) return json({ error: "A valid player id is required." }, 400);
  const tournament = await env.DB.prepare(
    `SELECT status, (SELECT COUNT(*) FROM matches WHERE tournament_id = tournaments.id) AS match_count FROM tournaments WHERE id = ?`,
  ).bind(tournamentId).first<{ status: string; match_count: number }>();
  if (!tournament) return json({ error: "Tournament not found." }, 404);
  if (tournament.status !== "REGISTRATION_OPEN" || Number(tournament.match_count) > 0) return json({ error: "Players can only be removed before the bracket is generated." }, 409);
  const result = await env.DB.prepare(
    `UPDATE tournament_registrations SET status = 'WITHDRAWN' WHERE tournament_id = ? AND user_id = ? AND status = 'REGISTERED'`,
  ).bind(tournamentId, userId).run();
  if (!result.meta.changes) return json({ error: "Active registration not found." }, 404);
  const count = await env.DB.prepare(
    `SELECT COUNT(*) AS entrant_count FROM tournament_registrations WHERE tournament_id = ? AND status = 'REGISTERED'`,
  ).bind(tournamentId).first<{ entrant_count: number }>();
  return json({ removed: true, entrantCount: Number(count?.entrant_count ?? 0) });
}

async function generateTournamentBracket(request: Request, env: Env, tournamentId: string): Promise<Response> {
  await authenticateTournamentOrganizer(request, env, tournamentId);
  const tournament = await env.DB.prepare(
    `SELECT status, starts_at, registration_closes_at FROM tournaments WHERE id = ?`,
  ).bind(tournamentId).first<{ status: string; starts_at: string; registration_closes_at: string | null }>();
  if (!tournament) return json({ error: "Tournament not found." }, 404);
  if (tournament.status !== "REGISTRATION_OPEN") return json({ error: "The bracket has already been generated or registration is unavailable." }, 409);
  if (Date.parse(tournament.registration_closes_at ?? tournament.starts_at) > Date.now()) return json({ error: "The bracket can only be generated after registration closes." }, 409);
  const existing = await env.DB.prepare(`SELECT COUNT(*) AS match_count FROM matches WHERE tournament_id = ?`).bind(tournamentId).first<{ match_count: number }>();
  if (Number(existing?.match_count ?? 0) > 0) return json({ error: "The bracket has already been generated." }, 409);
  const registrations = await env.DB.prepare(
    `SELECT u.id, u.display_name, u.city
       FROM tournament_registrations tr
       JOIN users u ON u.id = tr.user_id
      WHERE tr.tournament_id = ? AND tr.status = 'REGISTERED'
      ORDER BY tr.registered_at`,
  ).bind(tournamentId).all<{ id: number; display_name: string; city: string | null }>();
  if (registrations.results.length < 2) return json({ error: "At least two registered players are required." }, 409);
  if (registrations.results.length > 64) return json({ error: "Bracket generation supports up to 64 players." }, 409);
  const playoffSize = selectAutomaticPlayoffSize(registrations.results.length);
  const generated = generateRandomBracket(tournamentId, registrations.results.map((player) => ({ playerId: String(player.id), name: player.display_name, city: player.city ?? undefined })), playoffSize);
  const stageFor = (match: (typeof generated.matches)[number]) => {
    if (match.stage === "winners") return "WINNERS";
    if (match.stage === "losers") return "LOSERS";
    if (match.roundCode === "8F") return "ROUND_OF_16";
    if (match.roundCode === "QF") return "QUARTERFINAL";
    if (match.roundCode === "SF") return "SEMIFINAL";
    return "FINAL";
  };
  const userId = (name: string, id: string) => name === "TBD" || name === "Walk Over" ? null : Number(id);
  const statements = [...generated.matches].reverse().map((match) => {
    const playerAId = userId(match.playerA.name, match.playerA.id);
    const playerBId = userId(match.playerB.name, match.playerB.id);
    const winnerId = match.status === "completed" ? (match.playerA.score > match.playerB.score ? playerAId : match.playerB.score > match.playerA.score ? playerBId : null) : null;
    return env.DB.prepare(
      `INSERT INTO matches (id, tournament_id, stage, round_number, round_code, round_name, match_number, player_a_id, player_b_id,
          score_a, score_b, winner_id, winner_next_match_id, winner_next_slot, loser_next_match_id, loser_next_slot, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      match.id, tournamentId, stageFor(match), match.roundOrder, match.roundCode, match.roundName, match.number, playerAId, playerBId,
      match.status === "completed" ? match.playerA.score : null, match.status === "completed" ? match.playerB.score : null, winnerId,
      match.winnerDestination.matchId ?? null, match.winnerDestination.slot ?? null,
      match.loserDestination.matchId ?? null, match.loserDestination.slot ?? null,
      match.status === "completed" ? "COMPLETED" : match.status === "ready" ? "READY" : "PENDING",
    );
  });
  statements.push(env.DB.prepare(`UPDATE tournaments SET status = 'IN_PROGRESS', bracket_size = ?, playoff_size = ?, updated_at = ? WHERE id = ?`).bind(generated.bracketSize, playoffSize, new Date().toISOString(), tournamentId));
  await env.DB.batch(statements);
  return json(generated, 201);
}

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/api/health") {
    return json({ ok: true, product: "Bespin" });
  }
  if (request.method === "GET" && url.pathname === "/api/bootstrap") {
    return bootstrap(request, env);
  }
  if (request.method === "GET" && url.pathname === "/api/next-match") {
    const identity = await authenticate(request, env);
    const user = await ensureUser(identity, env);
    return json({ nextMatch: await playerNextMatch(env, user.id) });
  }
  if (request.method === "GET" && url.pathname === "/api/profile/matches") {
    return profileMatches(request, env);
  }
  const playerMatches = url.pathname.match(/^\/api\/players\/([^/]+)\/matches$/);
  if (request.method === "GET" && playerMatches) {
    return profileMatches(request, env, decodeURIComponent(playerMatches[1]));
  }
  if (request.method === "GET" && url.pathname === "/api/head-to-head") {
    return headToHead(request, env);
  }
  if (request.method === "PATCH" && url.pathname === "/api/profile") {
    return updateProfile(request, env);
  }
  const organizerPlayer = url.pathname.match(/^\/api\/organizer\/players\/([^/]+)$/);
  if (request.method === "PATCH" && organizerPlayer) {
    return updateOrganizerPlayer(request, env, decodeURIComponent(organizerPlayer[1]));
  }
  if (request.method === "GET" && url.pathname === "/api/challenges") {
    return listChallenges(request, env);
  }
  if (request.method === "GET" && url.pathname === "/api/organizer/challenges") {
    return organizerChallenges(request, env);
  }
  const organizerChallengeTime = url.pathname.match(/^\/api\/organizer\/challenges\/([^/]+)\/time$/);
  if (request.method === "PATCH" && organizerChallengeTime) {
    return updateChallengeTime(request, env, decodeURIComponent(organizerChallengeTime[1]));
  }
  if (request.method === "POST" && url.pathname === "/api/challenges") {
    return createChallenge(request, env);
  }
  const challengeAcceptance = url.pathname.match(/^\/api\/challenges\/([^/]+)\/accept$/);
  if (request.method === "POST" && challengeAcceptance) {
    return acceptChallenge(request, env, decodeURIComponent(challengeAcceptance[1]));
  }
  const openTableContact = url.pathname.match(/^\/api\/challenges\/([^/]+)\/contact$/);
  if (request.method === "POST" && openTableContact) {
    return contactOpenTableHost(request, env, decodeURIComponent(openTableContact[1]));
  }
  const challengeMatch = url.pathname.match(/^\/api\/challenges\/([^/]+)\/matches$/);
  if (request.method === "POST" && challengeMatch) {
    return recordChallengeMatch(request, env, decodeURIComponent(challengeMatch[1]));
  }
  const challengeClosure = url.pathname.match(/^\/api\/challenges\/([^/]+)\/close$/);
  if (request.method === "POST" && challengeClosure) {
    return closeChallenge(request, env, decodeURIComponent(challengeClosure[1]));
  }
  const challengeMatchCorrection = url.pathname.match(/^\/api\/challenge-matches\/([^/]+)$/);
  if (request.method === "PATCH" && challengeMatchCorrection) {
    return updateChallengeMatch(request, env, decodeURIComponent(challengeMatchCorrection[1]));
  }
  const challengeCancellation = url.pathname.match(/^\/api\/challenges\/([^/]+)$/);
  if (request.method === "DELETE" && challengeCancellation) {
    return cancelChallenge(request, env, decodeURIComponent(challengeCancellation[1]));
  }
  const detail = url.pathname.match(/^\/api\/tournaments\/([^/]+)$/);
  if (request.method === "GET" && detail) {
    return tournamentDetail(request, env, decodeURIComponent(detail[1]));
  }
  if (request.method === "POST" && url.pathname === "/api/organizer/tournaments") {
    return createTournament(request, env);
  }
  const organizerTournament = url.pathname.match(/^\/api\/organizer\/tournaments\/([^/]+)$/);
  if (request.method === "DELETE" && organizerTournament) {
    return deleteTournament(request, env, decodeURIComponent(organizerTournament[1]));
  }
  const registration = url.pathname.match(/^\/api\/tournaments\/([^/]+)\/register$/);
  if (request.method === "POST" && registration) {
    return registerForTournament(request, env, decodeURIComponent(registration[1]));
  }
  if (request.method === "DELETE" && registration) {
    return cancelTournamentRegistration(request, env, decodeURIComponent(registration[1]));
  }
  const organizerRegistrations = url.pathname.match(/^\/api\/organizer\/tournaments\/([^/]+)\/registrations$/);
  if (request.method === "POST" && organizerRegistrations) {
    return addTournamentEntrant(request, env, decodeURIComponent(organizerRegistrations[1]));
  }
  const organizerRegistration = url.pathname.match(/^\/api\/organizer\/tournaments\/([^/]+)\/registrations\/([^/]+)$/);
  if (request.method === "DELETE" && organizerRegistration) {
    return removeTournamentEntrant(request, env, decodeURIComponent(organizerRegistration[1]), decodeURIComponent(organizerRegistration[2]));
  }
  const tournamentOrganizer = url.pathname.match(/^\/api\/organizer\/tournaments\/([^/]+)\/organizers$/);
  if (request.method === "POST" && tournamentOrganizer) {
    return addTournamentOrganizer(request, env, decodeURIComponent(tournamentOrganizer[1]));
  }
  const registrationDeadline = url.pathname.match(/^\/api\/organizer\/tournaments\/([^/]+)\/registration-deadline$/);
  if (request.method === "PATCH" && registrationDeadline) {
    return updateRegistrationDeadline(request, env, decodeURIComponent(registrationDeadline[1]));
  }
  const bracketGeneration = url.pathname.match(/^\/api\/organizer\/tournaments\/([^/]+)\/bracket$/);
  if (request.method === "POST" && bracketGeneration) {
    return generateTournamentBracket(request, env, decodeURIComponent(bracketGeneration[1]));
  }
  const callMatch = url.pathname.match(/^\/api\/organizer\/matches\/([^/]+)\/call$/);
  if (request.method === "POST" && callMatch) {
    return callPlayers(request, env, decodeURIComponent(callMatch[1]));
  }
  const startMatchRoute = url.pathname.match(/^\/api\/organizer\/matches\/([^/]+)\/start$/);
  if (request.method === "POST" && startMatchRoute) {
    return startMatch(request, env, decodeURIComponent(startMatchRoute[1]));
  }
  const resultMatch = url.pathname.match(/^\/api\/organizer\/matches\/([^/]+)\/result$/);
  if (request.method === "POST" && resultMatch) {
    return completeMatch(request, env, decodeURIComponent(resultMatch[1]));
  }
  return json({ error: "Not found." }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) return await api(request, env);
      if (request.method === "POST" && url.pathname === "/telegram/webhook") {
        if (request.headers.get("x-telegram-bot-api-secret-token") !== env.TELEGRAM_WEBHOOK_SECRET) {
          return json({ error: "Invalid webhook secret." }, 401);
        }
        await handleTelegramUpdate(await request.json(), env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_WEB_APP_URL);
        return json({ ok: true });
      }
      return env.ASSETS.fetch(request);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected error.";
      const status = message.includes("Organizer access") ? 403 : message.includes("authentication") || message.includes("Telegram") ? 401 : 500;
      return json({ error: message }, status);
    }
  },
  async scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext): Promise<void> {
    context.waitUntil(abandonExpiredChallenges(env));
  },
} satisfies ExportedHandler<Env>;
