export interface TelegramIdentity {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

interface TelegramUpdate {
  message?: {
    chat: { id: number };
    from?: TelegramIdentity;
    text?: string;
  };
}

const encoder = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, value: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(value));
}

function toHex(value: ArrayBuffer): string {
  return [...new Uint8Array(value)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

export async function validateTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86_400,
): Promise<TelegramIdentity> {
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  const rawUser = params.get("user");

  if (!receivedHash || !Number.isFinite(authDate) || !rawUser) {
    throw new Error("Invalid Telegram authentication data.");
  }

  const age = Math.floor(Date.now() / 1000) - authDate;
  if (age < -30 || age > maxAgeSeconds) {
    throw new Error("Telegram authentication data has expired.");
  }

  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = await hmac(encoder.encode("WebAppData"), botToken);
  const calculatedHash = toHex(await hmac(secretKey, dataCheckString));
  if (!timingSafeEqual(calculatedHash, receivedHash.toLowerCase())) {
    throw new Error("Telegram authentication signature is invalid.");
  }

  const identity = JSON.parse(rawUser) as TelegramIdentity;
  if (!Number.isSafeInteger(identity.id) || !identity.first_name) {
    throw new Error("Telegram user data is invalid.");
  }
  return identity;
}

async function telegramRequest<T = unknown>(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => undefined) as { ok?: boolean; result?: T } | undefined;
  if (!response.ok || !payload?.ok) {
    throw new Error(`Telegram ${method} failed with status ${response.status}.`);
  }
  return payload.result as T;
}

export async function handleTelegramUpdate(
  update: TelegramUpdate,
  botToken: string,
  webAppUrl: string,
): Promise<void> {
  const message = update.message;
  if (!message?.text?.startsWith("/start")) return;

  await telegramRequest(botToken, "sendMessage", {
    chat_id: message.chat.id,
    text: "Welcome to Bespin. Tournaments, brackets, ratings and match calls are available in the app.",
    reply_markup: {
      inline_keyboard: [[{ text: "Open Bespin", web_app: { url: webAppUrl } }]],
    },
  });
}

export async function sendMatchCall(
  botToken: string,
  input: {
    telegramUserId: string;
    opponentName: string;
    language: "en" | "uk";
    tableNumber: string;
  },
): Promise<void> {
  await telegramRequest(botToken, "sendMessage", {
    chat_id: input.telegramUserId,
    text: matchCallText(input.language, input.opponentName, input.tableNumber),
  });
}

export function matchCallText(language: "en" | "uk", opponentName: string, tableNumber: string): string {
  return language === "uk"
    ? `🎱 Увага! Ваш матч із ${opponentName} незабаром розпочнеться за столом ${tableNumber}.`
    : `🎱 Attention! Your match with ${opponentName} is about to start at table ${tableNumber}.`;
}

export async function sendChallengeAccepted(
  botToken: string,
  input: {
    telegramUserId: string;
    accepterName: string;
    accepterUsername?: string;
    date: string;
    startsAt: string;
    endsAt: string;
    language: "en" | "uk";
  },
): Promise<void> {
  await telegramRequest(botToken, "sendMessage", {
    chat_id: input.telegramUserId,
    text: challengeAcceptedText(input),
  });
}

export async function sendDirectChallenge(
  botToken: string,
  input: {
    telegramUserId: string;
    creatorName: string;
    creatorUsername?: string;
    creatorElo: number;
    date: string;
    startsAt: string;
    endsAt: string;
    notes?: string;
    language: "en" | "uk";
    webAppUrl: string;
  },
): Promise<void> {
  await telegramRequest(botToken, "sendMessage", {
    chat_id: input.telegramUserId,
    text: directChallengeText(input),
    reply_markup: {
      inline_keyboard: [[{ text: input.language === "uk" ? "Відкрити Bespin" : "Open Bespin", web_app: { url: input.webAppUrl } }]],
    },
  });
}

export function directChallengeText(input: {
  creatorName: string;
  creatorUsername?: string;
  creatorElo: number;
  date: string;
  startsAt: string;
  endsAt: string;
  notes?: string;
  language: "en" | "uk";
}): string {
  const challenger = input.creatorUsername ? `@${input.creatorUsername.replace(/^@/, "")}` : input.creatorName;
  const notes = input.notes ? input.language === "uk" ? `\n📝 Нотатка: ${input.notes}` : `\n📝 Note: ${input.notes}` : "";
  return input.language === "uk"
    ? `🎱 ${challenger} викликає вас на матч 1на1.\n📅 ${input.date}\n🕒 ${input.startsAt}–${input.endsAt}\n🏅 Elo суперника: ${input.creatorElo}${notes}\n\nВідкрийте Bespin, щоб прийняти виклик.`
    : `🎱 ${challenger} challenges you to a 1v1 match.\n📅 ${input.date}\n🕒 ${input.startsAt}–${input.endsAt}\n🏅 Challenger Elo: ${input.creatorElo}${notes}\n\nVisit Bespin to accept.`;
}

