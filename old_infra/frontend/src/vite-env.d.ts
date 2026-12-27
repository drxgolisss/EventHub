/// <reference types="vite/client" />

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: { user?: { id?: number; first_name?: string; last_name?: string; language_code?: string; username?: string } };
  ready(): void;
  expand(): void;
  disableVerticalSwipes?(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  openTelegramLink?(url: string): void;
}

interface Window {
  Telegram?: { WebApp: TelegramWebApp };
}
