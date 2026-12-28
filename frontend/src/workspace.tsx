import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Bell, CalendarDays, ChevronDown, ChevronRight, Flag, LayoutGrid, LogOut, Settings, ShieldCheck, Ticket, Users } from "lucide-react";
import type { EntryNotification, MeResponse } from "../../shared/api";

export type Page = "home" | "events" | "entries" | "settings" | "manage";
export type Mode = "participant" | "organizer";
export const formatTime = (instant: string) => new Date(instant).toLocaleString(undefined, {
  dateStyle: "medium", timeStyle: "short",
});

export function Brand() {
  return <div className="brand"><svg viewBox="0 0 40 40" aria-hidden="true">
    <rect width="40" height="40" rx="11" fill="var(--accent)" />
    <path d="M11 13h18v14H11zM20 13v14m-9-9h5m8 4h5" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" />
    <circle cx="20" cy="20" r="2.8" fill="var(--accent)" stroke="#fff" strokeWidth="1.5" />
  </svg><span>Event<span className="brand-hub">Hub</span></span></div>;
}

export function CourtArt({ small = false }: { small?: boolean }) {
  return <svg className={small ? "court-card" : "court-hero"} viewBox="0 0 480 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="480" height="240" fill="#d0dfcb" />
    <path d="M175-25H530L378 270H23Z" fill="#9eb69a" />
    <path d="M187 8H474L359 232H72Z M170 41H457 M89 199H376 M130 120H416 M331 8L216 232" fill="none" stroke="#eff4df" strokeWidth="2" />
    <path d="M119 143H405L417 119H131Z" fill="#1c4435" opacity=".19" />
    <path d="M130 120H417" stroke="#f7f6f2" strokeWidth="3" />
    <g transform="translate(316 86) rotate(34)">
      <ellipse cx="5" cy="6" rx="41" ry="56" fill="#1c4435" opacity=".2" />
      <ellipse rx="39" ry="54" fill="#edeccd" stroke="#315847" strokeWidth="7" />
      <path d="M-26-32h52m-60 16h68m-70 16h72m-70 16h68m-60 16h52M-23-37v74m15-85v96M8-48v96m15-85v74" stroke="#829b78" opacity=".8" />
      <path d="M0 56v49" stroke="#e19764" strokeWidth="10" strokeLinecap="round" />
      <path d="M0 91v30" stroke="#315847" strokeWidth="13" strokeLinecap="round" />
    </g>
    <circle cx="353" cy="172" r="14" fill="#edc97e" />
    <path d="M345 161q14 6 16 22" fill="none" stroke="#fff3cd" strokeWidth="2" />
  </svg>;
}

