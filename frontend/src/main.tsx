import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { healthPath, type HealthResult } from "../../shared/api";

function App() {
  const [status, setStatus] = useState("Connecting to Event Hub…");

  useEffect(() => {
    const controller = new AbortController();
    async function checkConnection() {
      try {
        const response = await fetch(healthPath, { signal: controller.signal });
        const body: HealthResult = await response.json();
        if (controller.signal.aborted) return;
        setStatus(response.ok && "status" in body && body.status === "ok"
          ? "Event Hub is ready."
          : "Event Hub is temporarily unavailable.");
      } catch {
        if (!controller.signal.aborted) setStatus("Could not connect to Event Hub.");
      }
    }
    void checkConnection();
    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Event Hub</h1>
      <p role="status">{status}</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
