import { processDeadlines } from "../modules/entries";
import { processPendingNotifications } from "../modules/delivery/delivery.service";
import { ConsoleNotificationProvider, type NotificationProvider } from "../modules/delivery/providers";

export async function runScheduledJobs(
  db: D1Database,
  provider: NotificationProvider = new ConsoleNotificationProvider(),
): Promise<void> {
  await processDeadlines(db);
  await processPendingNotifications(db, provider);
}
