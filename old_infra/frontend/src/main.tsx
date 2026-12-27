import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

const telegram = window.Telegram?.WebApp;
const initialThemeColor = document.documentElement.dataset.theme === "light" ? "#f7f2eb" : "#0a0a0b";
telegram?.ready();
telegram?.expand();
telegram?.disableVerticalSwipes?.();
telegram?.setHeaderColor?.(initialThemeColor);
telegram?.setBackgroundColor?.(initialThemeColor);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
