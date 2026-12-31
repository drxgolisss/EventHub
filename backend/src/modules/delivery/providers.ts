export interface NotificationPayload {
  id: string;
  userId: string;
  offerId: string;
  message: string;
  idempotencyKey: string;
  signal: AbortSignal;
}

// Providers must honor signal cancellation. Future webhook adapters should forward
// idempotencyKey to a receiver that deduplicates messages using that key.
export interface NotificationProvider {
  send(payload: NotificationPayload): Promise<void>;
}

interface ConsoleProviderOptions {
  shouldFail?: (payload: NotificationPayload) => boolean;
  logger?: (payload: NotificationPayload) => void;
}

export class ConsoleNotificationProvider implements NotificationProvider {
  constructor(private readonly options: ConsoleProviderOptions = {}) {}

  async send(payload: NotificationPayload): Promise<void> {
    payload.signal.throwIfAborted();
    if (this.options.shouldFail?.(payload)) {
      throw new Error("Simulated console delivery failure.");
    }
    if (this.options.logger) {
      this.options.logger(payload);
    } else {
      console.info("notification.delivery.console", {
        id: payload.id,
        userId: payload.userId,
        offerId: payload.offerId,
        message: payload.message,
        idempotencyKey: payload.idempotencyKey,
      });
    }
  }
}