export async function sendChallengeCreated(
  botToken: string,
  input: {
    communityChatId: string;
    messageThreadId: number;
    creatorName: string;
    gameType: "one_v_one" | "two_v_two" | "open_table";
    date: string;
    startsAt: string;
    endsAt: string;
    notes?: string;
    minElo?: number;
    maxElo?: number;
    language: "en" | "uk";
    botUrl: string;
  },
): Promise<number> {
  const message = await telegramRequest<{ message_id: number }>(botToken, "sendMessage", {
    chat_id: input.communityChatId,
    message_thread_id: input.messageThreadId,
    text: challengeCreatedText(input),
  });
  return message.message_id;
}

export async function editChallengeCreatedMessage(
  botToken: string,
  input: {
    communityChatId: string;
    messageId: number;
    creatorName: string;
    gameType: "one_v_one" | "two_v_two" | "open_table";
    date: string;
    startsAt: string;
    endsAt: string;
    notes?: string;
    minElo?: number;
    maxElo?: number;
    language: "en" | "uk";
    botUrl: string;
  },
): Promise<void> {
  await telegramRequest(botToken, "editMessageText", {
    chat_id: input.communityChatId,
    message_id: input.messageId,
    text: challengeCreatedText(input),
  });
}

export async function deleteChallengeCreatedMessage(
  botToken: string,
  communityChatId: string,
  messageId: number,
): Promise<void> {
  await telegramRequest(botToken, "deleteMessage", {
    chat_id: communityChatId,
    message_id: messageId,
  });
}

export function challengeCreatedText(input: {
  creatorName: string;
  gameType: "one_v_one" | "two_v_two" | "open_table";
  date: string;
  startsAt: string;
  endsAt: string;
  notes?: string;
  minElo?: number;
  maxElo?: number;
  language: "en" | "uk";
  botUrl: string;
}): string {
  const gameType = input.language === "uk"
    ? { one_v_one: "1на1", two_v_two: "2на2", open_table: "Відкритий стіл (3–4 гравці)" }[input.gameType]
    : { one_v_one: "1v1", two_v_two: "2v2", open_table: "Open table (3–4 players)" }[input.gameType];
  const elo = input.gameType === "one_v_one" && input.minElo !== undefined && input.maxElo !== undefined
    ? input.language === "uk" ? `\n🏅 Elo суперника: ${input.minElo}–${input.maxElo}` : `\n🏅 Opponent Elo: ${input.minElo}–${input.maxElo}`
    : "";
  const notes = input.notes ? input.language === "uk" ? `\n📝 Нотатка: ${input.notes}` : `\n📝 Note: ${input.notes}` : "";
  return input.language === "uk"
    ? `🎱 Новий виклик у Bespin\n👤 ${input.creatorName}\n🎮 ${gameType}\n📅 ${input.date}\n🕒 ${input.startsAt}–${input.endsAt}${elo}${notes}\n\nВідкрийте Bespin → Виклики, щоб приєднатися.\n${input.botUrl}`
    : `🎱 New challenge in Bespin\n👤 ${input.creatorName}\n🎮 ${gameType}\n📅 ${input.date}\n🕒 ${input.startsAt}–${input.endsAt}${elo}${notes}\n\nOpen Bespin → Challenges to join.\n${input.botUrl}`;
}

export function challengeAcceptedText(input: {
  accepterName: string;
  accepterUsername?: string;
  date: string;
  startsAt: string;
  endsAt: string;
  language: "en" | "uk";
}): string {
  const contact = input.accepterUsername ? ` (@${input.accepterUsername.replace(/^@/, "")})` : "";
  return input.language === "uk"
    ? `🎱 ${input.accepterName}${contact} прийняв(-ла) ваш виклик на ${input.date}, ${input.startsAt}–${input.endsAt}.`
    : `🎱 ${input.accepterName}${contact} accepted your challenge for ${input.date}, ${input.startsAt}–${input.endsAt}.`;
}
