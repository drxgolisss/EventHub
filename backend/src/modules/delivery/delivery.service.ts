import type { NotificationPayload, NotificationProvider } from "./providers";

export const MAX_ATTEMPTS = 5;
export const CLAIM_LEASE_MS = 120_000;
export const SEND_TIMEOUT_MS = 10_000;
const RETRY_DELAYS_MS = [60_000, 300_000, 900_000, 3_600_000];

interface ClaimedNotification {
  id: number;
  user_id: string;
  offer_id: string;
  message: string;
  attempts: number;
}

async function sendWithTimeout(provider: NotificationProvider, payload: Omit<NotificationPayload, "signal">): Promise<void> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Notification provider timed out.");
      controller.abort(error);
      reject(error);
    }, SEND_TIMEOUT_MS);
  });
  try {
    await Promise.race([provider.send({ ...payload, signal: controller.signal }), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function deliver(
  db: D1Database,
  provider: NotificationProvider,
  row: ClaimedNotification,
  token: string,
  claimedUntil: string,
): Promise<void> {
  // If claim persistence or worker suspension consumed the lease, leave recovery
  // to the next job instead of starting a send without a full timeout window.
  if (Date.parse(claimedUntil) <= Date.now() + SEND_TIMEOUT_MS) return;
  let providerError: string | null = null;
  try {
    await sendWithTimeout(provider, {
      id: String(row.id),
      userId: row.user_id,
      offerId: row.offer_id,
      message: row.message,
      idempotencyKey: "notification:" + row.id,
    });
  } catch (error) {
    providerError = (error instanceof Error ? error.message : "Notification provider failed.").slice(0, 1000);
  }

  const now = new Date().toISOString();
  // Persistence errors must propagate. A send that succeeded but was not recorded
  // is recovered through its lease, rather than immediately sent a second time.
  if (providerError === null) {
    await db.prepare(`
      UPDATE notifications SET delivery_status = 'SENT', delivered_at = ?,
        last_error = NULL, next_retry_at = NULL, claim_token = NULL, claimed_until = NULL
      WHERE id = ? AND claim_token = ? AND claimed_until > ?
    `).bind(now, row.id, token, now).run();
    return;
  }

  const exhausted = row.attempts >= MAX_ATTEMPTS;
  const retryAt = exhausted ? null : new Date(Date.parse(now) + RETRY_DELAYS_MS[row.attempts - 1]).toISOString();
  await db.prepare(`
    UPDATE notifications SET delivery_status = ?, last_error = ?, next_retry_at = ?,
      claim_token = NULL, claimed_until = NULL
    WHERE id = ? AND claim_token = ? AND claimed_until > ?
  `).bind(exhausted ? "FAILED" : "PENDING", providerError, retryAt, row.id, token, now).run();
}

export async function processPendingNotifications(
  db: D1Database,
  provider: NotificationProvider,
  batchSize = 20,
): Promise<void> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
    throw new RangeError("Delivery batch size must be an integer from 1 to 100.");
  }
  const now = new Date().toISOString();
  const token = crypto.randomUUID();
  const claimedUntil = new Date(Date.parse(now) + CLAIM_LEASE_MS).toISOString();

  const result = await db.batch<ClaimedNotification>([
    // A worker can crash on its fifth attempt. Expiry must make that terminal,
    // without stealing an unexpired claim from a still-running sender.
    db.prepare(`
      UPDATE notifications SET delivery_status = 'FAILED',
        last_error = COALESCE(last_error, 'Delivery lease expired without acknowledgement.'),
        next_retry_at = NULL, claim_token = NULL, claimed_until = NULL
      WHERE delivery_status IN ('PENDING', 'FAILED') AND attempts >= ?
        AND (claimed_until IS NULL OR claimed_until <= ?)
    `).bind(MAX_ATTEMPTS, now),
    db.prepare(`
      UPDATE notifications SET claim_token = ?, claimed_until = ?, attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM notifications
        WHERE delivery_status IN ('PENDING', 'FAILED') AND attempts < ?
          AND (next_retry_at IS NULL OR next_retry_at <= ?)
          AND (claimed_until IS NULL OR claimed_until <= ?)
        ORDER BY id LIMIT ?
      )
      RETURNING id, user_id, offer_id, message, attempts
    `).bind(token, claimedUntil, MAX_ATTEMPTS, now, now, batchSize),
  ]);
  const rows = result[1].results;
  // Start the bounded batch together, so later messages do not wait in a serial
  // queue while their leases expire. Isolate provider and persistence failures.
  const deliveries = await Promise.allSettled(rows.map(row => deliver(db, provider, row, token, claimedUntil)));
  const failures = deliveries.filter((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failures.length) {
    throw new AggregateError(failures.map(result => result.reason), "Notification delivery persistence failed.");
  }
}
