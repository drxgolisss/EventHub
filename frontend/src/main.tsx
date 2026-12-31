/// <reference types="vite/client" />
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarDays, Ticket } from "lucide-react";
import { Brand, Workspace, formatTime, type Mode, type Page } from "./workspace";
import { EventCard, HomeHero, HomeStats, OfferBanner } from "./participant";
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
const entryLabel = (status: string) => ({
  CONFIRMED: "Confirmed", WAITLISTED: "On the waitlist", OFFERED: "Place offered",
  WITHDRAWN: "Withdrawn", CANCELLED: "Cancelled",
})[status] ?? status;

const workspaceKey = ["workspace"];
const queryClient = new QueryClient();
async function loadWorkspace({ signal }: { signal: AbortSignal }) {
  const options = { signal };
  const session = await api<Session>("/api/me", undefined, options);
  if (!session.user) return { session, events: [], entries: [], notifications: [] };
  const [listing, own, inbox] = await Promise.all([
    api<{ events: Event[] }>("/api/events", undefined, options),
    api<{ entries: ParticipantEntry[] }>("/api/me/entries", undefined, options),
    api<{ notifications: EntryNotification[] }>("/api/me/notifications", undefined, options),
  ]);
  return { session, events: listing.events, entries: own.entries, notifications: inbox.notifications };
}

