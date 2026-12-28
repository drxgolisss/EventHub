/// <reference types="vite/client" />
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

import type { MeResponse as Session, TemplateRecord as Template, EventRecord as Event, ParticipantEntry, OrganizerEntry, EntryNotification } from "../../shared/api";

async function api<T>(path: string, body?: unknown, options: { method?: string; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? (body === undefined ? "GET" : "POST"),
    signal: options.signal,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message ?? "The request could not be completed.");
  return result;
}

const activeStatuses = ["CONFIRMED", "WAITLISTED", "OFFERED"];
const formatTime = (instant: string) => new Date(instant).toLocaleString();
const entryLabel = (status: string) => ({
  CONFIRMED: "Confirmed", WAITLISTED: "On the waitlist", OFFERED: "Place offered",
  WITHDRAWN: "Withdrawn", CANCELLED: "Cancelled",
})[status] ?? status;

function App() {
  const [session, setSession] = useState<Session>();
  const [events, setEvents] = useState<Event[]>([]);
  const [clubId, setClubId] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState<ParticipantEntry[]>([]);
  const [notifications, setNotifications] = useState<EntryNotification[]>([]);
  const [rosterEventId, setRosterEventId] = useState("");
  const [roster, setRoster] = useState<OrganizerEntry[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [now, setNow] = useState(Date.now());
  const readController = useRef<AbortController | null>(null);
  const readGeneration = useRef(0);
  const mutationInFlight = useRef(false);
  const club = session?.memberships.find((membership) => membership.club_id === clubId);
  const canOrganize = club?.role === "OWNER" || club?.role === "ORGANIZER";

  const refresh = useCallback(async () => {
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    const generation = ++readGeneration.current;
    const options = { signal: controller.signal };
    try {
      const [current, listing] = await Promise.all([
        api<Session>("/api/me", undefined, options),
        api<{ events: Event[] }>("/api/events", undefined, options),
      ]);
      const [own, inbox] = current.user ? await Promise.all([
        api<{ entries: ParticipantEntry[] }>("/api/me/entries", undefined, options),
        api<{ notifications: EntryNotification[] }>("/api/me/notifications", undefined, options),
      ]) : [{ entries: [] }, { notifications: [] }];
      if (controller.signal.aborted || generation !== readGeneration.current) return;
      setSession(current);
      setEvents(listing.events);
      setEntries(own.entries);
      setNotifications(inbox.notifications);
      setClubId((selected) => current.memberships.some((item) => item.club_id === selected)
        ? selected : current.memberships[0]?.club_id ?? "");
      setRosterEventId((selected) => listing.events.some((event) => event.id === selected &&
        current.memberships.some((membership) => membership.club_id === event.club_id &&
          ["OWNER", "ORGANIZER"].includes(membership.role))) ? selected : "");
      setNow(Date.now());
      setRevision((value) => value + 1);
    } catch (cause) {
      if (!controller.signal.aborted && generation === readGeneration.current) throw cause;
    }
  }, []);

  useEffect(() => {
    const update = () => { void refresh().catch((cause) => setError(cause.message)); };
    update();
    const interval = window.setInterval(() => {
      setNow(Date.now());
      if (!mutationInFlight.current) update();
    }, 15000);
    return () => {
      window.clearInterval(interval);
      readController.current?.abort();
      readGeneration.current++;
    };
  }, [refresh]);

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
  }, [clubId, canOrganize, session?.user?.id]);

  useEffect(() => {
    const controller = new AbortController();
    setRoster([]);
    if (!rosterEventId || !session?.user) {
      setRosterLoading(false);
      return () => controller.abort();
    }
    setRosterLoading(true);
    void api<{ entries: OrganizerEntry[] }>(`/api/organizer/events/${rosterEventId}/entries`, undefined, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setRoster(result.entries); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted) setRosterLoading(false); });
    return () => controller.abort();
  }, [rosterEventId, session?.user?.id, revision]);

  async function perform(action: () => Promise<void>, success: string) {
    if (mutationInFlight.current) return;
    mutationInFlight.current = true;
    readController.current?.abort();
    readGeneration.current++;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
    }
    try {
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not refresh the event list.");
    } finally {
      mutationInFlight.current = false;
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
          {session.memberships.length > 0 && <label>Current club<select disabled={busy} value={clubId} onChange={(event) => setClubId(event.target.value)}>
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
      {session?.user && <section id="my-entries">
        <h2>My entries</h2>
        {entries.length === 0 && <p>You have no tournament entries yet.</p>}
        <div className="entries">{entries.map((entry) => {
          const event = events.find((item) => item.id === entry.event_id);
          const registrationOpen = event?.status === "PUBLISHED" && !event.registration_closed &&
            Date.parse(event.registration_closes_at) > now;
          const offerActive = entry.status === "OFFERED" && entry.offer &&
            Date.parse(entry.offer.expires_at) > now && registrationOpen;
          return <article key={entry.id}>
            <h3>{entry.event_title}</h3>
            <p className="entry-status">{entryLabel(entry.status)}</p>
            {entry.status === "WAITLISTED" && <p>You will receive an offer here if a place becomes available.</p>}
            {entry.offer && entry.status === "OFFERED" && <>
              <p>Accept before <time dateTime={entry.offer.expires_at}>{formatTime(entry.offer.expires_at)}</time>.</p>
              {!offerActive && <p>This offer is no longer available.</p>}
              <div className="actions">
                <button disabled={busy || !offerActive} onClick={() => {
                  void perform(async () => { await api(`/api/offers/${entry.offer!.id}/accept`, {}); }, "Your place is confirmed.");
                }}>Accept place</button>
                <button className="secondary" disabled={busy || !offerActive} onClick={() => {
                  void perform(async () => { await api(`/api/offers/${entry.offer!.id}/decline`, {}); }, "Offer declined.");
                }}>Decline offer</button>
              </div>
            </>}
            {activeStatuses.includes(entry.status) && <button className="secondary" disabled={busy || !registrationOpen} onClick={() => {
              void perform(async () => { await api(`/api/events/${entry.event_id}/entries/me`, undefined, { method: "DELETE" }); }, "Entry cancelled.");
            }}>Cancel entry</button>}
          </article>;
        })}</div>
      </section>}
      {session?.user && notifications.length > 0 && <section>
        <h2>Notifications</h2>
        <a href="#my-entries">View my entries and offers</a>
        <ul className="notifications">{notifications.map((item) => <li key={item.id}>
          <p>{item.message}</p><time dateTime={item.created_at}>{formatTime(item.created_at)}</time>
        </li>)}</ul>
      </section>}
      <section>
        <h2>Events</h2>
        {events.length === 0 && <p>No events available yet.</p>}
        <div className="events">{events.map((item) => {
          const isMember = session?.memberships.some((membership) => membership.club_id === item.club_id);
          const ownEntry = entries.find((entry) => entry.event_id === item.id);
          const hasEntry = ownEntry && activeStatuses.includes(ownEntry.status);
          const registrationOpen = item.status === "PUBLISHED" && !item.registration_closed && Date.parse(item.registration_closes_at) > now;
          const hasSpace = (item.confirmed_count ?? 0) + (item.offered_count ?? 0) < item.capacity;
          const canManage = session?.memberships.some((membership) => membership.club_id === item.club_id && ["OWNER", "ORGANIZER"].includes(membership.role));
          return <article key={item.id}>
          <h3>{item.title}</h3>
          <p>{item.venue} · {item.capacity} places</p>
          <p>Starts {new Date(item.starts_at).toLocaleString()}</p>
          <p>{item.status === "DRAFT" ? "Draft" : registrationOpen ? "Registration open" : "Registration closed"}</p>
          {item.status !== "DRAFT" && <>
            <p>{item.confirmed_count ?? 0} confirmed · {item.offered_count ?? 0} reserved offers · {item.waitlisted_count ?? 0} waiting</p>
            <p>Registration closes {formatTime(item.registration_closes_at)}</p>
            {registrationOpen && session?.user && !isMember && <p>Club membership is required to enter. Contact the club organizer.</p>}
            {hasEntry && <p>Your entry — {entryLabel(ownEntry.status)}</p>}
            {registrationOpen && isMember && !hasEntry && <button disabled={busy} onClick={() => {
              void perform(async () => { await api(`/api/events/${item.id}/${hasSpace ? "entries" : "waitlist"}`, {}); }, hasSpace ? "Your place is confirmed." : "You joined the waitlist.");
            }}>{hasSpace ? "Register" : "Join waitlist"}</button>}
          </>}
          {item.status === "DRAFT" && session?.memberships.some((membership) => membership.club_id === item.club_id && ["OWNER", "ORGANIZER"].includes(membership.role)) && <button disabled={busy} onClick={() => {
            void perform(async () => { await api(`/api/events/${item.id}/publish`, {}); }, "Event published.");
          }}>Publish event</button>}
          {canManage && <button className="secondary" disabled={busy} onClick={() => setRosterEventId(item.id)}>View entrants and waitlist</button>}
        </article>;
        })}</div>
      </section>
      {rosterEventId && session?.user && <section>
        <h2>Entrants — {events.find((item) => item.id === rosterEventId)?.title}</h2>
        <button className="secondary" onClick={() => setRosterEventId("")}>Close entrants</button>
        {rosterLoading ? <p role="status">Loading entrants…</p> : <>
          {roster.length === 0 && <p>No entries yet.</p>}
          {(["CONFIRMED", "OFFERED", "WAITLISTED"] as const).map((status) => <div key={status}>
            <h3>{entryLabel(status)}</h3>
            <ul className="roster">{roster.filter((entry) => entry.status === status).map((entry) => <li key={entry.id}>
              <span>{entry.user_name}</span>
              {entry.offer && <time dateTime={entry.offer.expires_at}>Offer ends {formatTime(entry.offer.expires_at)}</time>}
            </li>)}</ul>
          </div>)}
        </>}
      </section>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
