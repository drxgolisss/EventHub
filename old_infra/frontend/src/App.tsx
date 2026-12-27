import { useEffect, useMemo, useRef, useState } from "react";
import bespinLogo from "./assets/Bespin_logo.webp";
import { BracketCanvas } from "./components/BracketCanvas";
import { CreateTournamentPage } from "./components/CreateTournamentPage";
import { applyMatchResult, generateRandomBracket, selectAutomaticPlayoffSize, type GeneratedBracket } from "../../shared/domain/bracket";
import { challengeCapacity, challengeEloRange, isValidChallengeScore, isValidChallengeTimeWindow, requiresHostApproval, type ChallengeGameType } from "../../shared/domain/challenge";
import { startingEloForLevel, type PlayerLevel } from "../../shared/domain/elo";
import { calculateHeadToHead } from "../../shared/domain/head-to-head";
import { calculateTournamentStandings, type ScoringMatch } from "../../shared/domain/scoring";
import { registrationIsOpen } from "../../shared/domain/tournament";
import { disciplineName, type Language, translator } from "./i18n";
import { latestReleaseNoteId, releaseNotes } from "./release-notes";
import type { BracketMatch, ChallengeRecordedMatch, EloPlayer, HeadToHeadMatch, PlayerChallenge, PlayerNextMatch, ProfileRecentMatch, TournamentDetail, TournamentDiscipline, TournamentDraft, TournamentEntrant, TournamentRankingPlayer, TournamentSummary } from "../../shared/types";

type Page = "home" | "find_game" | "my_games" | "players" | "tournaments" | "bracket" | "admin" | "create" | "profile" | "player_profile";
type TournamentTab = "bracket" | "entrants" | "details";
type OrganizerTab = "matches" | "players" | "bracket" | "organizers";
type OrganizerSection = "home" | "challenges" | "tournaments" | "players";
type TournamentFilter = "upcoming" | "completed" | "all";
type Theme = "dark" | "light";
const organizerUsername = "alex_mienko";
const localTournamentKey = "bespin.preview.tournaments.v2";
const previewDisplayNameKey = "bespin.preview.display-name.v2";
const previewPlayerProfileKey = "bespin.preview.player-profile.v2";
const previewChallengesKey = "bespin.preview.challenges.v1";
const previewCleanupKey = "bespin.preview.cleanup-test-events.v2";
const journalSeenKey = "bespin.update-journal.seen.v1";
const themeKey = "bespin.theme.v1";
const languageKey = "bespin.language.v1";
const retiredPreviewTournamentIds = ["88da41d9-0e76-420c-bcbe-8314eded63eb", "4f17ecd4-9eb2-48f3-81fc-22741bf7cddd"];

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    home: "M3 11.5 12 4l9 7.5V21H15v-6H9v6H3z",
    tournaments: "M7 4h10v3c0 3-2 5-5 5s-5-2-5-5zm5 8v5m-4 4h8m-6-4h4M7 6H4v1c0 3 2 4 4 4m9-5h3v1c0 3-2 4-4 4",
    find_game: "M4 12h16m-8-8v16m-5-3 10-10M7 7l10 10",
    my_games: "M4 7h16v12H4zM8 3v8m8-8v8M4 11h16",
    players: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m7-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8m13 10v-2a4 4 0 0 0-3-3.87m0-11.26a4 4 0 0 1 0 7.75",
    profile: "M20 21a8 8 0 0 0-16 0m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    admin: "M12 15.5A3.5 3.5 0 1 0 12 8a3.5 3.5 0 0 0 0 7.5M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.12 3.67-.09-.03a1.7 1.7 0 0 0-1.82-.27l-.08.05a1.7 1.7 0 0 0-1.03 1.55V22h-4.24v-.09a1.7 1.7 0 0 0-1.02-1.55l-.09-.05a1.7 1.7 0 0 0-1.82.27l-.08.03-2.12-3.67.06-.06A1.7 1.7 0 0 0 5.6 15l-.05-.09A1.7 1.7 0 0 0 4.1 14H4V9.76h.1a1.7 1.7 0 0 0 1.45-.91l.05-.09a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.12-3.67.08.03a1.7 1.7 0 0 0 1.82.27l.09-.05a1.7 1.7 0 0 0 1.02-1.55V2h4.24v.09a1.7 1.7 0 0 0 1.03 1.55l.08.05a1.7 1.7 0 0 0 1.82-.27l.09-.03 2.12 3.67-.06.06A1.7 1.7 0 0 0 19.4 9l.05.09a1.7 1.7 0 0 0 1.45.91h.1v4.24h-.1a1.7 1.7 0 0 0-1.45.91z",
    bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 13h4",
    sun: "M12 3V1m0 22v-2M4.22 4.22 2.81 2.81m18.38 18.38-1.41-1.41M3 12H1m22 0h-2M4.22 19.78l-1.41 1.41M21.19 2.81l-1.41 1.41M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0",
    moon: "M20.5 14.3A8 8 0 0 1 9.7 3.5 8.5 8.5 0 1 0 20.5 14.3z",
    arrow: "m9 18 6-6-6-6",
    trophy: "M7 4h10v3c0 3-2 5-5 5S7 10 7 7zm5 8v5m-4 4h8M7 6H4v1c0 3 2 4 4 4m9-5h3v1c0 3-2 4-4 4",
    table: "M3 7h18v10H3zm4 10-2 4m12-4 2 4M7 12h10",
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