export function Workspace({ session, clubId, onClub, mode, onMode, page, onPage, activeCount, notifications, busy, onLogout, children }: {
  session: MeResponse & { user: NonNullable<MeResponse["user"]> };
  clubId: string; onClub: (id: string) => void; mode: Mode; onMode: (mode: Mode) => void;
  page: Page; onPage: (page: Page) => void; activeCount: number;
  notifications: EntryNotification[]; busy: boolean; onLogout: () => void; children: ReactNode;
}) {
  const club = session.memberships.find((item) => item.club_id === clubId);
  const canOrganize = club?.role === "OWNER" || club?.role === "ORGANIZER";
  const navigation = mode === "participant" ? [
    { id: "home", label: "Your home", icon: LayoutGrid },
    { id: "events", label: "Discover events", icon: CalendarDays },
    { id: "entries", label: "My entries", icon: Ticket },
  ] as const : [
    { id: "events", label: "Events", icon: CalendarDays },
    { id: "manage", label: "Event setup", icon: Flag },
  ] as const;
  const title = page === "settings" ? "Settings" : navigation.find((item) => item.id === page)?.label;
  const initials = session.user.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toUpperCase();
  const storageKey = "eventhub:notifications:" + session.user.id;
  const [lastSeen, setLastSeen] = useState(() => {
    try { return Number(localStorage.getItem(storageKey)) || 0; } catch { return 0; }
  });
  const [open, setOpen] = useState<"inbox" | "account">();
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const latest = Math.max(0, ...notifications.map((item) => Number(item.id)));
  const unread = notifications.filter((item) => Number(item.id) > lastSeen).length;

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (!popover.current?.contains(event.target) && !trigger.current?.contains(event.target)) setOpen(undefined);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(undefined);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function showInbox() {
    setOpen(open === "inbox" ? undefined : "inbox");
    if (latest > lastSeen) {
      setLastSeen(latest);
      try { localStorage.setItem(storageKey, String(latest)); } catch { /* Storage is optional. */ }
    }
  }

  return <div className="app-shell">
    <a className="skip-link" href="#workspace-main">Skip to content</a>
    <aside className="sidebar">
      <Brand />
      <div className="club-picker">
        <span className="club-icon"><Flag size={19} /></span>
        <div>{session.memberships.length > 1 ?
          <select aria-label="Current club" disabled={busy} value={clubId} onChange={(event) => onClub(event.target.value)}>
            {session.memberships.map((item) => <option key={item.club_id} value={item.club_id}>{item.name}</option>)}
          </select> : <strong>{club?.name ?? "Your workspace"}</strong>}
          <small>{mode === "organizer" ? "Organizer workspace" : club ? "Member workspace" : "No club selected"}</small>
        </div>
      </div>
      <nav aria-label="Workspace">
        <p className="eyebrow">{mode === "participant" ? "Your clubhouse" : "Workspace"}</p>
        {navigation.map(({ id, label, icon: Icon }) => <button key={id} className="nav-item" aria-current={page === id ? "page" : undefined} onClick={() => onPage(id)}>
          <Icon size={18} /><span>{label}</span>{id === "entries" && activeCount > 0 && <span className="nav-count">{activeCount}</span>}
        </button>)}
      </nav>
      <button className="nav-item settings-link" aria-current={page === "settings" ? "page" : undefined} onClick={() => onPage("settings")}><Settings size={18} /> Settings</button>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{title}</strong></div>
        <div className="top-actions">
          <div className="switcher" role="group" aria-label="Workspace mode">
            <button disabled={!canOrganize} aria-pressed={mode === "organizer"} onClick={() => onMode("organizer")}><ShieldCheck size={16} /> Admin / Organizer</button>
            <button aria-pressed={mode === "participant"} onClick={() => onMode("participant")}><Users size={16} /> Participant</button>
          </div>
          <div className="top-control">
            <button ref={open === "inbox" ? trigger : undefined} className="icon-button" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open === "inbox"} onClick={showInbox}>
              <Bell size={21} />{unread > 0 && <span className="unread-dot" />}
            </button>
            {open === "inbox" && <div ref={popover} className="popover inbox" aria-label="Notifications">
              <h2>Notifications</h2>
              {notifications.length ? <ul>{notifications.map((item) => <li key={item.id}>
                <p>{item.message}</p><time dateTime={item.created_at}>{formatTime(item.created_at)}</time>
              </li>)}</ul> : <p className="muted">You're all caught up.</p>}
              <button className="text-button" onClick={() => { onMode("participant"); onPage("entries"); setOpen(undefined); }}>View my entries <ArrowRight size={16} /></button>
            </div>}
          </div>
          <div className="top-control account-control">
            <button ref={open === "account" ? trigger : undefined} className="account" aria-label={`Account for ${session.user.name}`} aria-expanded={open === "account"} onClick={() => setOpen(open === "account" ? undefined : "account")}>
              <span className="avatar">{initials}</span><span className="account-name"><strong>{session.user.name}</strong><small>{club?.role === "OWNER" ? "Club owner" : canOrganize ? "Club organizer" : club ? "Club member" : "Participant"}</small></span><ChevronDown size={14} />
            </button>
            {open === "account" && <div ref={popover} className="popover"><button className="text-button" disabled={busy} onClick={() => { setOpen(undefined); onLogout(); }}><LogOut size={17} /> Sign out</button></div>}
          </div>
        </div>
      </header>
      <main id="workspace-main" className="content" tabIndex={-1}>{children}</main>
    </div>
  </div>;
}