function App() {
  const client = useQueryClient();
  const [page, setPage] = useState<Page>("home");
  const [mode, setMode] = useState<Mode>("participant");
  const [selectedId, setSelectedId] = useState("");
  const [clubId, setClubId] = useState("");
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [rosterEventId, setRosterEventId] = useState("");
  const [roster, setRoster] = useState<OrganizerEntry[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const mutationInFlight = useRef(false);
  const snapshot = useQuery({
    queryKey: workspaceKey, queryFn: loadWorkspace, enabled: !busy,
    refetchInterval: 15000, retry: false,
  });
  const { session, events = [], entries = [], notifications = [] } = snapshot.data ?? {};
  const now = Date.now();
  const club = session?.memberships.find((membership) => membership.club_id === clubId) ??
    session?.memberships[0];
  const selectedClubId = club?.club_id ?? "";
  const canOrganize = club?.role === "OWNER" || club?.role === "ORGANIZER";
  const currentMode = canOrganize ? mode : "participant";
  const currentPage = currentMode === "participant" && page === "manage" ? "home" : page;

  function navigate(next: Page) {
    setPage(next);
    setError("");
    setNotice("");
    setSelectedId("");
    setRosterEventId("");
  }

  function switchMode(next: Mode) {
    setMode(next);
    navigate(next === "participant" ? "home" : "events");
  }

  useEffect(() => {
    let active = true;
    setTemplates([]);
    setTemplateId("");
    if (selectedClubId && canOrganize) {
      void api<{ templates: Template[] }>(`/api/clubs/${selectedClubId}/templates`).then((result) => {
        if (active) setTemplates(result.templates);
      }).catch((cause) => { if (active) setError(cause.message); });
    }
    return () => { active = false; };
  }, [selectedClubId, canOrganize, session?.user?.id]);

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
  }, [rosterEventId, session?.user?.id, snapshot.dataUpdatedAt]);

  async function perform(action: () => Promise<void>, success: string) {
    if (mutationInFlight.current) return;
    mutationInFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await client.cancelQueries({ queryKey: workspaceKey });
      await action();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
    }
    try {
      await snapshot.refetch({ throwOnError: true });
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

  const feedback = error || notice || snapshot.error?.message;
  const feedbackPanel = feedback && <p className={`feedback ${error || snapshot.error ? "error" : ""}`} role={error || snapshot.error ? "alert" : "status"}>{feedback}</p>;

  if (!session?.user) return <main className="auth">
    <Brand />
    {feedbackPanel}
    {!session && !snapshot.error && <p role="status">Loading your workspace…</p>}
    {!session && snapshot.error && <button onClick={() => void snapshot.refetch()}>Try again</button>}
    {session && <section className="panel">
      <h1>Sign in</h1>
      {session.localLoginEnabled ? <form onSubmit={(event) => submit(event, async (values) => {
        await api("/api/auth/local", { name: text(values, "name") });
        switchMode("participant");
      }, "Signed in.")}>
        <p>Local sign-in creates a new test user.</p>
        <label>Your name<input name="name" required maxLength={100} autoComplete="name" /></label>
        <button disabled={busy}>Continue <ArrowRight size={16} /></button>
      </form> : <p>Sign-in is currently unavailable.</p>}
    </section>}
  </main>;

  const active = entries.filter((entry) => activeStatuses.includes(entry.status));
  const offers = entries.flatMap((entry) => entry.status === "OFFERED" && entry.offer ? [{ ...entry, offer: entry.offer }] : []);
  const published = events.filter((item) => item.status === "PUBLISHED");
  const upcoming = published.filter((item) => item.club_id === selectedClubId && Date.parse(item.starts_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const clubEvents = events.filter((item) => item.club_id === selectedClubId);
  const selected = (currentMode === "participant" ? published : clubEvents).find((item) => item.id === selectedId);
  const title = currentPage === "home" ? "Your home" : currentPage === "entries" ? "My entries" :
    currentPage === "settings" ? "Your settings" : currentPage === "manage" ? "Event setup" :
    currentMode === "organizer" ? "Your events" : "Discover events";

  function respond(offerId: string, action: "accept" | "decline") {
    void perform(async () => { await api(`/api/offers/${offerId}/${action}`, {}); },
      action === "accept" ? "Your place is confirmed." : "Offer declined.");
  }

  function cancelEntry(eventId: string) {
    void perform(async () => {
      await api(`/api/events/${eventId}/entries/me`, undefined, { method: "DELETE" });
    }, "Entry cancelled.");
  }

  function cards(list: Event[]) {
    return list.length ? <div className="events">{list.map((item) => <EventCard key={item.id} event={item}
      entry={active.find((entry) => entry.event_id === item.id)} now={now}
      onView={() => { navigate("events"); setSelectedId(item.id); }} />)}</div> :
      <p className="panel muted">No events to show yet.</p>;
  }

  return <Workspace key={session.user.id} session={{ ...session, user: session.user }} clubId={selectedClubId}
    onClub={(id) => { setClubId(id); switchMode("participant"); }} mode={currentMode} onMode={switchMode}
    page={currentPage} onPage={navigate} activeCount={active.length} notifications={notifications} busy={busy}
    onLogout={() => void perform(async () => {
      await api("/api/auth/logout", {});
      client.setQueryData(workspaceKey, { session: { ...session, user: null, memberships: [] }, events: [], entries: [], notifications: [] });
      setClubId("");
      switchMode("participant");
    }, "Signed out.")}>
    <div className="page-heading"><h1>{selected ? selected.title : title}</h1>
      {currentMode === "organizer" && currentPage === "events" && !selected && <button onClick={() => navigate("manage")}>Create event <ArrowRight size={16} /></button>}
    </div>
    {feedbackPanel}
    {currentPage === "home" && <>
      <HomeHero firstName={session.user.name.trim().split(/\s+/)[0]} club={club?.name} next={upcoming[0]}
        onExplore={() => navigate("events")} onNext={() => { navigate("events"); setSelectedId(upcoming[0].id); }} />
      <HomeStats entries={active.length} offers={offers.filter((entry) => Date.parse(entry.offer.expires_at) > now).length}
        waiting={active.filter((entry) => entry.status === "WAITLISTED").length} events={upcoming.length} />
    </>}
    {(currentPage === "home" || currentPage === "entries") && offers.map((entry) =>
      <OfferBanner key={entry.offer.id} entry={entry} busy={busy} onRespond={respond} />
    )}
    {currentPage === "home" && <section>
      <div className="section-heading"><h2>Coming up at your club</h2><button className="text-button" onClick={() => navigate("events")}>Discover events <ArrowRight size={16} /></button></div>
      {cards(upcoming.slice(0, 3))}
    </section>}
    {currentPage === "entries" && <section className="panel">
      {entries.length === 0 && <p className="muted">You have no tournament entries yet.</p>}
      {entries.map((entry) => {
        const event = events.find((item) => item.id === entry.event_id);
        const cancellable = event?.status === "PUBLISHED" && !event.registration_closed &&
          Date.parse(event.registration_closes_at) > now && activeStatuses.includes(entry.status);
        return <article className="entry-row" key={entry.id}>
          <div><h3><Ticket size={17} /> {entry.event_title}</h3><p className="muted">{entryLabel(entry.status)}</p></div>
          {cancellable && <button className="secondary" disabled={busy} onClick={() => cancelEntry(entry.event_id)}>Cancel entry</button>}
        </article>;
      })}
    </section>}
    {currentPage === "settings" && <section className="panel">
          <h2>Your clubs</h2>
          <p className="identity">Your user ID <code>{session.user.id}</code></p>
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
              await api(`/api/clubs/${selectedClubId}/members`, { userId: text(values, "userId"), role: text(values, "role") });
            }, "Membership saved.")}>
              <label>User ID<input name="userId" required /></label>
              <label>Role<select name="role"><option value="MEMBER">Member</option><option value="ORGANIZER">Organizer</option></select></label>
              <button disabled={busy}>Save membership</button>
            </form>
          </details>}
        </section>}
        {currentPage === "manage" && canOrganize && <section className="panel">
          <h2>Organize an event</h2>
          <details><summary>Create a published template</summary>
            <form onSubmit={(event) => submit(event, async (values) => {
              await api(`/api/clubs/${selectedClubId}/templates`, { name: text(values, "name"), capacity: Number(values.get("capacity")) });
              const result = await api<{ templates: Template[] }>(`/api/clubs/${selectedClubId}/templates`);
              setTemplates(result.templates);
            }, "Template created.")}>
              <label>Template name<input name="name" required maxLength={100} /></label>
              <label>Places<input name="capacity" type="number" min="2" max="256" required defaultValue={16} /></label>
              <button disabled={busy}>Create template</button>
            </form>
          </details>
          {templates.length === 0 ? <p>Create a template to prepare your first event.</p> : <form onSubmit={(event) => submit(event, async (values) => {
            await api("/api/events", {
              clubId: selectedClubId, templateId: text(values, "templateId"), title: text(values, "title"), venue: text(values, "venue"),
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
    {currentPage === "events" && !selected && (currentMode === "participant" ? cards(published) :
      <section className="panel organizer-events">{clubEvents.length === 0 && <p className="muted">No events yet.</p>}
        {clubEvents.map((item) => <button key={item.id} className="event-row" onClick={() => setSelectedId(item.id)}>
          <CalendarDays size={18} /><strong>{item.title}</strong><span>{formatTime(item.starts_at)}</span>
          <span>{item.confirmed_count ?? 0} / {item.capacity}</span><span className={`badge ${item.status === "DRAFT" ? "neutral" : ""}`}>{item.status === "DRAFT" ? "Draft" : "Published"}</span>
        </button>)}
      </section>
    )}
    {currentPage === "events" && selected && <section>
      <button className="text-button back" onClick={() => navigate("events")}><ArrowLeft size={16} /> All events</button>
      {[selected].map((item) => {
          const isMember = session?.memberships.some((membership) => membership.club_id === item.club_id);
          const ownEntry = entries.find((entry) => entry.event_id === item.id);
          const hasEntry = ownEntry && activeStatuses.includes(ownEntry.status);
          const registrationOpen = item.status === "PUBLISHED" && !item.registration_closed && Date.parse(item.registration_closes_at) > now;
          const hasSpace = (item.confirmed_count ?? 0) + (item.offered_count ?? 0) < item.capacity;
          const canManage = session?.memberships.some((membership) => membership.club_id === item.club_id && ["OWNER", "ORGANIZER"].includes(membership.role));
          return <article className="panel" key={item.id}>
          <h3>{item.title}</h3>
          <p>{item.venue} · {item.capacity} places</p>
          <p>Starts {new Date(item.starts_at).toLocaleString()}</p>
          <p>{item.status === "DRAFT" ? "Draft" : registrationOpen ? "Registration open" : "Registration closed"}</p>
          {item.status !== "DRAFT" && <>
            <p>{item.confirmed_count ?? 0} confirmed · {item.offered_count ?? 0} reserved offers · {item.waitlisted_count ?? 0} waiting</p>
            <p>Registration closes {formatTime(item.registration_closes_at)}</p>
            {registrationOpen && session?.user && !isMember && <p>Club membership is required to enter. Contact the club organizer.</p>}
            {hasEntry && <p>Your entry · {entryLabel(ownEntry.status)}</p>}
            {registrationOpen && hasEntry && <button className="secondary" disabled={busy} onClick={() => cancelEntry(item.id)}>Cancel entry</button>}
            {registrationOpen && isMember && !hasEntry && <button disabled={busy} onClick={() => {
              void perform(async () => { await api(`/api/events/${item.id}/${hasSpace ? "entries" : "waitlist"}`, {}); }, hasSpace ? "Your place is confirmed." : "You joined the waitlist.");
            }}>{hasSpace ? "Register" : "Join waitlist"}</button>}
          </>}
          {item.status === "DRAFT" && session?.memberships.some((membership) => membership.club_id === item.club_id && ["OWNER", "ORGANIZER"].includes(membership.role)) && <button disabled={busy} onClick={() => {
            void perform(async () => { await api(`/api/events/${item.id}/publish`, {}); }, "Event published.");
          }}>Publish event</button>}
          {currentMode === "organizer" && canManage && <button className="secondary" disabled={busy} onClick={() => setRosterEventId(item.id)}>View entrants and waitlist</button>}
        </article>;
      })}
    </section>}
      {rosterEventId && session?.user && <section className="panel">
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
  </Workspace>;
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}><App /></QueryClientProvider>
);
