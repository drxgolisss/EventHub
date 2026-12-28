import { useEffect, useState } from "react";
import { ArrowRight, CalendarDays, Check, Clock3, MapPin, Ticket, Users } from "lucide-react";
import type { EventRecord, ParticipantEntry } from "../../shared/api";
import { CourtArt, formatTime } from "./workspace";

export function OfferBanner({ entry, busy, onRespond }: {
  entry: ParticipantEntry & { offer: NonNullable<ParticipantEntry["offer"]> };
  busy: boolean;
  onRespond: (offerId: string, action: "accept" | "decline") => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(entry.offer.expires_at) - now) / 1000));
  const remaining = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return <article className="offer">
    <span className="offer-icon"><Ticket size={22} /></span>
    <div className="offer-copy">
      <div className="offer-meta"><span className="eyebrow">Place offer</span><span className="offer-time"><Clock3 size={14} />{seconds > 0 ? `Expires in ${remaining}` : "Offer expired"}</span></div>
      <h2>{entry.event_title}</h2>
      <p>{seconds > 0 ? "A place opened up for you. Accept it to confirm your entry." : "The deadline for accepting this place has passed."}</p>
    </div>
    <div className="actions">
      <button className="secondary" disabled={busy || seconds === 0} onClick={() => onRespond(entry.offer.id, "decline")}>Decline</button>
      <button disabled={busy || seconds === 0} onClick={() => onRespond(entry.offer.id, "accept")}><Check size={17} /> Accept place</button>
    </div>
  </article>;
}

export function EventCard({ event, entry, now, onView }: {
  event: EventRecord; entry?: ParticipantEntry; now: number; onView: () => void;
}) {
  const filled = (event.confirmed_count ?? 0) + (event.offered_count ?? 0);
  const closed = event.registration_closed || Date.parse(event.registration_closes_at) <= now;
  const status = closed ? "Registration closed" : filled >= event.capacity ? "Waitlist open" : "Places available";
  const entryStatus = entry?.status === "CONFIRMED" ? "Confirmed" : entry?.status === "WAITLISTED" ? "On the waitlist" : entry?.status === "OFFERED" ? "Place offered" : undefined;
  return <article className="event-card">
    <div className="event-cover">
      <CourtArt small />
      <span className={`badge ${closed ? "neutral" : filled >= event.capacity ? "warm" : ""}`}>{status}</span>
    </div>
    <div className="event-body">
      <h3>{event.title}</h3>
      <p className="metadata"><CalendarDays size={16} /><time dateTime={event.starts_at}>{formatTime(event.starts_at)}</time></p>
      <p className="metadata"><MapPin size={16} />{event.venue}</p>
      <div className="event-footer"><span>{entryStatus ?? `${filled} / ${event.capacity} places filled`}</span><button className="secondary" onClick={onView}>View event <ArrowRight size={15} /></button></div>
    </div>
  </article>;
}

export function HomeHero({ firstName, club, next, onExplore, onNext }: {
  firstName: string; club?: string; next?: EventRecord; onExplore: () => void; onNext: () => void;
}) {
  return <section className="hero">
    <div className="hero-copy">
      <p className="eyebrow">{club ?? "Your clubhouse"}</p>
      <h2>Welcome, {firstName}.</h2>
      <p>{next ? `Up next · ${next.title}` : "Find an event and manage your entries from your clubhouse."}</p>
      <button onClick={next ? onNext : onExplore}>{next ? "View next event" : "Explore events"} <ArrowRight size={17} /></button>
    </div>
    <CourtArt />
  </section>;
}

export function HomeStats({ entries, offers, waiting, events }: { entries: number; offers: number; waiting: number; events: number }) {
  const metrics = [
    { label: "Active entries", value: entries, icon: Ticket },
    { label: "Offers to respond to", value: offers, icon: Clock3 },
    { label: "Waitlisted entries", value: waiting, icon: Users },
    { label: "Upcoming events", value: events, icon: CalendarDays },
  ];
  return <div className="metrics" aria-label="Your activity">{metrics.map(({ label, value, icon: Icon }) =>
    <div className="metric" key={label}><Icon size={18} /><strong>{value}</strong><span>{label}</span></div>
  )}</div>;
}
