/// <reference types="vite/client" />
import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

import type { MeResponse as Session, TemplateRecord as Template, EventRecord as Event } from "../../shared/api";

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message ?? "The request could not be completed.");
  return result;
}

function App() {
  const [session, setSession] = useState<Session>();
  const [events, setEvents] = useState<Event[]>([]);
  const [clubId, setClubId] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const club = session?.memberships.find((membership) => membership.club_id === clubId);
  const canOrganize = club?.role === "OWNER" || club?.role === "ORGANIZER";

  async function refresh() {
    const [current, listing] = await Promise.all([
      api<Session>("/api/me"), api<{ events: Event[] }>("/api/events"),
    ]);
    setSession(current);
    setEvents(listing.events);
    setClubId((selected) => current.memberships.some((item) => item.club_id === selected)
      ? selected : current.memberships[0]?.club_id ?? "");
  }

  useEffect(() => { void refresh().catch((cause) => setError(cause.message)); }, []);

  useEffect(() => {
    let active = true;
    setTemplates([]);
    setTemplateId("");
    if (clubId && canOrganize) {
      void api<{ templates: Template[] }>(`/api/clubs/${clubId}/templates`).then((result) => {
        if (active) setTemplates(result.templates);
      }).catch((cause) => { if (active) setError(cause.message); });
    }
    return () => { active = false; };
  }, [clubId, canOrganize]);

  async function perform(action: () => Promise<void>, success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      await refresh();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, action: (values: FormData) => Promise<void>, success: string) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void perform(() => action(values), success);
  }

  const text = (values: FormData, key: string) => String(values.get(key) ?? "").trim();
  const instant = (values: FormData, key: string) => new Date(text(values, key)).toISOString();

  return (
    <main>
      <header>
        <h1>Event Hub</h1>
        {session?.user && <div><span>{session.user.name}</span> <button disabled={busy} onClick={() => {
          void perform(async () => { await api("/api/auth/logout", {}); }, "Signed out.");
        }}>Sign out</button></div>}
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!session && !error && <p role="status">Loading…</p>}
      {session && !session.user && <section>
        <h2>Sign in</h2>
        {session.localLoginEnabled ? <form onSubmit={(event) => submit(event, async (values) => {
          await api("/api/auth/local", { name: text(values, "name") });
        }, "Signed in.")}>
          <p>Local development sign-in creates a new test user. Use another browser session to test another person.</p>
          <label>Your name<input name="name" required maxLength={100} autoComplete="name" /></label>
          <button disabled={busy}>Continue</button>
        </form> : <p>Sign-in is currently unavailable.</p>}
      </section>}
      {session?.user && <>
        <section>
          <h2>Your clubs</h2>
          <p className="identity">Your user ID <code>{session.user.id}</code></p>
          {session.memberships.length > 0 && <label>Current club<select value={clubId} onChange={(event) => setClubId(event.target.value)}>
            {session.memberships.map((item) => <option key={item.club_id} value={item.club_id}>{item.name} ({item.role.toLowerCase()})</option>)}
          </select></label>}
          <details><summary>Create a club</summary>
            <form onSubmit={(event) => submit(event, async (values) => {
              const result = await api<{ id: string }>("/api/clubs", { name: text(values, "name"), timezone: text(values, "timezone") });
              setClubId(result.id);
            }, "Club created.")}>
              <label>Club name<input name="name" required maxLength={100} /></label>
              <label>Club timezone<input name="timezone" required defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone} /></label>
              <button disabled={busy}>Create club</button>
            </form>
          </details>
          {club?.role === "OWNER" && <details><summary>Add a club member</summary>
            <form onSubmit={(event) => submit(event, async (values) => {
              await api(`/api/clubs/${clubId}/members`, { userId: text(values, "userId"), role: text(values, "role") });
            }, "Membership saved.")}>
              <label>User ID<input name="userId" required /></label>
              <label>Role<select name="role"><option value="MEMBER">Member</option><option value="ORGANIZER">Organizer</option></select></label>
              <button disabled={busy}>Save membership</button>
            </form>
          </details>}
        </section>
        {canOrganize && <section>
          <h2>Organize an event</h2>
          <details><summary>Create a published template</summary>
            <form onSubmit={(event) => submit(event, async (values) => {
              await api(`/api/clubs/${clubId}/templates`, { name: text(values, "name"), capacity: Number(values.get("capacity")) });
              const result = await api<{ templates: Template[] }>(`/api/clubs/${clubId}/templates`);
              setTemplates(result.templates);
            }, "Template created.")}>
              <label>Template name<input name="name" required maxLength={100} /></label>
              <label>Places<input name="capacity" type="number" min="2" max="256" required defaultValue={16} /></label>
              <button disabled={busy}>Create template</button>
            </form>
          </details>
          {templates.length === 0 ? <p>Create a template to prepare your first event.</p> : <form onSubmit={(event) => submit(event, async (values) => {
            await api("/api/events", {
              clubId, templateId: text(values, "templateId"), title: text(values, "title"), venue: text(values, "venue"),
              capacity: Number(values.get("capacity")), registrationClosesAt: instant(values, "registrationClosesAt"),
              checkInClosesAt: instant(values, "checkInClosesAt"), startsAt: instant(values, "startsAt"),
            });
          }, "Event draft created.")}>
            <label>Template<select name="templateId" required value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
              <option value="">Choose a template</option>
              {templates.map((item) => <option key={item.id} value={item.id}>{item.name} · v{item.version}</option>)}
            </select></label>
            <label>Event title<input name="title" required maxLength={100} /></label>
            <label>Venue<input name="venue" required maxLength={200} /></label>
            <label>Places<input key={templateId} name="capacity" type="number" min="2" max="256" required defaultValue={templates.find((item) => item.id === templateId)?.settings.capacity ?? 16} /></label>
            <p>Enter times in your browser timezone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>
            <label>Registration closes<input name="registrationClosesAt" type="datetime-local" required /></label>
            <label>Check-in closes<input name="checkInClosesAt" type="datetime-local" required /></label>
            <label>Tournament starts<input name="startsAt" type="datetime-local" required /></label>
            <button disabled={busy}>Create draft</button>
          </form>}
        </section>}
      </>}
      <section>
        <h2>Events</h2>
        {events.length === 0 && <p>No events available yet.</p>}
        <div className="events">{events.map((item) => <article key={item.id}>
          <h3>{item.title}</h3>
          <p>{item.venue} · {item.capacity} places</p>
          <p>Starts {new Date(item.starts_at).toLocaleString()}</p>
          <p>{item.status === "DRAFT" ? "Draft" : "Published"}</p>
          {item.status === "DRAFT" && session?.memberships.some((membership) => membership.club_id === item.club_id && ["OWNER", "ORGANIZER"].includes(membership.role)) && <button disabled={busy} onClick={() => {
            void perform(async () => { await api(`/api/events/${item.id}/publish`, {}); }, "Event published.");
          }}>Publish event</button>}
        </article>)}</div>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