const initials = (name: string) => name.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const normalizeUsername = (username?: string) => username?.replace(/^@/, "").toLowerCase();
const formatDate = (date: string, language: Language) => new Intl.DateTimeFormat(language === "uk" ? "uk-UA" : "en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T12:00:00`));
const formatDateTime = (value: string, language: Language) => new Intl.DateTimeFormat(language === "uk" ? "uk-UA" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const formatHistoricalMatchDate = (value: string, language: Language) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDate(value, language) : formatDateTime(value, language);
const calendarPart = (date: string, language: Language, part: "month" | "weekday") => new Date(`${date}T12:00:00`).toLocaleString(language === "uk" ? "uk-UA" : "en", { [part]: "short" }).toUpperCase();
const localizeVenue = (venue: string, language: Language) => language === "uk" ? venue.replace(/Warsaw/g, "Варшава") : venue;
const ukrainianPlural = (count: number, one: string, few: string, many: string) => {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
};
const playerCountLabel = (count: number, language: Language) => language === "uk" ? `${count} ${ukrainianPlural(count, "гравець", "гравці", "гравців")}` : `${count} ${count === 1 ? "player" : "players"}`;
const tournamentCountLabel = (count: number, language: Language) => language === "uk" ? `${count} ${ukrainianPlural(count, "турнір", "турніри", "турнірів")}` : `${count} ${count === 1 ? "tournament" : "tournaments"}`;
const nodeCountLabel = (count: number, language: Language) => language === "uk" ? `${count} ${ukrainianPlural(count, "матч у сітці", "матчі у сітці", "матчів у сітці")}` : `${count} ${count === 1 ? "node" : "nodes"}`;
const matchCountLabel = (count: number, language: Language) => language === "uk" ? `${count} ${ukrainianPlural(count, "матч", "матчі", "матчів")}` : `${count} ${count === 1 ? "match" : "matches"}`;
const winCountLabel = (count: number, language: Language) => language === "uk" ? `${count} ${ukrainianPlural(count, "перемога", "перемоги", "перемог")}` : `${count} ${count === 1 ? "win" : "wins"}`;
const isKnownBracketPlayer = (name: string) => name !== "TBD" && name !== "Walk Over";
const headToHeadMatchKey = (match: HeadToHeadMatch) => {
  const players = [
    `${match.playerAName.trim().toLowerCase()}:${match.scoreA}`,
    `${match.playerBName.trim().toLowerCase()}:${match.scoreB}`,
  ].sort().join("|");
  return `${match.source ?? "tournament"}|${match.tournamentId}|${match.date.slice(0, 10)}|${match.discipline}|${players}`;
};
const rankEloPlayers = (players: EloPlayer[]) => [...players]
  .sort((left, right) => right.elo - left.elo || left.name.localeCompare(right.name))
  .map((player, index) => ({ ...player, rank: index + 1 }));
const warsawStartIso = (date: string, time: string) => {
  const offsetName = new Intl.DateTimeFormat("en", { timeZone: "Europe/Warsaw", timeZoneName: "longOffset" }).formatToParts(new Date(`${date}T12:00:00Z`)).find((part) => part.type === "timeZoneName")?.value;
  const offset = offsetName?.replace("GMT", "") || "+01:00";
  return `${date}T${time}:00${offset}`;
};

function readLocalTournaments(): Record<string, TournamentDetail> {
  try {
    const saved = JSON.parse(localStorage.getItem(localTournamentKey) ?? "{}") as Record<string, TournamentDetail>;
    if (localStorage.getItem(previewCleanupKey) !== "done") {
      for (const id of retiredPreviewTournamentIds) delete saved[id];
      for (const [id, detail] of Object.entries(saved)) {
        if (detail.name.trim().toLowerCase().startsWith("test")) delete saved[id];
      }
      localStorage.setItem(localTournamentKey, JSON.stringify(saved));
      localStorage.setItem(previewCleanupKey, "done");
    }
    return saved;
  } catch {
    return {};
  }
}

function writeLocalTournament(detail: TournamentDetail) {
  localStorage.setItem(localTournamentKey, JSON.stringify({ ...readLocalTournaments(), [detail.id]: detail }));
}

function deleteLocalTournament(id: string) {
  const saved = readLocalTournaments();
  delete saved[id];
  localStorage.setItem(localTournamentKey, JSON.stringify(saved));
}

function readLocalChallenges(): PlayerChallenge[] {
  try {
    const saved = JSON.parse(localStorage.getItem(previewChallengesKey) ?? "[]") as PlayerChallenge[];
    return saved.map((challenge) => ({ ...challenge, matches: challenge.matches ?? [] }));
  } catch {
    return [];
  }
}

function writeLocalChallenges(challenges: PlayerChallenge[]) {
  localStorage.setItem(previewChallengesKey, JSON.stringify(challenges));
}

function tournamentSummary(detail: TournamentDetail): TournamentSummary {
  return { id: detail.id, name: detail.name, date: detail.date, venue: detail.venue, entrants: detail.entrantCount, playoffSize: detail.playoffSize, matchCount: detail.matches.length, status: detail.status, startsAt: detail.startsAt, registrationClosesAt: detail.registrationClosesAt, discipline: detail.discipline, description: detail.description, isRegistered: detail.entrants?.some((entrant) => entrant.isCurrentUser), canOrganize: detail.canOrganize };
}

function matchesForScoring(matches: BracketMatch[]): ScoringMatch[] {
  return matches.map((match) => ({
    stage: match.stage,
    roundCode: match.roundCode,
    status: match.status,
    playerAId: match.playerA.name === "TBD" || match.playerA.name === "Walk Over" ? undefined : match.playerA.id,
    playerBId: match.playerB.name === "TBD" || match.playerB.name === "Walk Over" ? undefined : match.playerB.id,
    winnerId: match.status === "completed"
      ? match.playerA.score > match.playerB.score ? match.playerA.id : match.playerB.score > match.playerA.score ? match.playerB.id : undefined
      : undefined,
    loserEliminated: match.loserDestination.type === "placement",
  }));
}

export function App() {
  const telegramUser = window.Telegram?.WebApp.initDataUnsafe?.user;
  const primaryOrganizerIdentity = normalizeUsername(telegramUser?.username) === organizerUsername;
  const [language, setLanguage] = useState<Language>(() => {
    const savedLanguage = localStorage.getItem(languageKey);
    if (savedLanguage === "en" || savedLanguage === "uk") return savedLanguage;
    return telegramUser?.language_code === "uk" ? "uk" : "en";
  });
  const [page, setPage] = useState<Page>("home");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string>();
  const [players, setPlayers] = useState<EloPlayer[]>([]);
  const [tournamentRanking, setTournamentRanking] = useState<TournamentRankingPlayer[]>([]);
  const [playersView, setPlayersView] = useState<"elo" | "tournament" | "head_to_head">("elo");
  const [headToHeadPlayerAId, setHeadToHeadPlayerAId] = useState("");
  const [headToHeadPlayerBId, setHeadToHeadPlayerBId] = useState("");
  const [headToHeadMatches, setHeadToHeadMatches] = useState<HeadToHeadMatch[]>([]);
  const [headToHeadLoading, setHeadToHeadLoading] = useState(false);
  const [bracketHeadToHeadMatch, setBracketHeadToHeadMatch] = useState<BracketMatch>();
  const [bracketHeadToHeadMatches, setBracketHeadToHeadMatches] = useState<HeadToHeadMatch[]>([]);
  const [bracketHeadToHeadLoading, setBracketHeadToHeadLoading] = useState(false);
  const bracketHeadToHeadRequest = useRef(0);
  const [challenges, setChallenges] = useState<PlayerChallenge[]>([]);
  const [challengeView, setChallengeView] = useState<"available" | "mine">("available");
  const [challengeFormOpen, setChallengeFormOpen] = useState(false);
  const [challengeSaving, setChallengeSaving] = useState(false);
  const [challengePlayerSearch, setChallengePlayerSearch] = useState("");
  const [challengeContacts, setChallengeContacts] = useState<Record<string, boolean>>({});
  const [challengeScoreOpenId, setChallengeScoreOpenId] = useState<string>();
  const [challengeMatchEditingId, setChallengeMatchEditingId] = useState<string>();
  const [challengeScoreDraft, setChallengeScoreDraft] = useState({ scoreA: "", scoreB: "" });
  const [challengeTimeEditingId, setChallengeTimeEditingId] = useState<string>();
  const [challengeTimeDraft, setChallengeTimeDraft] = useState({ startsAt: "", endsAt: "" });
  const [challengeTimeSaving, setChallengeTimeSaving] = useState(false);
  const [challengeDraft, setChallengeDraft] = useState({
    gameType: "one_v_one" as ChallengeGameType,
    gameDate: "",
    startsAt: "18:00",
    endsAt: "20:00",
    notes: "",
    minimumEloOffset: -300,
    maximumEloOffset: 300,
    shareTelegram: false,
    invitedPlayerId: "",
  });
  const [profileLevel, setProfileLevel] = useState<PlayerLevel | null>(null);
  const [profileElo, setProfileElo] = useState<number | null>(null);
  const [profileMatches, setProfileMatches] = useState<ProfileRecentMatch[]>([]);
  const [profileMatchTotal, setProfileMatchTotal] = useState(0);
  const [profileMatchesHasMore, setProfileMatchesHasMore] = useState(false);
  const [profileMatchesLoading, setProfileMatchesLoading] = useState(false);
  const [viewedPlayer, setViewedPlayer] = useState<EloPlayer>();
  const [viewedPlayerMatches, setViewedPlayerMatches] = useState<ProfileRecentMatch[]>([]);
  const [viewedPlayerMatchTotal, setViewedPlayerMatchTotal] = useState(0);
  const [viewedPlayerMatchesHasMore, setViewedPlayerMatchesHasMore] = useState(false);
  const [viewedPlayerMatchesLoading, setViewedPlayerMatchesLoading] = useState(false);
  const [myGames, setMyGames] = useState<ProfileRecentMatch[]>([]);
  const [myGamesTotal, setMyGamesTotal] = useState(0);
  const [myGamesHasMore, setMyGamesHasMore] = useState(false);
  const [myGamesLoading, setMyGamesLoading] = useState(false);
  const [onboardingFirstName, setOnboardingFirstName] = useState("");
  const [onboardingLastName, setOnboardingLastName] = useState("");
  const [onboardingLevel, setOnboardingLevel] = useState<PlayerLevel>("amateur");
  const [initialDataLoaded, setInitialDataLoaded] = useState(false);
  const [tournaments, setTournaments] = useState<TournamentSummary[]>([]);
  const [nextMatch, setNextMatch] = useState<PlayerNextMatch>();
  const [tournament, setTournament] = useState<TournamentDetail>();
  const [matches, setMatches] = useState<BracketMatch[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>();
  const [tournamentTab, setTournamentTab] = useState<TournamentTab>("bracket");
  const [organizerTab, setOrganizerTab] = useState<OrganizerTab>("matches");
  const [organizerSection, setOrganizerSection] = useState<OrganizerSection>("home");
  const [organizerShowFinishedChallenges, setOrganizerShowFinishedChallenges] = useState(false);
  const [tournamentFilter, setTournamentFilter] = useState<TournamentFilter>("completed");
  const [appMode, setAppMode] = useState<"organizer" | "player">("player");
  const [organizerAccess, setOrganizerAccess] = useState({ isOrganizer: primaryOrganizerIdentity, canCreateTournaments: primaryOrganizerIdentity });
  const [organizerUsernameDraft, setOrganizerUsernameDraft] = useState("");
  const [addingOrganizer, setAddingOrganizer] = useState(false);
  const [registrationDeadlineDraft, setRegistrationDeadlineDraft] = useState("");
  const [registrationDeadlineSaving, setRegistrationDeadlineSaving] = useState(false);
  const [tournamentDeleting, setTournamentDeleting] = useState(false);
  const [displayName, setDisplayName] = useState(() => localStorage.getItem(previewDisplayNameKey) ?? "");
  const [displayNameDraft, setDisplayNameDraft] = useState(() => localStorage.getItem(previewDisplayNameKey) ?? "");
  const [profileSaving, setProfileSaving] = useState(false);
  const [adminPlayerSearch, setAdminPlayerSearch] = useState("");
  const [adminSelectedPlayerId, setAdminSelectedPlayerId] = useState("");
  const [adminPlayerDraft, setAdminPlayerDraft] = useState({ firstName: "", lastName: "", level: "amateur" as PlayerLevel, elo: "1200" });
  const [adminPlayerSaving, setAdminPlayerSaving] = useState(false);
  const [tournamentPlayerSearch, setTournamentPlayerSearch] = useState("");
  const [tournamentPlayerAdding, setTournamentPlayerAdding] = useState(false);
  const [callingPlayers, setCallingPlayers] = useState(false);
  const [startMatchId, setStartMatchId] = useState<string>();
  const [tableNumberDraft, setTableNumberDraft] = useState("");
  const [startingMatch, setStartingMatch] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalSeen, setJournalSeen] = useState(() => localStorage.getItem(journalSeenKey) === latestReleaseNoteId);
  const [theme, setTheme] = useState<Theme>(() => localStorage.getItem(themeKey) === "light" ? "light" : "dark");
  const [clock, setClock] = useState(Date.now());
  const t = useMemo(() => translator(language), [language]);
  const standalonePreview = import.meta.env.DEV && !window.Telegram?.WebApp.initData;
  const isOrganizer = organizerAccess.isOrganizer || standalonePreview;
  const organizerMode = isOrganizer && appMode === "organizer";
  const canCreateTournaments = organizerAccess.canCreateTournaments || standalonePreview;

  useEffect(() => {
    const themeColor = theme === "light" ? "#f7f2eb" : "#0a0a0b";
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor);
    window.Telegram?.WebApp.setHeaderColor?.(themeColor);
    window.Telegram?.WebApp.setBackgroundColor?.(themeColor);
    localStorage.setItem(themeKey, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem(languageKey, language);
  }, [language]);

  useEffect(() => {
    async function loadInitialData() {
      const tournamentData = await fetch("/data/imported/tournaments-2026.json").then((response) => response.json() as Promise<TournamentSummary[]>);
      const locallyCreated = window.Telegram?.WebApp.initData ? [] : Object.values(readLocalTournaments()).sort((a, b) => b.date.localeCompare(a.date));
      let liveTournaments: TournamentSummary[] = [];
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch("/api/bootstrap", { headers: { authorization: `tma ${window.Telegram.WebApp.initData}` } });
        if (!response.ok) throw new Error("Live tournament data could not be loaded.");
        const payload = (await response.json()) as { profile?: { display_name?: string; skill_level?: PlayerLevel | null; elo?: number | null }; players?: EloPlayer[]; tournamentRanking?: TournamentRankingPlayer[]; tournaments: TournamentSummary[]; nextMatch?: PlayerNextMatch; organizerAccess?: { isOrganizer: boolean; canCreateTournaments: boolean } };
        liveTournaments = payload.tournaments;
        setPlayers(payload.players ?? []);
        setTournamentRanking(payload.tournamentRanking ?? []);
        setNextMatch(payload.nextMatch);
        if (payload.organizerAccess) setOrganizerAccess(payload.organizerAccess);
        if (payload.profile?.display_name && payload.profile.skill_level && payload.profile.elo !== null && payload.profile.elo !== undefined) {
          setDisplayName(payload.profile.display_name);
          setDisplayNameDraft(payload.profile.display_name);
        } else {
          setDisplayName("");
          setDisplayNameDraft("");
        }
        setProfileLevel(payload.profile?.skill_level ?? null);
        setProfileElo(payload.profile?.elo ?? null);
      } else {
        const previewProfile = JSON.parse(localStorage.getItem(previewPlayerProfileKey) ?? "null") as { level: PlayerLevel; elo: number } | null;
        if (previewProfile) {
          setProfileLevel(previewProfile.level);
          setProfileElo(previewProfile.elo);
          setPlayers([{ id: "preview-player", rank: 1, name: localStorage.getItem(previewDisplayNameKey) ?? "", level: previewProfile.level, elo: previewProfile.elo, isCurrentUser: true }]);
        }
      }
      const merged = [...liveTournaments, ...locallyCreated.map(tournamentSummary), ...tournamentData]
        .filter((item, index, items) => items.findIndex((candidate) => candidate.id === item.id) === index);
      setTournaments(merged);
      const initial = liveTournaments.find((item) => item.status === "upcoming" || item.status === "in_progress") ?? locallyCreated[0];
      if (initial) {
        await loadTournament(initial.id);
      } else if (tournamentData[0]) void loadTournament(tournamentData[0].id);
    }
    void loadInitialData().catch(() => setNotice(t("dataLoadFailed"))).finally(() => setInitialDataLoaded(true));
  }, []);

  useEffect(() => {
    const playerChallengePage = page === "find_game";
    const organizerChallengePage = page === "admin" && organizerMode && canCreateTournaments;
    if ((!playerChallengePage && !organizerChallengePage) || (playerChallengePage && (!profileLevel || profileElo === null))) return;
    if (!window.Telegram?.WebApp.initData) {
      setChallenges(readLocalChallenges().map((challenge) => ({ ...challenge, canManage: organizerChallengePage })));
      return;
    }
    const controller = new AbortController();
    void fetch(organizerChallengePage ? "/api/organizer/challenges" : "/api/challenges", {
      headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Challenges could not be loaded.");
      const payload = await response.json() as { challenges?: PlayerChallenge[] };
      setChallenges(payload.challenges ?? []);
    }).catch((error) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) showNotice(t("challengeLoadFailed"));
    });
    return () => controller.abort();
  }, [page, organizerMode, canCreateTournaments, profileLevel, profileElo]);

  useEffect(() => {
    if (page !== "profile" || organizerMode) return;
    if (!window.Telegram?.WebApp.initData) {
      setProfileMatches([]);
      setProfileMatchTotal(0);
      setProfileMatchesHasMore(false);
      return;
    }
    void loadProfileMatches(true);
  }, [page, organizerMode]);

  useEffect(() => {
    if (page !== "player_profile" || !viewedPlayer) return;
    if (!window.Telegram?.WebApp.initData) {
      setViewedPlayerMatches([]);
      setViewedPlayerMatchTotal(0);
      setViewedPlayerMatchesHasMore(false);
      return;
    }
    void loadViewedPlayerMatches(true);
  }, [page, viewedPlayer?.id]);

  useEffect(() => {
    if (page !== "my_games") return;
    if (!window.Telegram?.WebApp.initData) {
      setMyGames([]);
      setMyGamesTotal(0);
      setMyGamesHasMore(false);
      return;
    }
    void loadMyGames(false);
  }, [page]);

  useEffect(() => {
    if (playersView !== "head_to_head" || !headToHeadPlayerAId || !headToHeadPlayerBId || headToHeadPlayerAId === headToHeadPlayerBId) {
      setHeadToHeadMatches([]);
      setHeadToHeadLoading(false);
      return;
    }
    if (!window.Telegram?.WebApp.initData) {
      setHeadToHeadMatches([]);
      return;
    }
    const controller = new AbortController();
    setHeadToHeadLoading(true);
    void fetch(`/api/head-to-head?playerA=${encodeURIComponent(headToHeadPlayerAId)}&playerB=${encodeURIComponent(headToHeadPlayerBId)}`, {
      headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Head-to-head comparison could not be loaded.");
      const payload = await response.json() as { matches?: HeadToHeadMatch[] };
      setHeadToHeadMatches(payload.matches ?? []);
    }).catch((error) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) showNotice(t("headToHeadLoadFailed"));
    }).finally(() => {
      if (!controller.signal.aborted) setHeadToHeadLoading(false);
    });
    return () => controller.abort();
  }, [playersView, headToHeadPlayerAId, headToHeadPlayerBId]);

  useEffect(() => {
    setClock(Date.now());
    const deadline = tournament?.registrationClosesAt ?? tournament?.startsAt;
    if (!deadline) return;
    let timer: number | undefined;
    const refreshAtDeadline = () => {
      const remaining = Date.parse(deadline) - Date.now();
      if (remaining <= 0) {
        setClock(Date.now());
        return;
      }
      timer = window.setTimeout(refreshAtDeadline, Math.min(remaining + 50, 60_000));
    };
    refreshAtDeadline();
    return () => window.clearTimeout(timer);
  }, [tournament?.registrationClosesAt, tournament?.startsAt]);

  useEffect(() => {
    setRegistrationDeadlineDraft((tournament?.registrationClosesAt ?? tournament?.startsAt ?? "").slice(0, 16));
  }, [tournament?.id, tournament?.registrationClosesAt, tournament?.startsAt]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!window.Telegram?.WebApp.initData) return;
    const refresh = () => void refreshNextMatch();
    const timer = window.setInterval(refresh, 20_000);
    const refreshWhenVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, []);

  async function loadTournament(id: string, preserveSelection = false) {
    try {
      let detail: TournamentDetail | undefined;
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/tournaments/${encodeURIComponent(id)}`, { headers: { authorization: `tma ${window.Telegram.WebApp.initData}` } });
        if (response.ok) detail = await response.json() as TournamentDetail;
      } else {
        detail = readLocalTournaments()[id];
      }
      if (!detail) {
        const response = await fetch(`/data/imported/tournaments/${encodeURIComponent(id)}.json`);
        if (!response.ok) throw new Error("Tournament not found");
        detail = await response.json() as TournamentDetail;
      }
      setTournament(detail);
      setMatches(detail.matches);
      setTournaments((current) => current.map((item) => item.id === detail.id ? tournamentSummary(detail) : item));
      if (!preserveSelection) setSelectedMatchId(undefined);
      setStartMatchId(undefined);
      if (!preserveSelection) setTournamentTab("bracket");
    } catch {
      showNotice(t("tournamentLoadFailed"));
    }
  }

  async function openOrganizer() {
    setAppMode("organizer");
    setPage("admin");
    setOrganizerSection("home");
    if (tournament?.canOrganize) return;
    const manageableTournament = tournaments.find((item) => item.canOrganize && (item.status === "upcoming" || item.status === "in_progress"))
      ?? tournaments.find((item) => item.canOrganize);
    if (manageableTournament && manageableTournament.id !== tournament?.id) await loadTournament(manageableTournament.id);
  }

  const playerRows = players.filter((player) => player.name.toLowerCase().includes(search.toLowerCase()));
  const tournamentRankingRows = tournamentRanking.filter((player) => player.name.toLowerCase().includes(search.toLowerCase()));
  const adminPlayerResults = adminPlayerSearch.trim()
    ? players.filter((player) => player.name.toLowerCase().includes(adminPlayerSearch.trim().toLowerCase())).slice(0, 8)
    : [];
  const adminSelectedPlayer = players.find((player) => player.id === adminSelectedPlayerId);
  const headToHeadPlayerA = players.find((player) => player.id === headToHeadPlayerAId);
  const headToHeadPlayerB = players.find((player) => player.id === headToHeadPlayerBId);
  const headToHeadStats = calculateHeadToHead(headToHeadMatches, headToHeadPlayerA?.name ?? "", headToHeadPlayerB?.name ?? "");
  const bracketHeadToHeadStats = calculateHeadToHead(
    bracketHeadToHeadMatches,
    bracketHeadToHeadMatch?.playerA.name ?? "",
    bracketHeadToHeadMatch?.playerB.name ?? "",
  );
  const headToHeadDisciplineLabel = (discipline: string) => discipline === "personal" ? t("personalGame") : disciplineName(language, discipline as TournamentDiscipline);
  const selectedChallengePlayer = players.find((player) => player.id === challengeDraft.invitedPlayerId);
  const challengePlayerResults = challengePlayerSearch.trim()
    ? players.filter((player) => !player.isCurrentUser && player.name.toLowerCase().includes(challengePlayerSearch.trim().toLowerCase())).slice(0, 6)
    : [];
  const visibleChallenges = challenges.filter((challenge) => challengeView === "mine"
    ? challenge.isCreator || challenge.hasJoined
    : !challenge.isCreator && !challenge.hasJoined && challenge.status === "open" && !challenge.closedAt);
  const activeOrganizerChallenges = challenges.filter((challenge) => !challenge.closedAt && challenge.status !== "abandoned");
  const finishedOrganizerChallenges = challenges.filter((challenge) => Boolean(challenge.closedAt) || challenge.status === "abandoned");
  const selectedMatch = matches.find((match) => match.id === selectedMatchId);
  const pairedMatches = matches.filter((match) => !match.synthetic && match.playerA.name !== "TBD" && match.playerB.name !== "TBD");
  const ongoingMatches = pairedMatches.filter((match) => match.status === "playing");
  const upcomingMatches = pairedMatches.filter((match) => match.status === "ready" || match.status === "pending");
  const completedMatches = pairedMatches.filter((match) => match.status === "completed");
  const editableMatches = [...ongoingMatches, ...upcomingMatches];
  const filteredTournaments = tournamentFilter === "all" ? tournaments : tournaments.filter((item) => tournamentFilter === "completed" ? item.status === "completed" : item.status !== "completed");
  const manageableTournaments = tournaments.filter((item) => Boolean(item.canOrganize));
  const tournamentPlayerResults = tournamentPlayerSearch.trim()
    ? players.filter((player) => !(tournament?.entrants ?? []).some((entrant) => entrant.playerId === player.id)
      && player.name.toLowerCase().includes(tournamentPlayerSearch.trim().toLowerCase())).slice(0, 8)
    : [];
  const organizerHasTournament = manageableTournaments.some((item) => item.id === tournament?.id);
  const currentEntrantId = telegramUser?.username ? `telegram-${telegramUser.username.toLowerCase()}` : "preview-alex-mienko";
  const isCurrentEntrant = (player: TournamentEntrant) => player.isCurrentUser || player.playerId === currentEntrantId;
  const isSignedUp = Boolean(tournament?.entrants?.some(isCurrentEntrant));
  const registrationOpen = Boolean(tournament && registrationIsOpen(tournament, clock));
  const bracketGenerationReady = Boolean(tournament && tournament.status === "upcoming" && !registrationOpen && matches.length === 0 && (tournament.entrants?.length ?? 0) >= 2 && (tournament.entrants?.length ?? 0) <= 64);
  const title = page === "bracket"
    ? tournament?.name ?? t("bracket")
    : page === "create"
      ? t("createTournament")
      : page === "player_profile"
        ? viewedPlayer?.name ?? t("playerProfile")
        : page === "admin" && organizerSection !== "home"
          ? t(organizerSection === "challenges" ? "challengeManagement" : organizerSection === "tournaments" ? "tournamentManagement" : "playerAdministration")
          : t(page);

  function goBack() {
    if (page === "admin") {
      if (organizerSection !== "home") {
        setOrganizerSection("home");
      } else {
        setAppMode("player");
        setPage("home");
      }
      return;
    }
    setPage(page === "bracket" ? "tournaments" : page === "create" ? "admin" : page === "player_profile" ? "players" : "home");
  }

  function showNotice(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(undefined), 3000);
  }

  function closeBracketHeadToHead() {
    bracketHeadToHeadRequest.current += 1;
    setBracketHeadToHeadMatch(undefined);
    setBracketHeadToHeadMatches([]);
    setBracketHeadToHeadLoading(false);
  }

  async function openBracketHeadToHead(match: BracketMatch) {
    setSelectedMatchId(match.id);
    if (!isKnownBracketPlayer(match.playerA.name) || !isKnownBracketPlayer(match.playerB.name)) return;
    const requestId = ++bracketHeadToHeadRequest.current;
    setBracketHeadToHeadMatch(match);
    setBracketHeadToHeadMatches([]);
    setBracketHeadToHeadLoading(true);

    const importedMatches = fetch("/data/imported/head-to-head-2026.json")
      .then(async (response) => {
        if (!response.ok) throw new Error("Imported head-to-head data could not be loaded.");
        return response.json() as Promise<HeadToHeadMatch[]>;
      });
    const playerA = players.find((player) => player.id === match.playerA.id);
    const playerB = players.find((player) => player.id === match.playerB.id);
    const liveMatches = window.Telegram?.WebApp.initData && playerA && playerB
      ? fetch(`/api/head-to-head?playerA=${encodeURIComponent(playerA.id)}&playerB=${encodeURIComponent(playerB.id)}`, {
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      }).then(async (response) => {
        if (!response.ok) throw new Error("Live head-to-head data could not be loaded.");
        const payload = await response.json() as { matches?: HeadToHeadMatch[] };
        return payload.matches ?? [];
      })
      : Promise.resolve([] as HeadToHeadMatch[]);

    const results = await Promise.allSettled([importedMatches, liveMatches]);
    if (requestId !== bracketHeadToHeadRequest.current) return;
    const unique = new Map<string, HeadToHeadMatch>();
    for (const result of results) {
      if (result.status !== "fulfilled") continue;
      for (const item of result.value) unique.set(headToHeadMatchKey(item), item);
    }
    setBracketHeadToHeadMatches([...unique.values()]);
    setBracketHeadToHeadLoading(false);
    if (results.every((result) => result.status === "rejected")) showNotice(t("headToHeadLoadFailed"));
  }

  async function refreshNextMatch() {
    if (!window.Telegram?.WebApp.initData) return;
    const response = await fetch("/api/next-match", { headers: { authorization: `tma ${window.Telegram.WebApp.initData}` } });
    if (!response.ok) return;
    const payload = await response.json() as { nextMatch?: PlayerNextMatch };
    setNextMatch(payload.nextMatch);
  }

  async function loadProfileMatches(reset = false) {
    if (!window.Telegram?.WebApp.initData || profileMatchesLoading) return;
    setProfileMatchesLoading(true);
    try {
      const offset = reset ? 0 : profileMatches.length;
      const response = await fetch(`/api/profile/matches?limit=5&offset=${offset}`, {
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      });
      if (!response.ok) throw new Error("Profile matches could not be loaded.");
      const payload = await response.json() as { matches?: ProfileRecentMatch[]; total?: number; hasMore?: boolean };
      setProfileMatches((current) => reset ? payload.matches ?? [] : [...current, ...(payload.matches ?? [])]);
      setProfileMatchTotal(payload.total ?? 0);
      setProfileMatchesHasMore(Boolean(payload.hasMore));
    } catch {
      showNotice(t("profileMatchesLoadFailed"));
    } finally {
      setProfileMatchesLoading(false);
    }
  }

  function openPlayerProfile(player: EloPlayer) {
    setViewedPlayer(player);
    setViewedPlayerMatches([]);
    setViewedPlayerMatchTotal(0);
    setViewedPlayerMatchesHasMore(false);
    setViewedPlayerMatchesLoading(false);
    setPage("player_profile");
  }

  async function loadViewedPlayerMatches(reset = false) {
    if (!viewedPlayer || !window.Telegram?.WebApp.initData || viewedPlayerMatchesLoading) return;
    setViewedPlayerMatchesLoading(true);
    try {
      const offset = reset ? 0 : viewedPlayerMatches.length;
      const response = await fetch(`/api/players/${encodeURIComponent(viewedPlayer.id)}/matches?limit=5&offset=${offset}`, {
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      });
      if (!response.ok) throw new Error("Player matches could not be loaded.");
      const payload = await response.json() as { matches?: ProfileRecentMatch[]; total?: number; hasMore?: boolean };
      setViewedPlayerMatches((current) => reset ? payload.matches ?? [] : [...current, ...(payload.matches ?? [])]);
      setViewedPlayerMatchTotal(payload.total ?? 0);
      setViewedPlayerMatchesHasMore(Boolean(payload.hasMore));
    } catch {
      showNotice(t("playerProfileLoadFailed"));
    } finally {
      setViewedPlayerMatchesLoading(false);
    }
  }

  async function loadMyGames(showAll: boolean) {
    if (!window.Telegram?.WebApp.initData || myGamesLoading) return;
    setMyGamesLoading(true);
    try {
      const query = showAll ? "all=true" : "limit=5&offset=0";
      const response = await fetch(`/api/profile/matches?${query}`, {
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      });
      if (!response.ok) throw new Error("Games could not be loaded.");
      const payload = await response.json() as { matches?: ProfileRecentMatch[]; total?: number; hasMore?: boolean };
      setMyGames(payload.matches ?? []);
      setMyGamesTotal(payload.total ?? 0);
      setMyGamesHasMore(Boolean(payload.hasMore));
    } catch {
      showNotice(t("myGamesLoadFailed"));
    } finally {
      setMyGamesLoading(false);
    }
  }

  function openJournal() {
    setJournalOpen(true);
    setJournalSeen(true);
    localStorage.setItem(journalSeenKey, latestReleaseNoteId);
  }

  function updateScore(side: "playerA" | "playerB", amount: number) {
    if (!selectedMatchId) return;
    const status = matches.find((match) => match.id === selectedMatchId)?.status;
    if (status !== "playing" && status !== "completed") return;
    setMatches((current) => current.map((match) => match.id === selectedMatchId
      ? { ...match, [side]: { ...match[side], score: Math.max(0, match[side].score + amount) } }
      : match));
  }

  function setScore(side: "playerA" | "playerB", value: string) {
    if (!selectedMatchId || !/^\d{0,2}$/.test(value)) return;
    const status = matches.find((match) => match.id === selectedMatchId)?.status;
    if (status !== "playing" && status !== "completed") return;
    const score = value === "" ? 0 : Math.min(99, Number(value));
    setMatches((current) => current.map((match) => match.id === selectedMatchId
      ? { ...match, [side]: { ...match[side], score } }
      : match));
  }

  async function completeSelectedMatch() {
    const match = matches.find((item) => item.id === selectedMatchId);
    if (!match) return;
    if (match.playerA.score === match.playerB.score) {
      showNotice(t("tieNotAllowed"));
      return;
    }
    const correcting = match.status === "completed";
    let completionPayload: { corrected?: boolean; tournamentCompleted?: boolean; standings?: TournamentDetail["standings"]; players?: EloPlayer[]; tournamentRanking?: TournamentRankingPlayer[]; profileElo?: number } | undefined;
    if (window.Telegram?.WebApp.initData) {
      const response = await fetch(`/api/organizer/matches/${encodeURIComponent(match.id)}/result`, {
        method: "POST",
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
        body: JSON.stringify({ scoreA: match.playerA.score, scoreB: match.playerB.score }),
      });
      const payload = await response.json().catch(() => ({})) as (typeof completionPayload & { error?: string; code?: string });
      if (!response.ok) {
        showNotice(payload.code === "downstream_started" ? t("winnerCorrectionBlocked") : payload.code === "tournament_completed" ? t("completedTournamentCorrectionBlocked") : payload.error ?? t("resultRejected"));
        return;
      }
      completionPayload = payload;
      if (payload.players) setPlayers(payload.players);
      if (payload.tournamentRanking) setTournamentRanking(payload.tournamentRanking);
      if (payload.profileElo !== undefined) setProfileElo(payload.profileElo);
      if (tournament) {
        await loadTournament(tournament.id, true);
        await refreshNextMatch();
        showNotice(correcting
          ? language === "uk" ? `Результат матчу №${match.number} виправлено.` : `Match #${match.number} result corrected.`
          : language === "uk" ? `Матч №${match.number} завершено. Сітку оновлено.` : `Match #${match.number} completed. Bracket updated.`);
        return;
      }
    }
    const advancedMatches = applyMatchResult(matches, match.id);
    setMatches(advancedMatches);
    if (tournament) {
      const finalCompleted = match.winnerDestination.type === "placement" && match.winnerDestination.place === "1";
      const localStandings = finalCompleted && !completionPayload?.standings
        ? calculateTournamentStandings((tournament.entrants ?? []).map((entrant) => ({ id: entrant.playerId, name: entrant.name, country: entrant.country, city: entrant.city })), matchesForScoring(advancedMatches), tournament.playoffSize)
        : undefined;
      const updated: TournamentDetail = {
        ...tournament,
        status: finalCompleted || completionPayload?.tournamentCompleted ? "completed" : tournament.status,
        matches: advancedMatches,
        standings: completionPayload?.standings ?? localStandings ?? tournament.standings,
      };
      setTournament(updated);
      if (updated.status === "completed") setTournaments((current) => current.map((item) => item.id === updated.id ? tournamentSummary(updated) : item));
      writeLocalTournament(updated);
    }
    await refreshNextMatch();
    showNotice(correcting
      ? language === "uk" ? `Результат матчу №${match.number} виправлено.` : `Match #${match.number} result corrected.`
      : language === "uk" ? `Матч №${match.number} завершено. Сітку оновлено.` : `Match #${match.number} completed. Bracket updated.`);
  }

  async function callSelectedPlayers() {
    if (!selectedMatch || callingPlayers) return;
    setCallingPlayers(true);
    try {
      if (!window.Telegram?.WebApp.initData) {
        showNotice(t("playersCalled"));
        return;
      }
      const response = await fetch(`/api/organizer/matches/${encodeURIComponent(selectedMatch.id)}/call`, {
        method: "POST",
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      });
      const payload = await response.json().catch(() => ({})) as { sentCount?: number };
      if (!response.ok || !payload.sentCount) showNotice(t("playerCallFailed"));
      else if (payload.sentCount === 1) showNotice(t("playerCallPartial"));
      else showNotice(t("playersCalled"));
    } finally {
      setCallingPlayers(false);
    }
  }

  function openStartMatch(match: BracketMatch) {
    setSelectedMatchId(match.id);
    setStartMatchId(match.id);
    setTableNumberDraft(match.tableNumber ?? "");
  }

  async function startSelectedMatch() {
    const match = matches.find((candidate) => candidate.id === startMatchId);
    const tableNumber = tableNumberDraft.trim();
    if (!match || !tableNumber) {
      showNotice(t("tableRequired"));
      return;
    }
    setStartingMatch(true);
    try {
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/organizer/matches/${encodeURIComponent(match.id)}/start`, {
          method: "POST",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ tableNumber }),
        });
        if (!response.ok) {
          showNotice(t("tableRequired"));
          return;
        }
      }
      const updatedMatches = matches.map((candidate) => candidate.id === match.id ? { ...candidate, status: "playing" as const, tableNumber } : candidate);
      setMatches(updatedMatches);
      if (tournament) {
        const updatedTournament = { ...tournament, matches: updatedMatches };
        setTournament(updatedTournament);
        writeLocalTournament(updatedTournament);
      }
      setStartMatchId(undefined);
      setTableNumberDraft("");
      if (window.Telegram?.WebApp.initData && tournament) await loadTournament(tournament.id, true);
      await refreshNextMatch();
    } finally {
      setStartingMatch(false);
    }
  }

  async function generateBracket() {
    if (!tournament || !isOrganizer || registrationOpen || matches.length || tournament.status !== "upcoming") return;
    if ((tournament.entrants?.length ?? 0) < 2) {
      showNotice(t("bracketNeedsTwo"));
      return;
    }
    if ((tournament.entrants?.length ?? 0) > 64) {
      showNotice(t("bracketMaximum64"));
      return;
    }
    const playoffSize = selectAutomaticPlayoffSize(tournament.entrants?.length ?? 0);
    let generated: GeneratedBracket;
    if (window.Telegram?.WebApp.initData) {
      const response = await fetch(`/api/organizer/tournaments/${encodeURIComponent(tournament.id)}/bracket`, { method: "POST", headers: { authorization: `tma ${window.Telegram.WebApp.initData}` } });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        showNotice(language === "en" && payload.error ? payload.error : t("bracketGenerationFailed"));
        return;
      }
      generated = await response.json() as GeneratedBracket;
    } else {
      generated = generateRandomBracket(tournament.id, tournament.entrants ?? [], playoffSize);
    }
    const updated: TournamentDetail = { ...tournament, status: "in_progress", playoffSize, format: "Double elimination → single-elimination playoff", bracketSize: generated.bracketSize, rounds: generated.rounds, matches: generated.matches };
    setTournament(updated);
    setMatches(generated.matches);
    setTournaments((current) => current.map((item) => item.id === updated.id ? tournamentSummary(updated) : item));
    writeLocalTournament(updated);
    setSelectedMatchId(undefined);
    setOrganizerTab("bracket");
    await refreshNextMatch();
    showNotice(language === "uk" ? `Створено сітку на ${generated.bracketSize} гравців із випадковим жеребкуванням.` : `${generated.bracketSize}-player bracket generated with a randomized draw.`);
  }

  async function createTournament(draft: TournamentDraft) {
    const id = crypto.randomUUID();
    const detail: TournamentDetail = {
      id,
      name: draft.name.trim(),
      description: draft.description.trim(),
      date: draft.date,
      startsAt: warsawStartIso(draft.date, draft.time),
      registrationClosesAt: warsawStartIso(draft.date, draft.time),
      venue: "Złota Biła · Warsaw",
      discipline: draft.discipline,
      entrantCount: 0,
      fieldLimit: 64,
      playoffSize: 8,
      format: t("doubleElimination"),
      status: "upcoming",
      rounds: [],
      matches: [],
      standings: [],
      entrants: [],
      canOrganize: true,
      organizers: [`@${telegramUser?.username ?? "Alex_Mienko"}`],
    };
    if (window.Telegram?.WebApp.initData) {
      const response = await fetch("/api/organizer/tournaments", {
        method: "POST",
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
        body: JSON.stringify({ ...draft, id, startsAt: detail.startsAt }),
      });
      if (!response.ok) {
        showNotice(t("publishFailed"));
        throw new Error("Tournament creation failed");
      }
    }
    writeLocalTournament(detail);
    setTournaments((current) => [tournamentSummary(detail), ...current.filter((item) => item.id !== id)]);
    setTournament(detail);
    setMatches([]);
    setTournamentFilter("upcoming");
    setPage("tournaments");
    showNotice(language === "uk" ? `${detail.name} опубліковано, реєстрацію відкрито.` : `${detail.name} is published and registration is open.`);
  }

  async function removeTournament() {
    if (!tournament || !canCreateTournaments || tournamentDeleting) return;
    if (!window.confirm(t("deleteTournamentConfirm"))) return;
    setTournamentDeleting(true);
    try {
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/organizer/tournaments/${encodeURIComponent(tournament.id)}`, {
          method: "DELETE",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
        });
        const payload = await response.json().catch(() => ({})) as { players?: EloPlayer[]; tournamentRanking?: TournamentRankingPlayer[]; profileElo?: number; error?: string };
        if (!response.ok) {
          showNotice(payload.error ?? t("deleteTournamentFailed"));
          return;
        }
        if (payload.players) setPlayers(payload.players);
        if (payload.tournamentRanking) setTournamentRanking(payload.tournamentRanking);
        if (payload.profileElo !== undefined) setProfileElo(payload.profileElo);
      } else {
        deleteLocalTournament(tournament.id);
      }
      const deletedId = tournament.id;
      const remaining = tournaments.filter((item) => item.id !== deletedId);
      const next = remaining.find((item) => item.canOrganize && (item.status === "upcoming" || item.status === "in_progress"))
        ?? remaining.find((item) => item.canOrganize);
      setTournaments(remaining);
      setTournament(undefined);
      setMatches([]);
      setSelectedMatchId(undefined);
      if (next) await loadTournament(next.id);
      showNotice(t("tournamentDeleted"));
    } finally {
      setTournamentDeleting(false);
    }
  }

  async function signUp() {
    if (!tournament || !registrationOpen) return;
    let entrant: TournamentEntrant = {
      playerId: telegramUser?.username ? `telegram-${telegramUser.username.toLowerCase()}` : "preview-alex-mienko",
      name: displayName,
      country: "POL",
      city: "Warsaw",
      registeredAt: new Date().toISOString(),
      isCurrentUser: true,
    };
    if (tournament.entrants?.some(isCurrentEntrant)) return;
    if ((tournament.entrants?.length ?? 0) >= (tournament.fieldLimit ?? 30)) {
      showNotice(t("tournamentFull"));
      return;
    }
    if (window.Telegram?.WebApp.initData) {
      const response = await fetch(`/api/tournaments/${encodeURIComponent(tournament.id)}/register`, { method: "POST", headers: { authorization: `tma ${window.Telegram.WebApp.initData}` } });
      if (!response.ok) {
        showNotice(t("registrationFailed"));
        return;
      }
      const payload = await response.json() as { player?: { id: number; name: string } };
      if (payload.player) entrant = { ...entrant, playerId: String(payload.player.id), name: payload.player.name };
    }
    const updated = { ...tournament, entrantCount: tournament.entrantCount + 1, entrants: [...(tournament.entrants ?? []), entrant] };
    setTournament(updated);
    setTournaments((current) => current.map((item) => item.id === updated.id ? tournamentSummary(updated) : item));
    writeLocalTournament(updated);
    setTournamentTab("entrants");
    showNotice(language === "uk" ? `Вас зареєстровано на ${updated.name}.` : `You are registered for ${updated.name}.`);
  }

  async function cancelRegistration() {
    if (!tournament || !registrationOpen || !isSignedUp) return;
    if (window.Telegram?.WebApp.initData) {
      const response = await fetch(`/api/tournaments/${encodeURIComponent(tournament.id)}/register`, { method: "DELETE", headers: { authorization: `tma ${window.Telegram.WebApp.initData}` } });
      if (!response.ok) {
        showNotice(t("cancellationFailed"));
        return;
      }
    }
    const entrants = (tournament.entrants ?? []).filter((player) => !isCurrentEntrant(player));
    const updated = { ...tournament, entrantCount: entrants.length, entrants };
    setTournament(updated);
    setTournaments((current) => current.map((item) => item.id === updated.id ? tournamentSummary(updated) : item));
    writeLocalTournament(updated);
    showNotice(language === "uk" ? `Вашу реєстрацію на ${updated.name} скасовано.` : `Your registration for ${updated.name} was cancelled.`);
  }

  async function removeEntrant(entrant: TournamentEntrant) {
    if (!tournament || !isOrganizer || tournament.status !== "upcoming" || matches.length > 0) return;
    if (window.Telegram?.WebApp.initData) {
      const response = await fetch(`/api/organizer/tournaments/${encodeURIComponent(tournament.id)}/registrations/${encodeURIComponent(entrant.playerId)}`, { method: "DELETE", headers: { authorization: `tma ${window.Telegram.WebApp.initData}` } });
      if (!response.ok) {
        showNotice(language === "uk" ? `Не вдалося видалити ${entrant.name}.` : `${entrant.name} could not be removed.`);
        return;
      }
    }
    const entrants = (tournament.entrants ?? []).filter((player) => player.playerId !== entrant.playerId);
    const updated = { ...tournament, entrantCount: entrants.length, entrants };
    setTournament(updated);
    setTournaments((current) => current.map((item) => item.id === updated.id ? tournamentSummary(updated) : item));
    writeLocalTournament(updated);
    showNotice(language === "uk" ? `${entrant.name} видалено з турніру ${updated.name}.` : `${entrant.name} was removed from ${updated.name}.`);
  }

  async function addTournamentPlayer(player: EloPlayer) {
    if (!tournament || !isOrganizer || tournament.status !== "upcoming" || matches.length > 0 || tournamentPlayerAdding) return;
    setTournamentPlayerAdding(true);
    try {
      let entrant: TournamentEntrant = { playerId: player.id, name: player.name, registeredAt: new Date().toISOString() };
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/organizer/tournaments/${encodeURIComponent(tournament.id)}/registrations`, {
          method: "POST",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ playerId: player.id }),
        });
        const payload = await response.json().catch(() => ({})) as { player?: { id: number; name: string; city?: string }; error?: string };
        if (!response.ok || !payload.player) {
          showNotice(language === "en" && payload.error ? payload.error : t("tournamentPlayerAddFailed"));
          return;
        }
        entrant = { ...entrant, playerId: String(payload.player.id), name: payload.player.name, city: payload.player.city };
      }
      const entrants = [...(tournament.entrants ?? []).filter((item) => item.playerId !== entrant.playerId), entrant];
      const updated = { ...tournament, entrantCount: entrants.length, entrants };
      setTournament(updated);
      setTournaments((current) => current.map((item) => item.id === updated.id ? tournamentSummary(updated) : item));
      if (!window.Telegram?.WebApp.initData) writeLocalTournament(updated);
      setTournamentPlayerSearch("");
      showNotice(t("tournamentPlayerAdded"));
    } finally {
      setTournamentPlayerAdding(false);
    }
  }

  async function addOrganizer() {
    if (!tournament || (!tournament.canOrganize && !standalonePreview) || addingOrganizer) return;
    const username = organizerUsernameDraft.trim().replace(/^@/, "");
    if (!/^[A-Za-z0-9_]{5,32}$/.test(username)) {
      showNotice(t("organizerUsernameInvalid"));
      return;
    }
    setAddingOrganizer(true);
    try {
      let organizers = [...(tournament.organizers ?? [`@${organizerUsername}`]), `@${username}`];
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/organizer/tournaments/${encodeURIComponent(tournament.id)}/organizers`, {
          method: "POST",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ username }),
        });
        const payload = await response.json().catch(() => ({})) as { organizers?: string[]; error?: string };
        if (!response.ok) {
          showNotice(payload.error ?? t("organizerAddFailed"));
          return;
        }
        organizers = payload.organizers ?? organizers;
      }
      const updated = { ...tournament, organizers: [...new Set(organizers)] };
      setTournament(updated);
      writeLocalTournament(updated);
      setOrganizerUsernameDraft("");
      showNotice(language === "uk" ? `@${username} додано до адмінів цього турніру.` : `@${username} is now an admin for this tournament.`);
    } finally {
      setAddingOrganizer(false);
    }
  }

  async function saveRegistrationDeadline() {
    if (!tournament || matches.length > 0 || tournament.status !== "upcoming" || registrationDeadlineSaving) return;
    const [date, time] = registrationDeadlineDraft.split("T");
    if (!date || !time) {
      showNotice(t("registrationDeadlineInvalid"));
      return;
    }
    const registrationClosesAt = warsawStartIso(date, time);
    if (Date.parse(registrationClosesAt) <= Date.now()) {
      showNotice(t("registrationDeadlineInvalid"));
      return;
    }
    setRegistrationDeadlineSaving(true);
    try {
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/organizer/tournaments/${encodeURIComponent(tournament.id)}/registration-deadline`, {
          method: "PATCH",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ registrationClosesAt }),
        });
        const payload = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) {
          showNotice(payload.error ?? t("registrationDeadlineFailed"));
          return;
        }
      }
      const updated = { ...tournament, registrationClosesAt };
      setTournament(updated);
      setTournaments((current) => current.map((item) => item.id === updated.id ? tournamentSummary(updated) : item));
      writeLocalTournament(updated);
      setClock(Date.now());
      showNotice(language === "uk" ? `Реєстрацію продовжено до ${formatDateTime(registrationClosesAt, language)}.` : `Registration now closes ${formatDateTime(registrationClosesAt, language)}.`);
    } finally {
      setRegistrationDeadlineSaving(false);
    }
  }

  async function postChallenge() {
    if (!challengeDraft.gameDate || challengeDraft.startsAt >= challengeDraft.endsAt) {
      showNotice(t("challengeScheduleInvalid"));
      return;
    }
    setChallengeSaving(true);
    let successNotice = t("challengePosted");
    try {
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch("/api/challenges", {
          method: "POST",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify(challengeDraft),
        });
        const payload = await response.json().catch(() => ({})) as { challenges?: PlayerChallenge[]; players?: EloPlayer[]; profileElo?: number; directNotificationSent?: boolean; error?: string };
        if (!response.ok || !payload.challenges) {
          showNotice(language === "en" && payload.error ? payload.error : t("challengePostFailed"));
          return;
        }
        setChallenges(payload.challenges);
        if (payload.players) setPlayers(payload.players);
        if (payload.profileElo !== undefined) setProfileElo(payload.profileElo);
        if (challengeDraft.invitedPlayerId) successNotice = payload.directNotificationSent ? t("directChallengeSent") : t("directChallengeNotificationFailed");
      } else {
        const range = challengeDraft.gameType === "one_v_one"
          ? challengeEloRange(profileElo!, challengeDraft.minimumEloOffset, challengeDraft.maximumEloOffset)
          : {};
        const challenge: PlayerChallenge = {
          id: crypto.randomUUID(),
          gameType: challengeDraft.gameType,
          creatorId: "preview-player",
          creatorName: displayName,
          creatorElo: profileElo!,
          gameDate: challengeDraft.gameDate,
          startsAt: challengeDraft.startsAt,
          endsAt: challengeDraft.endsAt,
          notes: challengeDraft.notes.trim() || undefined,
          ...range,
          joinedPlayers: 1,
          maxPlayers: challengeCapacity(challengeDraft.gameType),
          status: "open",
          isCreator: true,
          hasJoined: false,
          isEligible: true,
          invitedPlayerId: selectedChallengePlayer?.id,
          invitedPlayerName: selectedChallengePlayer?.name,
          matches: [],
        };
        const next = [...challenges, challenge];
        setChallenges(next);
        writeLocalChallenges(next);
      }
      setChallengeFormOpen(false);
      setChallengeView("mine");
      setChallengePlayerSearch("");
      setChallengeDraft((draft) => ({ ...draft, invitedPlayerId: "", notes: "" }));
      showNotice(successNotice);
    } finally {
      setChallengeSaving(false);
    }
  }

  async function acceptPlayerChallenge(challenge: PlayerChallenge) {
    if (!window.Telegram?.WebApp.initData) {
      showNotice(t("challengePreviewJoinUnavailable"));
      return;
    }
    setChallengeSaving(true);
    try {
      const response = await fetch(`/api/challenges/${encodeURIComponent(challenge.id)}/accept`, {
        method: "POST",
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
        body: JSON.stringify({ shareTelegram: challengeContacts[challenge.id] === true }),
      });
      const payload = await response.json().catch(() => ({})) as { challenges?: PlayerChallenge[]; creatorTelegramUsername?: string; notificationSent?: boolean; error?: string };
      if (!response.ok || !payload.challenges) {
        showNotice(language === "en" && payload.error ? payload.error : t("challengeAcceptFailed"));
        return;
      }
      setChallenges(payload.challenges);
      setChallengeView("mine");
      showNotice(payload.creatorTelegramUsername
        ? `${t("challengeAccepted")} ${t("challengerContact")}: ${payload.creatorTelegramUsername}`
        : payload.notificationSent ? t("challengeAcceptedNotified") : t("challengeAccepted"));
    } finally {
      setChallengeSaving(false);
    }
  }

  async function textOpenTableHost(challenge: PlayerChallenge) {
    if (!window.Telegram?.WebApp.initData) {
      showNotice(t("challengePreviewJoinUnavailable"));
      return;
    }
    setChallengeSaving(true);
    try {
      const response = await fetch(`/api/challenges/${encodeURIComponent(challenge.id)}/contact`, {
        method: "POST",
        headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
      });
      const payload = await response.json().catch(() => ({})) as { telegramUsername?: string; error?: string };
      if (!response.ok || !payload.telegramUsername) {
        showNotice(language === "en" && payload.error ? payload.error : t("openTableContactFailed"));
        return;
      }
      const url = `https://t.me/${payload.telegramUsername.replace(/^@/, "")}`;
      if (window.Telegram.WebApp.openTelegramLink) window.Telegram.WebApp.openTelegramLink(url);
      else window.open(url, "_blank", "noopener,noreferrer");
    } finally {
      setChallengeSaving(false);
    }
  }

  async function cancelPlayerChallenge(challenge: PlayerChallenge) {
    setChallengeSaving(true);
    try {
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/challenges/${encodeURIComponent(challenge.id)}`, {
          method: "DELETE",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
        });
        const payload = await response.json().catch(() => ({})) as { challenges?: PlayerChallenge[]; players?: EloPlayer[]; profileElo?: number; error?: string };
        if (!response.ok || !payload.challenges) {
          showNotice(language === "en" && payload.error ? payload.error : t("challengeCancelFailed"));
          return;
        }
        setChallenges(payload.challenges);
        if (payload.players) setPlayers(payload.players);
        if (payload.profileElo !== undefined) setProfileElo(payload.profileElo);
      } else {
        const next = challenges.filter((item) => item.id !== challenge.id);
        setChallenges(next);
        writeLocalChallenges(next);
      }
      showNotice(t("challengeCancelled"));
    } finally {
      setChallengeSaving(false);
    }
  }

  function openChallengeTimeEditor(challenge: PlayerChallenge) {
    setChallengeTimeEditingId(challenge.id);
    setChallengeTimeDraft({ startsAt: challenge.startsAt, endsAt: challenge.endsAt });
  }

  function closeChallengeTimeEditor() {
    setChallengeTimeEditingId(undefined);
    setChallengeTimeDraft({ startsAt: "", endsAt: "" });
  }

  async function saveChallengeTime(challenge: PlayerChallenge) {
    if (!isValidChallengeTimeWindow(challengeTimeDraft.startsAt, challengeTimeDraft.endsAt)) {
      showNotice(t("challengeTimeInvalid"));
      return;
    }
    setChallengeTimeSaving(true);
    try {
      let communityMessageUpdated: boolean | undefined;
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/organizer/challenges/${encodeURIComponent(challenge.id)}/time`, {
          method: "PATCH",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify(challengeTimeDraft),
        });
        const payload = await response.json().catch(() => ({})) as { challenges?: PlayerChallenge[]; communityMessageUpdated?: boolean; error?: string };
        if (!response.ok || !payload.challenges) {
          showNotice(language === "en" && payload.error ? payload.error : t("challengeTimeChangeFailed"));
          return;
        }
        setChallenges(payload.challenges);
        communityMessageUpdated = payload.communityMessageUpdated;
      } else {
        const next = challenges.map((item) => item.id === challenge.id ? { ...item, ...challengeTimeDraft } : item);
        setChallenges(next);
        writeLocalChallenges(next);
      }
      closeChallengeTimeEditor();
      showNotice(communityMessageUpdated === false ? t("challengeTimeChangedTelegramFailed") : t("challengeTimeChanged"));
    } finally {
      setChallengeTimeSaving(false);
    }
  }

  function openChallengeScore(challenge: PlayerChallenge, match?: ChallengeRecordedMatch) {
    setChallengeScoreOpenId(challenge.id);
    setChallengeMatchEditingId(match?.id);
    setChallengeScoreDraft({
      scoreA: match ? String(match.scoreA) : "",
      scoreB: match ? String(match.scoreB) : "",
    });
  }

  function closeChallengeScoreEditor() {
    setChallengeScoreOpenId(undefined);
    setChallengeMatchEditingId(undefined);
    setChallengeScoreDraft({ scoreA: "", scoreB: "" });
  }

  async function saveChallengeScore(challenge: PlayerChallenge) {
    const scoreA = Number(challengeScoreDraft.scoreA);
    const scoreB = Number(challengeScoreDraft.scoreB);
    if (!challengeScoreDraft.scoreA.trim() || !challengeScoreDraft.scoreB.trim() || !isValidChallengeScore(scoreA, scoreB)) {
      showNotice(t("challengeScoreInvalid"));
      return;
    }
    setChallengeSaving(true);
    try {
      if (window.Telegram?.WebApp.initData) {
        const editing = challengeMatchEditingId !== undefined;
        const response = await fetch(editing
          ? `/api/challenge-matches/${encodeURIComponent(challengeMatchEditingId)}`
          : `/api/challenges/${encodeURIComponent(challenge.id)}/matches`, {
          method: editing ? "PATCH" : "POST",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ scoreA, scoreB }),
        });
        const payload = await response.json().catch(() => ({})) as { challenges?: PlayerChallenge[]; players?: EloPlayer[]; profileElo?: number; error?: string };
        if (!response.ok || !payload.challenges) {
          showNotice(language === "en" && payload.error ? payload.error : t("challengeScoreFailed"));
          return;
        }
        setChallenges(payload.challenges);
        if (payload.players) setPlayers(payload.players);
        if (payload.profileElo !== undefined) setProfileElo(payload.profileElo);
      } else {
        const now = new Date().toISOString();
        const next = challenges.map((item) => {
          if (item.id !== challenge.id) return item;
          const matches = challengeMatchEditingId
            ? item.matches.map((match) => match.id === challengeMatchEditingId ? { ...match, scoreA, scoreB } : match)
            : [...item.matches, {
              id: crypto.randomUUID(),
              playerAId: item.creatorId,
              playerAName: item.creatorName,
              playerBId: "preview-opponent",
              playerBName: item.opponentName ?? t("opponent"),
              scoreA,
              scoreB,
              submittedByCurrentUser: true,
              playedAt: now,
            }];
          return { ...item, matches };
        });
        setChallenges(next);
        writeLocalChallenges(next);
      }
      closeChallengeScoreEditor();
      showNotice(challengeMatchEditingId ? t("challengeScoreCorrected") : t("challengeScoreRecorded"));
    } finally {
      setChallengeSaving(false);
    }
  }

  async function closePlayerChallenge(challenge: PlayerChallenge) {
    setChallengeSaving(true);
    try {
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/challenges/${encodeURIComponent(challenge.id)}/close`, {
          method: "POST",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}` },
        });
        const payload = await response.json().catch(() => ({})) as { challenges?: PlayerChallenge[]; error?: string };
        if (!response.ok || !payload.challenges) {
          showNotice(language === "en" && payload.error ? payload.error : t("challengeCloseFailed"));
          return;
        }
        setChallenges(payload.challenges);
      } else {
        const next = challenges.map((item) => item.id === challenge.id ? { ...item, closedAt: new Date().toISOString() } : item);
        setChallenges(next);
        writeLocalChallenges(next);
      }
      closeChallengeScoreEditor();
      showNotice(t("challengeClosed"));
    } finally {
      setChallengeSaving(false);
    }
  }

  async function completeOnboarding() {
    const firstName = onboardingFirstName.trim().replace(/\s+/g, " ");
    const lastName = onboardingLastName.trim().replace(/\s+/g, " ");
    const nextName = `${firstName} ${lastName}`;
    if (!firstName || !lastName || firstName.length > 40 || lastName.length > 40) {
      showNotice(t("fullNameRequired"));
      return;
    }
    setProfileSaving(true);
    try {
      const startingElo = startingEloForLevel(onboardingLevel);
      let playerId = "preview-player";
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch("/api/profile", {
          method: "PATCH",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ firstName, lastName, level: onboardingLevel }),
        });
        const payload = await response.json().catch(() => ({})) as { id?: string; level?: PlayerLevel; elo?: number; error?: string };
        if (!response.ok || !payload.level || payload.elo === undefined) {
          showNotice(language === "en" && payload.error ? payload.error : t("profileSetupFailed"));
          return;
        }
        playerId = payload.id ?? playerId;
      } else {
        localStorage.setItem(previewDisplayNameKey, nextName);
        localStorage.setItem(previewPlayerProfileKey, JSON.stringify({ level: onboardingLevel, elo: startingElo }));
      }
      setDisplayName(nextName);
      setDisplayNameDraft(nextName);
      setProfileLevel(onboardingLevel);
      setProfileElo(startingElo);
      setPlayers((current) => rankEloPlayers([
        ...current.filter((player) => !player.isCurrentUser),
        { id: playerId, rank: 0, name: nextName, level: onboardingLevel, elo: startingElo, isCurrentUser: true },
      ]));
    } finally {
      setProfileSaving(false);
    }
  }

  async function saveDisplayName() {
    const nextName = displayNameDraft.trim().replace(/\s+/g, " ");
    const renamedPlayerId = tournament?.entrants?.find(isCurrentEntrant)?.playerId ?? currentEntrantId;
    if (nextName.length < 2 || nextName.length > 80) {
      showNotice(t("nameLength"));
      return;
    }
    setProfileSaving(true);
    try {
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch("/api/profile", {
          method: "PATCH",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ displayName: nextName }),
        });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({})) as { error?: string };
          showNotice(language === "en" && payload.error ? payload.error : t("nameSaveFailed"));
          return;
        }
      } else {
        localStorage.setItem(previewDisplayNameKey, nextName);
        const saved = readLocalTournaments();
        for (const detail of Object.values(saved)) {
          if (!detail.entrants?.some(isCurrentEntrant)) continue;
          writeLocalTournament({
            ...detail,
            entrants: detail.entrants.map((entrant) => isCurrentEntrant(entrant) ? { ...entrant, name: nextName } : entrant),
            matches: detail.matches.map((match) => ({
              ...match,
              playerA: match.playerA.id === renamedPlayerId ? { ...match.playerA, name: nextName } : match.playerA,
              playerB: match.playerB.id === renamedPlayerId ? { ...match.playerB, name: nextName } : match.playerB,
            })),
          });
        }
      }
      setDisplayName(nextName);
      setDisplayNameDraft(nextName);
      setPlayers((current) => rankEloPlayers(current.map((player) => player.isCurrentUser ? { ...player, name: nextName } : player)));
      if (tournament?.entrants?.some(isCurrentEntrant)) {
        setTournament({ ...tournament, entrants: tournament.entrants.map((entrant) => isCurrentEntrant(entrant) ? { ...entrant, name: nextName } : entrant) });
      }
      setMatches((current) => current.map((match) => ({
        ...match,
        playerA: match.playerA.id === renamedPlayerId ? { ...match.playerA, name: nextName } : match.playerA,
        playerB: match.playerB.id === renamedPlayerId ? { ...match.playerB, name: nextName } : match.playerB,
      })));
      showNotice(language === "uk" ? `Ваше ім’я для турнірів змінено на ${nextName}.` : `Your tournament name is now ${nextName}.`);
    } finally {
      setProfileSaving(false);
    }
  }

  function selectAdminPlayer(player: EloPlayer) {
    const [firstName = "", ...surnameParts] = player.name.trim().split(/\s+/);
    setAdminSelectedPlayerId(player.id);
    setAdminPlayerDraft({ firstName, lastName: surnameParts.join(" "), level: player.level, elo: String(player.elo) });
    setAdminPlayerSearch(player.name);
  }

  async function saveAdminPlayer() {
    if (!adminSelectedPlayer) return;
    const firstName = adminPlayerDraft.firstName.trim().replace(/\s+/g, " ");
    const lastName = adminPlayerDraft.lastName.trim().replace(/\s+/g, " ");
    const elo = Number(adminPlayerDraft.elo);
    if (!firstName || !lastName || firstName.length > 40 || lastName.length > 40) {
      showNotice(t("fullNameRequired"));
      return;
    }
    if (!Number.isInteger(elo) || elo < 0 || elo > 4000) {
      showNotice(t("adminPlayerEloInvalid"));
      return;
    }
    setAdminPlayerSaving(true);
    try {
      let updatedPlayer: EloPlayer = { ...adminSelectedPlayer, name: `${firstName} ${lastName}`, level: adminPlayerDraft.level, elo };
      if (window.Telegram?.WebApp.initData) {
        const response = await fetch(`/api/organizer/players/${encodeURIComponent(adminSelectedPlayer.id)}`, {
          method: "PATCH",
          headers: { authorization: `tma ${window.Telegram.WebApp.initData}`, "content-type": "application/json" },
          body: JSON.stringify({ firstName, lastName, level: adminPlayerDraft.level, elo }),
        });
        const payload = await response.json().catch(() => ({})) as { player?: EloPlayer; players?: EloPlayer[]; error?: string };
        if (!response.ok || !payload.player || !payload.players) {
          showNotice(language === "en" && payload.error ? payload.error : t("adminPlayerUpdateFailed"));
          return;
        }
        updatedPlayer = payload.player;
        setPlayers(payload.players);
      } else {
        setPlayers((current) => rankEloPlayers(current.map((player) => player.id === updatedPlayer.id ? updatedPlayer : player)));
      }
      setTournamentRanking((current) => current.map((player) => player.id === updatedPlayer.id ? { ...player, name: updatedPlayer.name } : player));
      setTournament((current) => current ? { ...current, entrants: current.entrants?.map((entrant) => entrant.playerId === updatedPlayer.id ? { ...entrant, name: updatedPlayer.name } : entrant) } : current);
      setMatches((current) => current.map((match) => ({
        ...match,
        playerA: match.playerA.id === updatedPlayer.id ? { ...match.playerA, name: updatedPlayer.name } : match.playerA,
        playerB: match.playerB.id === updatedPlayer.id ? { ...match.playerB, name: updatedPlayer.name } : match.playerB,
      })));
      if (updatedPlayer.isCurrentUser) {
        setDisplayName(updatedPlayer.name);
        setDisplayNameDraft(updatedPlayer.name);
        setProfileLevel(updatedPlayer.level);
        setProfileElo(updatedPlayer.elo);
      }
      setAdminSelectedPlayerId(updatedPlayer.id);
      setAdminPlayerSearch(updatedPlayer.name);
      setAdminPlayerDraft({ firstName, lastName, level: updatedPlayer.level, elo: String(updatedPlayer.elo) });
      showNotice(t("adminPlayerUpdated"));
    } finally {
      setAdminPlayerSaving(false);
    }
  }

  const playerNameEditor = <form className="player-name-editor" onSubmit={(event) => { event.preventDefault(); void saveDisplayName(); }}>
    <div><small>{t("tournamentPlayerName")}</small><strong>{t("nameUsedInBrackets")}</strong><p>{t("rankingSpellingHint")}</p></div>
    <label><span>{t("displayName")}</span><input required minLength={2} maxLength={80} value={displayNameDraft} onChange={(event) => setDisplayNameDraft(event.target.value)} /></label>
    <button className="primary-button" disabled={profileSaving || displayNameDraft.trim() === displayName}>{profileSaving ? t("saving") : t("saveName")}</button>
  </form>;

  const scoreEditor = selectedMatch && (editableMatches.some((match) => match.id === selectedMatch.id) || completedMatches.some((match) => match.id === selectedMatch.id))
    ? <div className="score-editor"><div className="score-editor-head"><span><small>{selectedMatch.status === "completed" ? t("correctFinishedMatch") : t("editResult")}</small><strong>{t("match")} #{selectedMatch.number} · {selectedMatch.roundName}</strong></span><em>{selectedMatch.status}{selectedMatch.tableNumber ? ` · ${t("table")} ${selectedMatch.tableNumber}` : ""}</em></div>{(["playerA", "playerB"] as const).map((side) => <div className={`score-player ${tournament?.discipline === "free_continuation" ? "direct-score" : ""}`} key={side}><span><strong>{selectedMatch[side].name}</strong><small>{side === "playerA" ? t("playerA") : t("playerB")}</small></span>{tournament?.discipline === "free_continuation" ? <input className="score-number-input" type="number" inputMode="numeric" min="0" max="99" step="1" value={selectedMatch[side].score} disabled={selectedMatch.status !== "playing" && selectedMatch.status !== "completed"} aria-label={`${t("scoreValue")} · ${selectedMatch[side].name}`} onFocus={(event) => event.currentTarget.select()} onKeyDown={(event) => { if (["e", "E", "+", "-", ".", ","].includes(event.key)) event.preventDefault(); }} onChange={(event) => setScore(side, event.currentTarget.value)} /> : <><button disabled={selectedMatch.status !== "playing" && selectedMatch.status !== "completed"} onClick={() => updateScore(side, -1)}>−</button><b>{selectedMatch[side].score}</b><button disabled={selectedMatch.status !== "playing" && selectedMatch.status !== "completed"} onClick={() => updateScore(side, 1)}>+</button></>}</div>)}{selectedMatch.status === "playing" ? <div className="score-actions"><button className="secondary-button" disabled={callingPlayers} onClick={() => void callSelectedPlayers()}><Icon name="bell" /> {callingPlayers ? t("callingPlayers") : t("callPlayers")}</button><button className="primary-button" onClick={() => void completeSelectedMatch()}>{t("completeMatch")}</button></div> : selectedMatch.status === "completed" ? <button className="primary-button score-start-button" onClick={() => void completeSelectedMatch()}>{t("saveCorrection")}</button> : <button className="primary-button score-start-button" onClick={() => openStartMatch(selectedMatch)}>{t("startMatch")}</button>}</div>
    : undefined;

  const organizerMatchList = (items: BracketMatch[]) => items.length > 0
    ? <div className="organizer-match-list">{items.map((match) => <div className="organizer-match-item" key={match.id}><button className={`organizer-match-row ${match.id === selectedMatchId ? "active" : ""}`} onClick={() => setSelectedMatchId(match.id)}><b>#{match.number}</b><span><strong>{match.playerA.name} · {match.playerB.name}</strong><small>{match.roundName} · {t("table").toLowerCase()} {match.tableNumber ?? "—"}</small></span><em>{match.playerA.score}:{match.playerB.score}</em></button>{match.id === selectedMatchId && scoreEditor}</div>)}</div>
    : <div className="score-group-empty">{t("noMatchesInSection")}</div>;

  const challengeScorePanel = (challenge: PlayerChallenge) => {
    const recordedMatches = challenge.matches ?? [];
    const mayScore = challenge.gameType === "one_v_one"
      && challenge.status === "full"
      && challenge.joinedPlayers === 2
      && (challenge.isCreator || challenge.hasJoined || challenge.canManage);
    const scoreEditorOpen = challengeScoreOpenId === challenge.id;
    return <div className="challenge-score-panel">
      {recordedMatches.length > 0 && <div className="challenge-match-history">
        <div className="challenge-match-history-title"><strong>{t("recordedMatches")}</strong><span>{recordedMatches.length}</span></div>
        {recordedMatches.map((match, index) => <article key={match.id}>
          <span><small>{t("match")} {index + 1} · {formatDateTime(match.playedAt, language)}</small><strong>{match.playerAName} <b>{match.scoreA}:{match.scoreB}</b> {match.playerBName}</strong>{match.eloDeltaA !== undefined && match.eloDeltaB !== undefined && <div className="challenge-elo-change"><small>{t("eloChange")}</small><span><b className={match.eloDeltaA >= 0 ? "positive" : "negative"}>{match.playerAName} {match.eloDeltaA > 0 ? "+" : ""}{match.eloDeltaA}</b><b className={match.eloDeltaB >= 0 ? "positive" : "negative"}>{match.playerBName} {match.eloDeltaB > 0 ? "+" : ""}{match.eloDeltaB}</b></span></div>}{match.submittedByCurrentUser && <em>{t("submittedByYou")}</em>}</span>
          {challenge.canManage && <button type="button" onClick={() => openChallengeScore(challenge, match)}>{t("editScore")}</button>}
        </article>)}
      </div>}
      {mayScore && challenge.closedAt && <div className="challenge-closed-state">✓ {t("challengeClosedStatus")}</div>}
      {mayScore && !challenge.closedAt && scoreEditorOpen && <form className="challenge-score-form" onSubmit={(event) => { event.preventDefault(); void saveChallengeScore(challenge); }}>
        <p>{t("challengeScoreHint")} <span>{t("eloUpdatesAfterMatch")}</span></p>
        <div>{([
          { key: "scoreA", name: challenge.creatorName },
          { key: "scoreB", name: challenge.opponentName ?? t("opponent") },
        ] as const).map((player) => <label key={player.key}><span>{player.name}</span><input required type="number" inputMode="numeric" min="0" max="999" step="1" value={challengeScoreDraft[player.key]} onChange={(event) => setChallengeScoreDraft((current) => ({ ...current, [player.key]: event.target.value }))} onKeyDown={(event) => { if (["e", "E", "+", "-", ".", ","].includes(event.key)) event.preventDefault(); }} /></label>)}</div>
        <div className="challenge-score-actions"><button type="button" className="secondary-button challenge-score-cancel-button" disabled={challengeSaving} onClick={closeChallengeScoreEditor}>{t("cancel")}</button><button className="primary-button" disabled={challengeSaving}>{challengeMatchEditingId ? t("saveScoreCorrection") : t("saveMatch")}</button></div>
      </form>}
      {mayScore && !challenge.closedAt && !scoreEditorOpen && <div className="challenge-session-actions">
        <button type="button" className="primary-button" disabled={challengeSaving} onClick={() => openChallengeScore(challenge)}>{recordedMatches.length ? t("addAnotherMatch") : t("addMatch")}</button>
        {recordedMatches.length > 0 && <button type="button" className="secondary-button challenge-close-button" disabled={challengeSaving} onClick={() => void closePlayerChallenge(challenge)}>{t("closeChallenge")}</button>}
      </div>}
    </div>;
  };

  const organizerChallengeList = (items: PlayerChallenge[]) => items.length > 0
    ? <div className="challenge-list">{items.map((challenge) => <article className="challenge-card organizer-challenge-card" key={challenge.id}>
      <header><span><small>{t(challenge.gameType)}</small><strong>{challenge.creatorName}{challenge.opponentName ? ` · ${challenge.opponentName}` : ""}</strong></span><b>{challenge.joinedPlayers}/{challenge.maxPlayers}</b></header>
      {challengeTimeEditingId === challenge.id ? <form className="challenge-time-editor" onSubmit={(event) => { event.preventDefault(); void saveChallengeTime(challenge); }}>
        <strong>{formatDate(challenge.gameDate, language)}</strong>
        <div><label><span>{t("availableFrom")}</span><input required type="time" value={challengeTimeDraft.startsAt} onChange={(event) => setChallengeTimeDraft((draft) => ({ ...draft, startsAt: event.target.value }))} /></label><label><span>{t("availableUntil")}</span><input required type="time" value={challengeTimeDraft.endsAt} onChange={(event) => setChallengeTimeDraft((draft) => ({ ...draft, endsAt: event.target.value }))} /></label></div>
        <div className="challenge-time-actions"><button type="button" disabled={challengeTimeSaving} onClick={closeChallengeTimeEditor}>{t("cancel")}</button><button className="primary-button" disabled={challengeTimeSaving}>{challengeTimeSaving ? t("saving") : t("saveChallengeTime")}</button></div>
      </form> : <><div className="challenge-schedule"><strong>{formatDate(challenge.gameDate, language)}</strong><span>{challenge.startsAt}–{challenge.endsAt}</span></div>{!challenge.closedAt && challenge.status !== "abandoned" && <button type="button" className="challenge-time-edit-button" disabled={challengeTimeSaving} onClick={() => openChallengeTimeEditor(challenge)}>{t("changeChallengeTime")}</button>}</>}
      {challenge.notes && <div className="challenge-notes"><small>{t("notes")}</small><p>{challenge.notes}</p></div>}
      <div className="challenge-tags"><span>{challenge.invitedPlayerName ? `${t("invitedPlayer")}: ${challenge.invitedPlayerName}` : challenge.gameType === "one_v_one" ? `${challenge.minElo}–${challenge.maxElo} Elo` : t("unrated")}</span>{challenge.status === "abandoned" ? <span>{t("abandoned")}</span> : challenge.closedAt ? <span>{t("closed")}</span> : challenge.status === "full" && <span>{t("full")}</span>}</div>
      {challengeScorePanel({ ...challenge, canManage: true })}
      {!challenge.closedAt && challenge.status !== "abandoned" && <button className="challenge-cancel" disabled={challengeSaving} onClick={() => void cancelPlayerChallenge(challenge)}>{t("cancelChallenge")}</button>}
    </article>)}</div>
    : <div className="organizer-empty"><span>◇</span><strong>{t("noChallengesToManage")}</strong></div>;

  if (!initialDataLoaded) return <div className="onboarding-shell loading-profile"><span className="brand-mark"><img src={bespinLogo} alt="" /></span><strong>Bespin</strong><p>{t("loadingProfile")}</p></div>;

  if (!profileLevel || profileElo === null) return <div className="onboarding-shell">
    <div className="onboarding-actions"><button className="onboarding-language" onClick={() => setLanguage(language === "en" ? "uk" : "en")}>{language === "en" ? "UA" : "EN"}</button><button className="icon-button theme-toggle" aria-label={t(theme === "dark" ? "switchToLight" : "switchToDark")} title={t(theme === "dark" ? "switchToLight" : "switchToDark")} onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}><Icon name={theme === "dark" ? "sun" : "moon"} /></button></div>
    <section className="onboarding-card">
      <div className="onboarding-brand"><span className="brand-mark"><img src={bespinLogo} alt="" /></span><div><strong>Bespin</strong><small>{t("createPlayerProfile")}</small></div></div>
      <div className="onboarding-copy"><h1>{t("welcomeToBespin")}</h1><p>{t("onboardingIntro")}</p></div>
      <form onSubmit={(event) => { event.preventDefault(); void completeOnboarding(); }}>
        <div className="onboarding-name-fields"><label><span>{t("firstName")}</span><input autoFocus required maxLength={40} autoComplete="given-name" value={onboardingFirstName} onChange={(event) => setOnboardingFirstName(event.target.value)} /></label><label><span>{t("surname")}</span><input required maxLength={40} autoComplete="family-name" value={onboardingLastName} onChange={(event) => setOnboardingLastName(event.target.value)} /></label></div>
        <fieldset><legend>{t("yourLevel")}</legend><div className="level-options">{(["beginner", "amateur", "pro"] as const).map((level) => <label className={onboardingLevel === level ? "selected" : ""} key={level}><input type="radio" name="level" value={level} checked={onboardingLevel === level} onChange={() => setOnboardingLevel(level)} /><span><strong>{t(level)}</strong><small>{startingEloForLevel(level)} Elo</small></span></label>)}</div></fieldset>
        <div className="starting-elo"><small>{t("startingElo")}</small><strong>{startingEloForLevel(onboardingLevel)}</strong></div>
        <button className="primary-button" disabled={profileSaving}>{profileSaving ? t("saving") : t("createProfile")}</button>
      </form>
    </section>
    {notice && <div className="toast">{notice}</div>}
  </div>;

  return <div className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => { setAppMode("player"); setPage("home"); }} aria-label={`Bespin · ${t("home")}`}><span className="brand-mark"><img src={bespinLogo} alt="" /></span><span><strong>Bespin</strong><small>{t("productNote")}</small></span></button>
      <div className="top-actions"><button className="language" onClick={() => setLanguage(language === "en" ? "uk" : "en")}>{language === "en" ? "UA" : "EN"}</button><button className="icon-button theme-toggle" aria-label={t(theme === "dark" ? "switchToLight" : "switchToDark")} title={t(theme === "dark" ? "switchToLight" : "switchToDark")} onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}><Icon name={theme === "dark" ? "sun" : "moon"} /></button><button className="icon-button" aria-label={t("notifications")} aria-expanded={journalOpen} onClick={openJournal}><Icon name="bell" />{!journalSeen && <i />}</button></div>
    </header>
    {isOrganizer && <div className="app-mode-switch" role="tablist" aria-label={t("viewMode")}><button className={!organizerMode ? "active" : ""} onClick={() => { setAppMode("player"); if (page === "admin" || page === "create") setPage("home"); }}>{t("playerMode")}</button><button className={organizerMode ? "active" : ""} onClick={() => void openOrganizer()}>{t("organizerMode")}</button></div>}
    {journalOpen && <div className="journal-backdrop" onClick={() => setJournalOpen(false)}>
      <section className="update-journal" role="dialog" aria-modal="true" aria-labelledby="update-journal-title" onClick={(event) => event.stopPropagation()}>
        <header><div><small>{t("notifications")}</small><h2 id="update-journal-title">{t("updateJournal")}</h2><p>{t("updateJournalIntro")}</p></div><button onClick={() => setJournalOpen(false)} aria-label={t("close")}>×</button></header>
        <div className="update-journal-list">{releaseNotes.map((entry, index) => <article key={entry.id}>
          <div><time dateTime={entry.date}>{formatDate(entry.date, language)}</time>{index === 0 && <span>{t("newUpdate")}</span>}</div>
          <h3>{entry.title[language]}</h3>
          <p>{entry.description[language]}</p>
        </article>)}</div>
      </section>
    </div>}
    <main>
      {page !== "home" && <div className="page-heading"><button className="back-button" onClick={goBack}>←</button><h1>{title}</h1></div>}

      {page === "home" && <>
        <section className="hero-copy home-hero"><p>{t("greeting")}, {displayName}</p><h1>{t("whatWouldYouLikeToDo")}</h1><span>{profileElo} Elo · {t(profileLevel)}</span></section>
        <section className="home-menu" aria-label={t("mainMenu")}>
          {([
            { page: "find_game", icon: "find_game", label: t("find_game"), description: t("findGameHint") },
            { page: "my_games", icon: "my_games", label: t("my_games"), description: t("myGamesHint") },
            { page: "players", icon: "players", label: t("players"), description: t("playersHint") },
            { page: "tournaments", icon: "tournaments", label: t("tournamentMenu"), description: t("tournamentMenuHint") },
            { page: "profile", icon: "profile", label: t("profile"), description: t("profileMenuHint") },
          ] as Array<{ page: Page; icon: string; label: string; description: string }>).map((item) => <button key={item.page} onClick={() => { if (item.page === "profile") setAppMode("player"); setPage(item.page); }}><i><Icon name={item.icon} /></i><span><strong>{item.label}</strong><small>{item.description}</small></span><Icon name="arrow" /></button>)}
        </section>
      </>}

      {page === "my_games" && <section className="page-content my-games-page">
        <div className="my-games-summary"><span><Icon name="my_games" /></span><div><small>{t("gameHistory")}</small><strong>{myGamesTotal} {t("matches")}</strong><p>{t("myGamesIntro")}</p></div></div>
        {myGames.length > 0 ? <div className="profile-match-list my-games-list">{myGames.map((match) => <article key={`${match.source}-${match.id}`}>
          <span className={`profile-match-result ${match.won ? "win" : "loss"}`}>{t(match.won ? "win" : "loss")}</span>
          <span className="profile-match-main"><small>{formatDateTime(match.playedAt, language)} · {match.source === "tournament" ? match.competitionName : t("personalGame")}</small><strong>{displayName} <b>{match.playerScore}:{match.opponentScore}</b> {match.opponentName}</strong>{match.discipline && <em>{disciplineName(language, match.discipline)}</em>}</span>
          {match.eloDelta !== undefined && <b className={`profile-match-elo ${match.eloDelta >= 0 ? "positive" : "negative"}`}>{match.eloDelta > 0 ? "+" : ""}{match.eloDelta}</b>}
        </article>)}</div> : !myGamesLoading && <div className="organizer-empty my-games-empty"><span>○</span><strong>{t("noRecentMatches")}</strong><p>{t("myGamesEmptyHint")}</p></div>}
        {myGamesLoading && myGames.length === 0 && <div className="my-games-loading">{t("loading")}</div>}
        {myGamesHasMore && <button type="button" className="primary-button my-games-show-all" disabled={myGamesLoading} onClick={() => void loadMyGames(true)}>{t(myGamesLoading ? "loadingMore" : "showAll")}</button>}
      </section>}

      {page === "find_game" && <section className="page-content challenges-page">
        <div className="challenge-hero"><div><small>{t("findPlayersToPlay")}</small><h2>{t("challengeBoard")}</h2><p>{t("challengeBoardHint")}</p></div><button className="primary-button" onClick={() => setChallengeFormOpen((open) => !open)}>{challengeFormOpen ? t("close") : `+ ${t("postChallenge")}`}</button></div>
        {challengeFormOpen && <form className="challenge-form" onSubmit={(event) => { event.preventDefault(); void postChallenge(); }}>
          <fieldset><legend>{t("gameType")}</legend><div className="challenge-type-options">{(["one_v_one", "two_v_two", "open_table"] as const).map((gameType) => <button type="button" data-game-type={gameType} className={challengeDraft.gameType === gameType ? "selected" : ""} key={gameType} onClick={() => { setChallengeDraft((draft) => ({ ...draft, gameType, invitedPlayerId: gameType === "one_v_one" ? draft.invitedPlayerId : "" })); if (gameType !== "one_v_one") setChallengePlayerSearch(""); }}><strong>{t(gameType)}</strong><small>{gameType === "one_v_one" ? t("ratedEloMatch") : gameType === "two_v_two" ? t("socialTeamMatch") : t("openTableHint")}</small></button>)}</div></fieldset>
          <label><span>{t("date")}</span><input required type="date" min={new Date().toISOString().slice(0, 10)} value={challengeDraft.gameDate} onChange={(event) => setChallengeDraft((draft) => ({ ...draft, gameDate: event.target.value }))} /></label>
          <label><span>{t("availableFrom")}</span><input required type="time" value={challengeDraft.startsAt} onChange={(event) => setChallengeDraft((draft) => ({ ...draft, startsAt: event.target.value }))} /></label>
          <label><span>{t("availableUntil")}</span><input required type="time" value={challengeDraft.endsAt} onChange={(event) => setChallengeDraft((draft) => ({ ...draft, endsAt: event.target.value }))} /></label>
          <label className="challenge-notes-field"><span>{t("challengeNotesOptional")}</span><textarea maxLength={500} rows={4} value={challengeDraft.notes} onChange={(event) => setChallengeDraft((draft) => ({ ...draft, notes: event.target.value }))} placeholder={t("challengeNotesPlaceholder")} /><small>{challengeDraft.notes.length}/500</small></label>
          {challengeDraft.gameType === "one_v_one" && <fieldset className="direct-invite-field"><legend>{t("specificOpponent")}</legend>{selectedChallengePlayer ? <div className="selected-challenge-player"><i>{initials(selectedChallengePlayer.name)}</i><span><strong>{selectedChallengePlayer.name}</strong><small>{selectedChallengePlayer.elo} Elo · {t(selectedChallengePlayer.level)}</small></span><button type="button" aria-label={t("removeSpecificOpponent")} onClick={() => { setChallengeDraft((draft) => ({ ...draft, invitedPlayerId: "" })); setChallengePlayerSearch(""); }}>×</button></div> : <><label className="challenge-player-search"><span>⌕</span><input type="search" value={challengePlayerSearch} onChange={(event) => setChallengePlayerSearch(event.target.value)} placeholder={t("searchSpecificOpponent")} /></label>{challengePlayerSearch.trim() && <div className="challenge-player-results">{challengePlayerResults.length > 0 ? challengePlayerResults.map((player) => <button type="button" key={player.id} onClick={() => { setChallengeDraft((draft) => ({ ...draft, invitedPlayerId: player.id })); setChallengePlayerSearch(""); }}><i>{initials(player.name)}</i><span><strong>{player.name}</strong><small>{player.elo} Elo · {t(player.level)}</small></span></button>) : <p>{t("noPlayersFound")}</p>}</div>}</>}<p>{t("specificOpponentHint")}</p></fieldset>}
          {challengeDraft.gameType === "one_v_one" ? !selectedChallengePlayer && <fieldset className="elo-range-field"><legend>{t("opponentEloRange")}</legend><div className="elo-range-value"><strong>{Math.max(0, profileElo + challengeDraft.minimumEloOffset)}</strong><span>{t("to")}</span><strong>{Math.min(4000, profileElo + challengeDraft.maximumEloOffset)}</strong></div><label><span>{challengeDraft.minimumEloOffset}</span><input type="range" min={-Math.ceil(profileElo / 50) * 50} max="0" step="50" value={challengeDraft.minimumEloOffset} onChange={(event) => setChallengeDraft((draft) => ({ ...draft, minimumEloOffset: Number(event.target.value) }))} /></label><label><span>+{challengeDraft.maximumEloOffset}</span><input type="range" min="0" max={Math.ceil((4000 - profileElo) / 50) * 50} step="50" value={challengeDraft.maximumEloOffset} onChange={(event) => setChallengeDraft((draft) => ({ ...draft, maximumEloOffset: Number(event.target.value) }))} /></label><p>{t("eloRangeLimitHint")}</p></fieldset> : <div className="unrated-format-note"><strong>{t("unratedSocialGame")}</strong><p>{t("unratedSocialGameHint")}</p></div>}
          {requiresHostApproval(challengeDraft.gameType) ? <div className="open-table-contact-note"><strong>{t("openTableApproval")}</strong><p>{t("openTableApprovalHint")} <b>@{telegramUser?.username ?? organizerUsername}</b></p></div> : <label className={`contact-consent ${telegramUser?.username ? "" : "disabled"}`}><input type="checkbox" disabled={!telegramUser?.username} checked={challengeDraft.shareTelegram} onChange={(event) => setChallengeDraft((draft) => ({ ...draft, shareTelegram: event.target.checked }))} /><span><strong>{t("shareTelegramWithJoiners")}</strong><small>{telegramUser?.username ? t("shareTelegramCreatorHint") : t("telegramUsernameRequired")}</small></span></label>}
          <button className="primary-button" disabled={challengeSaving}>{challengeSaving ? t("posting") : t("postChallenge")}</button>
        </form>}
        <div className="segmented challenge-tabs"><button className={challengeView === "available" ? "active" : ""} onClick={() => setChallengeView("available")}>{t("availableChallenges")}</button><button className={challengeView === "mine" ? "active" : ""} onClick={() => setChallengeView("mine")}>{t("myChallenges")}</button></div>
        {visibleChallenges.length > 0 ? <div className="challenge-list">{visibleChallenges.map((challenge) => <article className="challenge-card" key={challenge.id}>
          <header><span><small>{t(challenge.gameType)}</small><strong>{challenge.creatorName}</strong></span><b>{challenge.joinedPlayers}/{challenge.maxPlayers}</b></header>
          <div className="challenge-schedule"><strong>{formatDate(challenge.gameDate, language)}</strong><span>{challenge.startsAt}–{challenge.endsAt}</span></div>
          {challenge.notes && <div className="challenge-notes"><small>{t("notes")}</small><p>{challenge.notes}</p></div>}
          <div className="challenge-tags"><span>{challenge.invitedPlayerName ? `${t("invitedPlayer")}: ${challenge.invitedPlayerName}` : challenge.gameType === "one_v_one" ? `${challenge.minElo}–${challenge.maxElo} Elo` : t("unrated")}</span><span>{challenge.creatorElo} Elo</span>{challenge.status === "abandoned" ? <span>{t("abandoned")}</span> : challenge.closedAt ? <span>{t("closed")}</span> : challenge.status === "full" && <span>{t("full")}</span>}</div>
          {challenge.creatorTelegramUsername && !requiresHostApproval(challenge.gameType) && <a className="challenge-contact" href={`https://t.me/${challenge.creatorTelegramUsername.replace(/^@/, "")}`} target="_blank" rel="noreferrer">{t("challengerContact")}: {challenge.creatorTelegramUsername}</a>}
          {challenge.isCreator ? (challenge.matches.length === 0 && !challenge.closedAt && challenge.status !== "abandoned" && <button className="challenge-cancel" disabled={challengeSaving} onClick={() => void cancelPlayerChallenge(challenge)}>{t("cancelChallenge")}</button>) : requiresHostApproval(challenge.gameType) ? (!challenge.closedAt && challenge.status !== "abandoned" && <button className="primary-button" disabled={challengeSaving} onClick={() => void textOpenTableHost(challenge)}>{t("textHostOrOrganizer")}</button>) : challenge.hasJoined ? <div className="challenge-joined">✓ {t("joinedChallenge")}</div> : challenge.status !== "abandoned" && <><label className={`contact-consent compact ${telegramUser?.username ? "" : "disabled"}`}><input type="checkbox" disabled={!telegramUser?.username} checked={challengeContacts[challenge.id] === true} onChange={(event) => setChallengeContacts((current) => ({ ...current, [challenge.id]: event.target.checked }))} /><span><strong>{t("shareMyTelegram")}</strong><small>{telegramUser?.username ? t("shareTelegramJoinerHint") : t("telegramUsernameRequired")}</small></span></label><button className="primary-button" disabled={challengeSaving || !challenge.isEligible || challenge.status === "full"} onClick={() => void acceptPlayerChallenge(challenge)}>{!challenge.isEligible ? t("eloOutsideRange") : challenge.status === "full" ? t("full") : t("acceptChallenge")}</button></>}
          {challengeScorePanel(challenge)}
        </article>)}</div> : <div className="organizer-empty challenge-empty"><span>◇</span><strong>{challengeView === "available" ? t("noAvailableChallenges") : t("noMyChallenges")}</strong><p>{challengeView === "available" ? t("postFirstChallenge") : t("myChallengesHint")}</p></div>}
      </section>}

      {page === "tournaments" && <section className="page-content">
        <div className="season-banner"><small>{t("importedHistory")}</small><strong>{tournamentCountLabel(tournaments.length, language)} · 2026</strong></div>
        <div className="segmented"><button className={tournamentFilter === "upcoming" ? "active" : ""} onClick={() => setTournamentFilter("upcoming")}>{t("upcoming")}</button><button className={tournamentFilter === "completed" ? "active" : ""} onClick={() => setTournamentFilter("completed")}>{t("completed")}</button><button className={tournamentFilter === "all" ? "active" : ""} onClick={() => setTournamentFilter("all")}>{t("all")}</button></div>
        {filteredTournaments.length > 0 ? <div className="stack-list">{filteredTournaments.map((item) => <button className="list-card" key={item.id} onClick={() => { void loadTournament(item.id); setPage("bracket"); }}><span className="date-tile"><strong>{new Date(`${item.date}T12:00:00`).getDate()}</strong><small>{calendarPart(item.date, language, "month")}</small></span><span className="list-main"><strong>{item.name} · #{item.id}</strong><small>{localizeVenue(item.venue, language)}</small><em>{playerCountLabel(item.entrants, language)} · {nodeCountLabel(item.matchCount, language)}</em></span><Icon name="arrow" /></button>)}</div> : <div className="organizer-empty"><span>○</span><strong>{t("noUpcomingTournaments")}</strong><p>{t("upcomingTournamentsHint")}</p></div>}
      </section>}

      {page === "bracket" && <section className="page-content bracket-page">
        <div className="event-meta"><span>{tournament?.status === "completed" ? t("completed") : tournament?.status === "in_progress" ? t("inProgress") : registrationOpen ? t("registrationOpen") : t("registrationClosed")}</span><p>{tournament ? `${formatDate(tournament.date, language)} · ${localizeVenue(tournament.venue, language)}` : t("loading")}</p><strong>{tournament ? (matches.length ? `${t("doubleElimination")} → ${t("playoff")}` : t("doubleElimination")) : ""}</strong></div>
        {tournament?.status === "upcoming" && <div className={`registration-action ${registrationOpen ? "" : "closed"}`}><div><small>{tournament.entrantCount} {t("registeredUnit")}</small><strong>{registrationOpen ? (isSignedUp ? t("playerListConfirmed") : t("registrationIsOpen")) : t("registrationClosedAtStart")}</strong></div><button disabled={!registrationOpen} className={isSignedUp ? "cancel-registration-button" : "primary-button"} onClick={() => void (isSignedUp ? cancelRegistration() : signUp())}>{registrationOpen ? (isSignedUp ? t("cancelSignup") : t("signUp")) : t("closed")}</button></div>}
        <div className="segmented tournament-tabs">
          <button className={tournamentTab === "bracket" ? "active" : ""} onClick={() => setTournamentTab("bracket")}>{t("bracket")}</button>
          <button className={tournamentTab === "entrants" ? "active" : ""} onClick={() => setTournamentTab("entrants")}>{t("entrants")} ({tournament?.entrantCount ?? 0})</button>
          <button className={tournamentTab === "details" ? "active" : ""} onClick={() => setTournamentTab("details")}>{t("details")}</button>
        </div>
        {tournamentTab === "bracket" && <>
          <div className="bracket-intro"><p>{t("bracketPlayerGuide")}<br />{t("bracketDestinationGuide")}</p><div className="bracket-legend"><span><i />{t("bracketWinner")}</span><span><i />{t("bracketLoser")}</span></div></div>
          {matches.length ? <BracketCanvas matches={matches} selectedId={selectedMatchId} language={language} onSelect={(match) => void openBracketHeadToHead(match)} /> : <div className="bracket-empty"><span>◇</span><strong>{t("bracketNotGenerated")}</strong><p>{t("bracketNotGeneratedHint")}</p></div>}
        </>}
        {tournamentTab === "entrants" && <div className="tournament-panel standings-list">
          {tournament?.status !== "completed" ? <>{(tournament?.entrants ?? []).map((player, index) => <article key={player.playerId}><b>{index + 1}</b><i>{initials(player.name)}</i><span><strong>{player.name}</strong><small>{[player.country, player.city ? localizeVenue(player.city, language) : undefined].filter(Boolean).join(" · ")}</small></span><em>{t("registered")}</em></article>)}{(tournament?.entrants?.length ?? 0) === 0 && <div className="list-empty"><strong>{t("noPlayersYet")}</strong><p>{t("firstToSignUp")}</p></div>}</> : tournament?.standings.map((player) => <article key={player.playerId}><b>{player.place}</b><i>{initials(player.name)}</i><span><strong>{player.name}</strong><small>{[player.country, player.city ? localizeVenue(player.city, language) : undefined].filter(Boolean).join(" · ")}</small></span><em>{player.points} {t("pointsShort")}</em></article>)}
        </div>}
        {tournamentTab === "details" && tournament && <div className="tournament-panel detail-grid">
          {tournament.description && <article className="detail-description"><small>{t("description")}</small><strong>{tournament.description}</strong></article>}<article><small>{t("tournamentStart")}</small><strong>{tournament.startsAt ? formatDateTime(tournament.startsAt, language) : formatDate(tournament.date, language)}</strong></article><article><small>{t("registrationDeadline")}</small><strong>{formatDateTime(tournament.registrationClosesAt ?? tournament.startsAt ?? `${tournament.date}T00:00:00`, language)}</strong></article><article><small>{t("venue")}</small><strong>{localizeVenue(tournament.venue, language)}</strong></article><article><small>{t("discipline")}</small><strong>{disciplineName(language, tournament.discipline ?? "combined")}</strong></article><article><small>{t("formatLabel")}</small><strong>{matches.length ? `${t("doubleElimination")} → ${t("playoff")}` : t("doubleElimination")}</strong></article><article><small>{t("players")}</small><strong>{tournament.entrantCount} {t("registeredUnit")}</strong></article><article><small>{t("bracketSize")}</small><strong>{tournament.bracketSize ? playerCountLabel(tournament.bracketSize, language) : t("chosenAfterRegistration")}</strong></article><article><small>{t("status")}</small><strong>{tournament.status === "completed" ? t("completed") : tournament.status === "in_progress" ? t("inProgress") : registrationOpen ? t("registrationOpen") : t("registrationClosed")}</strong></article>
        </div>}
      </section>}

      {page === "create" && organizerMode && canCreateTournaments && <CreateTournamentPage language={language} onCreate={createTournament} />}

      {page === "players" && <section className="page-content players-page">
        <div className="players-summary">
          <small>{playersView === "elo" ? t("eloRating") : playersView === "tournament" ? t("tournamentRanking") : t("headToHead")}</small>
          <strong>{playersView === "head_to_head" ? `${headToHeadStats.total} ${t("matches")}` : playerCountLabel(playersView === "elo" ? players.length : tournamentRanking.length, language)}</strong>
          <p>{t(playersView === "elo" ? "playersSortedByElo" : playersView === "tournament" ? "playersSortedByTournamentPoints" : "headToHeadIntro")}</p>
        </div>
        <div className="segmented players-ranking-switch">
          <button className={playersView === "elo" ? "active" : ""} onClick={() => setPlayersView("elo")}>{t("eloRating")}</button>
          <button className={playersView === "tournament" ? "active" : ""} onClick={() => setPlayersView("tournament")}>{t("tournamentRanking")}</button>
          <button className={playersView === "head_to_head" ? "active" : ""} onClick={() => setPlayersView("head_to_head")}>{t("headToHead")}</button>
        </div>
        {playersView !== "head_to_head" && <label className="search-box"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("searchPlayers")} /></label>}
        {playersView === "elo" ? (playerRows.length > 0 ? <div className="ranking-table elo-table"><div className="ranking-head"><span>{t("rank")}</span><span>{t("player")}</span><span>{t("level")}</span><span>Elo</span></div>{playerRows.map((player) => <button type="button" className={`ranking-row ${player.isCurrentUser ? "current-player" : ""}`} key={player.id} onClick={() => openPlayerProfile(player)}><strong>{player.rank}</strong><span><i>{initials(player.name)}</i>{player.name}</span><small>{t(player.level)}</small><b>{player.elo}</b></button>)}</div> : <div className="organizer-empty players-empty"><span>○</span><strong>{search ? t("noPlayersFound") : t("noPlayersYet")}</strong><p>{search ? t("tryDifferentSearch") : t("playerBaseStartsHere")}</p></div>) : playersView === "tournament" ? (tournamentRankingRows.length > 0 ? <div className="ranking-table tournament-ranking-table"><div className="ranking-head"><span>{t("rank")}</span><span>{t("player")}</span><span>{t("events")}</span><span>{t("points")}</span></div>{tournamentRankingRows.map((player) => <button type="button" className={`ranking-row ${player.isCurrentUser ? "current-player" : ""}`} key={player.id} onClick={() => { const profile = players.find((candidate) => candidate.id === player.id); if (profile) openPlayerProfile(profile); }}><strong>{player.rank}</strong><span><i>{initials(player.name)}</i>{player.name}</span><small>{player.events}</small><b>{player.points}</b></button>)}</div> : <div className="organizer-empty players-empty"><span>○</span><strong>{search ? t("noPlayersFound") : t("noTournamentRankingYet")}</strong><p>{search ? t("tryDifferentSearch") : t("tournamentRankingStartsAfterCompletion")}</p></div>) : <div className="head-to-head-page">
          <div className="head-to-head-selectors">
            <label><span>{t("playerOne")}</span><select value={headToHeadPlayerAId} onChange={(event) => setHeadToHeadPlayerAId(event.target.value)}><option value="">{t("choosePlayer")}</option>{players.map((player) => <option key={player.id} value={player.id} disabled={player.id === headToHeadPlayerBId}>{player.name} · {player.elo} Elo</option>)}</select></label>
            <b>VS</b>
            <label><span>{t("playerTwo")}</span><select value={headToHeadPlayerBId} onChange={(event) => setHeadToHeadPlayerBId(event.target.value)}><option value="">{t("chooseOpponent")}</option>{players.map((player) => <option key={player.id} value={player.id} disabled={player.id === headToHeadPlayerAId}>{player.name} · {player.elo} Elo</option>)}</select></label>
          </div>
          {headToHeadLoading ? <div className="head-to-head-loading">{t("loading")}</div> : !headToHeadPlayerA || !headToHeadPlayerB ? <div className="head-to-head-empty"><span>↔</span><strong>{t("chooseOpponent")}</strong><p>{t("chooseOpponentHint")}</p></div> : headToHeadPlayerA.id === headToHeadPlayerB.id ? <div className="head-to-head-empty"><span>↔</span><strong>{t("chooseDifferentPlayers")}</strong></div> : headToHeadStats.total === 0 ? <div className="head-to-head-empty"><span>0:0</span><strong>{t("noHeadToHeadMatches")}</strong><p>{t("noHeadToHeadMatchesHint")}</p></div> : <>
            <div className="head-to-head-scoreboard">
              <article><i>{initials(headToHeadPlayerA.name)}</i><strong>{headToHeadPlayerA.name}</strong><b>{headToHeadStats.playerAWins}</b><small>{headToHeadStats.playerAPercentage}% {t("wins")} · {headToHeadPlayerA.elo} Elo</small></article>
              <div><strong>{headToHeadStats.total}</strong><small>{t("matchesPlayed")}</small></div>
              <article><i>{initials(headToHeadPlayerB.name)}</i><strong>{headToHeadPlayerB.name}</strong><b>{headToHeadStats.playerBWins}</b><small>{headToHeadStats.playerBPercentage}% {t("wins")} · {headToHeadPlayerB.elo} Elo</small></article>
            </div>
            <div className="head-to-head-balance"><i style={{ width: `${headToHeadStats.playerAPercentage}%` }} /><b style={{ width: `${headToHeadStats.playerBPercentage}%` }} /></div>
            <div className="section-title head-to-head-section-title"><h2>{t("byDiscipline")}</h2></div>
            <div className="head-to-head-disciplines">{headToHeadStats.disciplines.map((stat) => <article key={stat.discipline}><span><strong>{headToHeadDisciplineLabel(stat.discipline)}</strong><small>{stat.matches} {t("matches")}</small></span><b>{stat.playerAWins}:{stat.playerBWins}</b><em>{Math.round((stat.playerAWins / stat.matches) * 100)}% · {Math.round((stat.playerBWins / stat.matches) * 100)}%</em></article>)}</div>
            <div className="section-title head-to-head-section-title"><h2>{t("matchHistory")}</h2></div>
            <div className="head-to-head-history">{headToHeadStats.matches.map((match) => <article key={match.id}>
              <div><strong>{match.source === "challenge" ? t("personalGame") : match.tournamentName}</strong><small>{formatHistoricalMatchDate(match.date, language)} · {headToHeadDisciplineLabel(match.discipline)}</small></div>
              <p><span className={match.winnerName === match.playerAName ? "winner" : ""}>{match.playerAName}</span><b>{match.scoreA}:{match.scoreB}</b><span className={match.winnerName === match.playerBName ? "winner" : ""}>{match.playerBName}</span></p>
              {match.eloDeltaA !== undefined && match.eloDeltaB !== undefined && <em className="head-to-head-elo-change">{t("eloChange")}: {match.playerAName} {match.eloDeltaA > 0 ? "+" : ""}{match.eloDeltaA} · {match.playerBName} {match.eloDeltaB > 0 ? "+" : ""}{match.eloDeltaB}</em>}
            </article>)}</div>
          </>}
        </div>}
      </section>}

      {page === "player_profile" && viewedPlayer && <section className="page-content profile-page public-player-profile">
        <div className="profile-card"><i>{initials(viewedPlayer.name)}</i><div><small>{t("playerProfile")}</small><h2>{viewedPlayer.name}</h2><p>{t(viewedPlayer.level)} · {viewedPlayer.elo} Elo</p></div></div>
        <div className="profile-stats"><div><small>Elo</small><strong>{viewedPlayer.elo}</strong></div><div><small>{t("level")}</small><strong>{t(viewedPlayer.level)}</strong></div><div><small>{t("matches")}</small><strong>{viewedPlayerMatchTotal}</strong></div></div>
        <div className="section-title profile-section-title"><h2>{t("recentMatches")}</h2></div>
        {viewedPlayerMatches.length > 0 ? <div className="profile-match-list">{viewedPlayerMatches.map((match) => <article key={`${match.source}-${match.id}`}>
          <span className={`profile-match-result ${match.won ? "win" : "loss"}`}>{t(match.won ? "win" : "loss")}</span>
          <span className="profile-match-main"><small>{formatDateTime(match.playedAt, language)} · {match.source === "tournament" ? match.competitionName : t("personalGame")}</small><strong>{viewedPlayer.name} <b>{match.playerScore}:{match.opponentScore}</b> {match.opponentName}</strong>{match.discipline && <em>{disciplineName(language, match.discipline)}</em>}</span>
          {match.eloDelta !== undefined && <b className={`profile-match-elo ${match.eloDelta >= 0 ? "positive" : "negative"}`}>{match.eloDelta > 0 ? "+" : ""}{match.eloDelta}</b>}
        </article>)}</div> : !viewedPlayerMatchesLoading && <div className="organizer-empty"><span>○</span><strong>{t("noRecentMatches")}</strong><p>{t("noRecentMatchesHint")}</p></div>}
        {viewedPlayerMatchesLoading && viewedPlayerMatches.length === 0 && <div className="my-games-loading">{t("loading")}</div>}
        {viewedPlayerMatchesHasMore && <button type="button" className="primary-button profile-load-more" disabled={viewedPlayerMatchesLoading} onClick={() => void loadViewedPlayerMatches()}>{t(viewedPlayerMatchesLoading ? "loadingMore" : "loadMore")}</button>}
      </section>}

      {page === "profile" && !organizerMode && <section className="page-content profile-page">
        <div className="profile-card"><i>{initials(displayName)}</i><div><small>{t("playerProfile")}</small><h2>{displayName}</h2><p>{telegramUser?.username ? `@${telegramUser.username}` : t("telegramIdentityPending")}</p></div></div>
        {playerNameEditor}
        {!telegramUser?.username && <p className="profile-telegram-help">{t("telegramUsernameProfileHint")}</p>}
        <div className="profile-stats"><div><small>Elo</small><strong>{profileElo}</strong></div><div><small>{t("level")}</small><strong>{t(profileLevel)}</strong></div><div><small>{t("matches")}</small><strong>{profileMatchTotal}</strong></div></div>
        <div className="section-title profile-section-title"><h2>{t("recentMatches")}</h2></div>
        {profileMatches.length > 0 ? <div className="profile-match-list">{profileMatches.map((match) => <article key={`${match.source}-${match.id}`}>
          <span className={`profile-match-result ${match.won ? "win" : "loss"}`}>{t(match.won ? "win" : "loss")}</span>
          <span className="profile-match-main"><small>{formatDateTime(match.playedAt, language)} · {match.source === "tournament" ? match.competitionName : t("find_game")}</small><strong>{displayName} <b>{match.playerScore}:{match.opponentScore}</b> {match.opponentName}</strong>{match.discipline && <em>{disciplineName(language, match.discipline)}</em>}</span>
          {match.eloDelta !== undefined && <b className={`profile-match-elo ${match.eloDelta >= 0 ? "positive" : "negative"}`}>{match.eloDelta > 0 ? "+" : ""}{match.eloDelta}</b>}
        </article>)}</div> : !profileMatchesLoading && <div className="organizer-empty"><span>○</span><strong>{t("noRecentMatches")}</strong><p>{t("noRecentMatchesHint")}</p></div>}
        {profileMatchesHasMore && <button type="button" className="primary-button profile-load-more" disabled={profileMatchesLoading} onClick={() => void loadProfileMatches()}>{t(profileMatchesLoading ? "loadingMore" : "loadMore")}</button>}
      </section>}

      {page === "admin" && organizerMode && <section className="page-content">
        {organizerSection === "home" && <>
          <div className="access-banner"><div><small>{t("restrictedWorkspace")}</small><strong>@{telegramUser?.username ?? "Alex_Mienko"}</strong><span>{t("serverVerification")}</span></div><b>{t("verified").toUpperCase()}</b></div>
          <section className="hero-copy admin-home-hero"><p>{t("adminDashboard")}</p><h1>{t("adminWhatManage")}</h1><span>{t("adminDashboardHint")}</span></section>
          <section className="home-menu admin-home-menu" aria-label={t("adminDashboard")}>{canCreateTournaments && <button onClick={() => setOrganizerSection("challenges")}><i><Icon name="find_game" /></i><span><strong>{t("challengeManagement")}</strong><small>{t("adminChallengesMenuHint")}</small></span><Icon name="arrow" /></button>}<button onClick={() => setOrganizerSection("tournaments")}><i><Icon name="tournaments" /></i><span><strong>{t("tournamentManagement")}</strong><small>{t("adminTournamentsMenuHint")}</small></span><Icon name="arrow" /></button>{canCreateTournaments && <button onClick={() => setOrganizerSection("players")}><i><Icon name="players" /></i><span><strong>{t("playerAdministration")}</strong><small>{t("adminPlayersMenuHint")}</small></span><Icon name="arrow" /></button>}</section>
        </>}
        {organizerSection === "players" && canCreateTournaments && <section className="admin-player-editor">
          <div className="section-title"><div><small>{t("playerAdministration")}</small><h2>{t("editPlayer")}</h2></div><span className="counter">{players.length}</span></div>
          <p>{t("editPlayerHint")}</p>
          <label className="admin-player-search"><span>{t("searchPlayers")}</span><div><i>⌕</i><input type="search" value={adminPlayerSearch} onChange={(event) => { setAdminPlayerSearch(event.target.value); if (event.target.value !== adminSelectedPlayer?.name) setAdminSelectedPlayerId(""); }} placeholder={t("searchPlayerToEdit")} /></div></label>
          {adminPlayerSearch.trim() && adminPlayerSearch !== adminSelectedPlayer?.name && <div className="admin-player-results">{adminPlayerResults.length > 0 ? adminPlayerResults.map((player) => <button type="button" key={player.id} onClick={() => selectAdminPlayer(player)}><i>{initials(player.name)}</i><span><strong>{player.name}</strong><small>{t(player.level)} · {player.elo} Elo</small></span><b>→</b></button>) : <p>{t("noPlayersFound")}</p>}</div>}
          {adminSelectedPlayer && <form onSubmit={(event) => { event.preventDefault(); void saveAdminPlayer(); }}>
            <div className="admin-player-selected"><i>{initials(adminSelectedPlayer.name)}</i><span><small>{t("selectedPlayer")}</small><strong>{adminSelectedPlayer.name}</strong></span></div>
            <div className="admin-player-name-fields"><label><span>{t("firstName")}</span><input required maxLength={40} value={adminPlayerDraft.firstName} onChange={(event) => setAdminPlayerDraft((draft) => ({ ...draft, firstName: event.target.value }))} /></label><label><span>{t("surname")}</span><input required maxLength={40} value={adminPlayerDraft.lastName} onChange={(event) => setAdminPlayerDraft((draft) => ({ ...draft, lastName: event.target.value }))} /></label></div>
            <div className="admin-player-rating-fields"><label><span>{t("level")}</span><select value={adminPlayerDraft.level} onChange={(event) => setAdminPlayerDraft((draft) => ({ ...draft, level: event.target.value as PlayerLevel }))}>{(["beginner", "amateur", "pro"] as const).map((level) => <option value={level} key={level}>{t(level)}</option>)}</select></label><label><span>Elo</span><input required type="number" inputMode="numeric" min="0" max="4000" step="1" value={adminPlayerDraft.elo} onChange={(event) => setAdminPlayerDraft((draft) => ({ ...draft, elo: event.target.value }))} /></label></div>
            <button className="primary-button" disabled={adminPlayerSaving}>{adminPlayerSaving ? t("saving") : t("savePlayerChanges")}</button>
          </form>}
        </section>}
        {organizerSection === "challenges" && canCreateTournaments && <section className="organizer-challenge-panel">
          <div className="section-title"><div><small>{t("find_game")}</small><h2>{t("challengeManagement")}</h2></div><span className="counter">{challenges.length}</span></div>
          <p>{t("organizerChallengesHint")}</p>
          <div className="admin-challenge-section-title"><strong>{t("activeChallenges")}</strong><span>{activeOrganizerChallenges.length}</span></div>
          {organizerChallengeList(activeOrganizerChallenges)}
          {finishedOrganizerChallenges.length > 0 && <button type="button" className="admin-show-finished" onClick={() => setOrganizerShowFinishedChallenges((shown) => !shown)}>{t(organizerShowFinishedChallenges ? "hideFinished" : "showFinished")} ({finishedOrganizerChallenges.length})</button>}
          {organizerShowFinishedChallenges && finishedOrganizerChallenges.length > 0 && <div className="admin-finished-challenges"><div className="admin-challenge-section-title"><strong>{t("finishedChallenges")}</strong><span>{finishedOrganizerChallenges.length}</span></div>{organizerChallengeList(finishedOrganizerChallenges)}</div>}
        </section>}
        {organizerSection === "tournaments" && <><label className="organizer-tournament-selector"><span>{t("tournamentToManage")}</span>{manageableTournaments.length > 0 ? <select value={manageableTournaments.some((item) => item.id === tournament?.id) ? tournament?.id : ""} onChange={(event) => void loadTournament(event.target.value)}><option value="" disabled>{t("selectTournament")}</option>{manageableTournaments.map((item) => <option value={item.id} key={item.id}>{item.name} · {item.status === "completed" ? t("completed") : item.status === "in_progress" ? t("inProgress") : registrationIsOpen(item, clock) ? t("registrationOpen") : t("registrationClosed")}</option>)}</select> : <strong>{t("noManageableTournaments")}</strong>}</label>
        {organizerHasTournament && <div className="organizer-hero"><Icon name="trophy" /><div><small>{tournament?.name} · #{tournament?.id}</small><h2>{t("matchControl")}</h2></div></div>}
        {organizerHasTournament && canCreateTournaments && <button type="button" className="tournament-delete-button" disabled={tournamentDeleting} onClick={() => void removeTournament()}>{t(tournamentDeleting ? "deletingTournament" : "deleteTournament")}</button>}
        {canCreateTournaments && <button className="create-tournament-button" onClick={() => setPage("create")}><span>＋</span><div><strong>{t("createTournament")}</strong><small>{t("publishAndOpenRegistration")}</small></div><em>→</em></button>}
        {!organizerHasTournament && <div className="organizer-empty"><span>＋</span><strong>{t("noActiveTournament")}</strong><p>{t("selectOrCreateTournament")}</p></div>}
        {organizerHasTournament && tournament?.status === "upcoming" && matches.length === 0 && <form className="registration-deadline-editor" onSubmit={(event) => { event.preventDefault(); void saveRegistrationDeadline(); }}><div><small>{t("registrationDeadline")}</small><strong>{t("registrationDeadlineHint")}</strong></div><div><input type="datetime-local" required value={registrationDeadlineDraft} onChange={(event) => setRegistrationDeadlineDraft(event.target.value)} /><button className="primary-button" disabled={registrationDeadlineSaving}>{registrationDeadlineSaving ? t("saving") : t("changeDeadline")}</button></div></form>}
        {organizerHasTournament && tournament?.status === "upcoming" && matches.length === 0 && <div className={`bracket-generation-card ${registrationOpen ? "waiting" : "ready"}`}><div><small>{registrationOpen ? t("registrationOpen") : t("registrationClosed")}</small><strong>{registrationOpen ? `${t("closesAutomatically")} ${formatDateTime(tournament.registrationClosesAt ?? tournament.startsAt ?? `${tournament.date}T00:00:00`, language)}` : t("readyForDraw")}</strong><p>{t("bracketSizeHint")}</p></div><button className="primary-button" disabled={!bracketGenerationReady} onClick={() => void generateBracket()}>{registrationOpen ? t("availableAtStart") : (tournament.entrants?.length ?? 0) < 2 ? t("needTwoPlayers") : (tournament.entrants?.length ?? 0) > 64 ? t("maximum64Players") : t("generateBracket")}</button></div>}
        {organizerHasTournament && <div className="segmented organizer-tabs"><button className={organizerTab === "matches" ? "active" : ""} onClick={() => setOrganizerTab("matches")}>{t("scores")}</button><button className={organizerTab === "players" ? "active" : ""} onClick={() => setOrganizerTab("players")}>{t("players")} ({tournament?.entrants?.length ?? 0})</button><button className={organizerTab === "bracket" ? "active" : ""} onClick={() => setOrganizerTab("bracket")}>{t("bracket")}</button><button className={organizerTab === "organizers" ? "active" : ""} onClick={() => setOrganizerTab("organizers")}>{t("organizers")}</button></div>}
        {organizerHasTournament && organizerTab === "matches" && <div className="organizer-layout">
          <section className="score-group"><div className="section-title"><h2>{t("ongoingMatches")}</h2><span className="counter live-counter">{ongoingMatches.length}</span></div>{organizerMatchList(ongoingMatches)}</section>
          <section className="score-group"><div className="section-title"><h2>{t("upcomingMatches")}</h2><span className="counter">{upcomingMatches.length}</span></div>{organizerMatchList(upcomingMatches)}</section>
          <section className="score-group finished-score-group"><div className="section-title"><h2>{t("finishedMatches")}</h2><span className="counter finished-counter">{completedMatches.length}</span></div>{completedMatches.length > 0 ? <div className="completed-score-section"><label className="completed-score-picker"><span>{t("correctFinishedMatch")}</span><select value={selectedMatch?.status === "completed" ? selectedMatch.id : ""} onChange={(event) => setSelectedMatchId(event.target.value || undefined)}><option value="">{t("selectFinishedMatch")}</option>{completedMatches.map((match) => <option key={match.id} value={match.id}>#{match.number} · {match.playerA.name} {match.playerA.score}:{match.playerB.score} {match.playerB.name}</option>)}</select></label>{selectedMatch?.status === "completed" && scoreEditor}</div> : <div className="score-group-empty">{t("noMatchesInSection")}</div>}</section>
        </div>}
        {organizerHasTournament && organizerTab === "players" && <div className="organizer-player-panel">
          <div className="section-title"><h2>{t("tournamentRegistrations")}</h2><span className="counter">{tournament?.entrants?.length ?? 0}</span></div>
          {tournament?.status === "upcoming" && matches.length === 0 ? <div className="tournament-player-adder"><label><span>{t("addPlayerToTournament")}</span><div><i>⌕</i><input type="search" value={tournamentPlayerSearch} onChange={(event) => setTournamentPlayerSearch(event.target.value)} placeholder={t("searchPlayerToAdd")} /></div></label>{tournamentPlayerSearch.trim() && <div className="tournament-player-results">{tournamentPlayerResults.length > 0 ? tournamentPlayerResults.map((player) => <button type="button" disabled={tournamentPlayerAdding} key={player.id} onClick={() => void addTournamentPlayer(player)}><i>{initials(player.name)}</i><span><strong>{player.name}</strong><small>{t(player.level)} · {player.elo} Elo</small></span><b>＋</b></button>) : <p>{t("noPlayersFound")}</p>}</div>}<p>{t("adminRegistrationHint")}</p></div> : <div className="registration-lock-note">{t("playerListLockedAfterBracket")}</div>}
          {(tournament?.entrants?.length ?? 0) > 0 ? <div className="organizer-player-list">{tournament?.entrants?.map((entrant, index) => <article key={entrant.playerId}><b>{index + 1}</b><i>{initials(entrant.name)}</i><span><strong>{entrant.name}</strong><small>{[entrant.country, entrant.city ? localizeVenue(entrant.city, language) : undefined].filter(Boolean).join(" · ")}</small></span>{tournament?.status === "upcoming" && matches.length === 0 && <button onClick={() => void removeEntrant(entrant)}>{t("remove")}</button>}</article>)}</div> : <div className="organizer-empty"><span>○</span><strong>{t("noRegisteredPlayers")}</strong><p>{t("signupsAppearHere")}</p></div>}
        </div>}
        {organizerHasTournament && organizerTab === "organizers" && <div className="tournament-organizers-panel"><div className="section-title"><div><small>{t("tournamentTeam")}</small><h2>{t("organizers")}</h2></div><span className="counter">{tournament?.organizers?.length ?? 1}</span></div><form onSubmit={(event) => { event.preventDefault(); void addOrganizer(); }}><label><span>{t("telegramUsername")}</span><input required value={organizerUsernameDraft} onChange={(event) => setOrganizerUsernameDraft(event.target.value)} placeholder="@username" autoCapitalize="none" autoCorrect="off" /></label><button className="primary-button" disabled={addingOrganizer}>{addingOrganizer ? t("addingOrganizer") : t("addOrganizer")}</button></form><p>{t("organizerScopeHint")}</p><div className="organizer-chip-list">{(tournament?.organizers ?? [`@${organizerUsername}`]).map((username) => <span key={username}>{username}</span>)}</div></div>}
        {organizerHasTournament && organizerTab === "bracket" && <div className="organizer-bracket-tab"><div className="bracket-intro"><p>{t("bracketAdminGuide")}<br />{t("bracketAdminTapGuide")}</p><div className="bracket-legend"><span><i />{t("bracketWinner")}</span><span><i />{t("bracketLoser")}</span></div></div>{matches.length > 0 ? <BracketCanvas matches={matches} selectedId={selectedMatchId} organizer language={language} onSelect={(match) => void openBracketHeadToHead(match)} onStart={openStartMatch} /> : <div className="bracket-empty"><span>◇</span><strong>{t("bracketWaitingDraw")}</strong><p>{t("bracketWaitingDrawHint")}</p></div>}</div>}
        </>}
      </section>}
    </main>
    {bracketHeadToHeadMatch && <div className="journal-backdrop bracket-h2h-backdrop" onClick={closeBracketHeadToHead}>
      <section className="bracket-h2h-dialog" role="dialog" aria-modal="true" aria-labelledby="bracket-h2h-title" onClick={(event) => event.stopPropagation()}>
        <header><div><small>{t("match")} #{bracketHeadToHeadMatch.number} · {t("bracketMatchup")}</small><h2 id="bracket-h2h-title">{t("headToHead")}</h2><p>{t("bracketHeadToHeadHint")}</p></div><button type="button" onClick={closeBracketHeadToHead} aria-label={t("close")}>×</button></header>
        {bracketHeadToHeadLoading ? <div className="bracket-h2h-loading"><span>↔</span><strong>{t("loading")}</strong></div> : <>
          <div className="bracket-h2h-scoreboard">
              <article><i>{initials(bracketHeadToHeadMatch.playerA.name)}</i><strong>{bracketHeadToHeadMatch.playerA.name}</strong><b>{bracketHeadToHeadStats.playerAPercentage}%</b><small>{winCountLabel(bracketHeadToHeadStats.playerAWins, language)}</small></article>
            <div><b>{bracketHeadToHeadStats.total}</b><small>{t("matchesPlayed")}</small></div>
              <article><i>{initials(bracketHeadToHeadMatch.playerB.name)}</i><strong>{bracketHeadToHeadMatch.playerB.name}</strong><b>{bracketHeadToHeadStats.playerBPercentage}%</b><small>{winCountLabel(bracketHeadToHeadStats.playerBWins, language)}</small></article>
          </div>
          <div className="bracket-h2h-balance" aria-hidden="true"><i style={{ width: `${bracketHeadToHeadStats.playerAPercentage}%` }} /><b style={{ width: `${bracketHeadToHeadStats.playerBPercentage}%` }} /></div>
          {bracketHeadToHeadStats.total === 0 ? <div className="bracket-h2h-empty"><span>0:0</span><strong>{t("noHeadToHeadMatches")}</strong><p>{t("noHeadToHeadMatchesHint")}</p></div> : <>
            <div className="bracket-h2h-section"><h3>{t("byDiscipline")}</h3><div className="bracket-h2h-disciplines">{bracketHeadToHeadStats.disciplines.map((stat) => <article key={stat.discipline}><span><strong>{headToHeadDisciplineLabel(stat.discipline)}</strong><small>{matchCountLabel(stat.matches, language)}</small></span><b>{stat.playerAWins}:{stat.playerBWins}</b><em>{Math.round((stat.playerAWins / stat.matches) * 100)}% · {Math.round((stat.playerBWins / stat.matches) * 100)}%</em></article>)}</div></div>
            <div className="bracket-h2h-section"><h3>{t("previousMeetings")}</h3><div className="bracket-h2h-history">{bracketHeadToHeadStats.matches.slice(0, 5).map((match) => <article key={match.id}><div><strong>{match.source === "challenge" ? t("personalGame") : match.tournamentName}</strong><small>{formatHistoricalMatchDate(match.date, language)} · {headToHeadDisciplineLabel(match.discipline)}</small></div><p><span className={match.winnerName === match.playerAName ? "winner" : ""}>{match.playerAName}</span><b>{match.scoreA}:{match.scoreB}</b><span className={match.winnerName === match.playerBName ? "winner" : ""}>{match.playerBName}</span></p></article>)}</div></div>
          </>}
        </>}
      </section>
    </div>}
    {startMatchId && <div className="journal-backdrop match-start-backdrop" onClick={() => !startingMatch && setStartMatchId(undefined)}>
      <form className="match-start-dialog" onSubmit={(event) => { event.preventDefault(); void startSelectedMatch(); }} onClick={(event) => event.stopPropagation()}>
        <div><small>{t("match")} #{matches.find((match) => match.id === startMatchId)?.number}</small><h2>{t("startMatch")}</h2><p>{matches.find((match) => match.id === startMatchId)?.playerA.name} · {matches.find((match) => match.id === startMatchId)?.playerB.name}</p></div>
        <label><span>{t("tableNumber")}</span><input autoFocus required maxLength={20} value={tableNumberDraft} onChange={(event) => setTableNumberDraft(event.target.value)} placeholder={t("tableNumberPlaceholder")} /></label>
        <div><button type="button" className="secondary-button" disabled={startingMatch} onClick={() => setStartMatchId(undefined)}>{t("cancel")}</button><button className="primary-button" disabled={startingMatch}>{startingMatch ? t("startingMatch") : t("startMatch")}</button></div>
      </form>
    </div>}
    {notice && <div className="toast">✓ {notice}</div>}
  </div>;
}
