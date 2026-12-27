import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { clampBracketScale, MIN_BRACKET_SCALE, pinchBracketAt, zoomBracketAt, type BracketPoint as Position, type BracketView as View } from "../../../shared/domain/bracket-view";
import { translator, type Language } from "../i18n";
import type { BracketMatch } from "../../../shared/types";

const CARD_WIDTH = 206;
const CARD_HEIGHT = 112;
const COLUMN_GAP = 62;
const ROW_GAP = 24;
const TOP = 64;
const LEFT = 34;
interface PanGesture {
  start: Position;
  origin: View;
  targetMatchId?: string;
}

interface PinchGesture {
  startDistance: number;
  startScale: number;
  anchor: Position;
}

interface Route {
  id: string;
  kind: "winner" | "loser";
  d: string;
  bounds: { left: number; right: number; top: number; bottom: number };
}

function destinationLabel(match: BracketMatch, kind: "winner" | "loser") {
  const destination = kind === "winner" ? match.winnerDestination : match.loserDestination;
  if (destination.type === "match") return `#${destination.matchNumber}`;
  return destination.place ? `P${destination.place}` : "—";
}

const knownPlayer = (name: string) => name !== "TBD" && name !== "Walk Over";

function MatchTile({ match, selected, organizer, onSelect, onStart }: {
  match: BracketMatch;
  selected: boolean;
  organizer?: boolean;
  onSelect?: (match: BracketMatch) => void;
  onStart?: (match: BracketMatch) => void;
}) {
  const winnerA = match.playerA.score > match.playerB.score;
  const winnerB = match.playerB.score > match.playerA.score;
  const paired = knownPlayer(match.playerA.name) && knownPlayer(match.playerB.name);
  const visualStatus = match.status === "playing" ? "playing" : paired && match.status !== "completed" ? "ready" : "idle";
  return (
    <div className={`bracket-match ${visualStatus} ${selected ? "selected" : ""}`} data-match-id={match.id} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") onSelect?.(match); }}>
      <span className="match-number">#{match.number}<em>{match.synthetic ? "bye" : match.status}</em></span>
      <span className={winnerA ? "winner" : ""}><b>{match.playerA.name}</b><strong>{match.synthetic ? "" : match.playerA.score}</strong></span>
      <span className={winnerB ? "winner" : ""}><b>{match.playerB.name}</b><strong>{match.synthetic ? "" : match.playerB.score}</strong></span>
      <small><span className="bracket-destinations"><i>W → {destinationLabel(match, "winner")}</i><span aria-hidden="true">|</span><i>L → {destinationLabel(match, "loser")}</i></span>{organizer && visualStatus === "ready" && <button className="bracket-match-action" onClick={(event) => { event.stopPropagation(); onStart?.(match); }}>Start</button>}{match.tableNumber && visualStatus === "playing" && <b>T{match.tableNumber}</b>}</small>
    </div>
  );
}

export function BracketCanvas({ matches, selectedId, organizer, language, onSelect, onStart }: {
  matches: BracketMatch[];
  selectedId?: string;
  organizer?: boolean;
  language: Language;
  onSelect?: (match: BracketMatch) => void;
  onStart?: (match: BracketMatch) => void;
}) {
  const t = useMemo(() => translator(language), [language]);
  const viewport = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Position>());
  const pan = useRef<PanGesture | undefined>(undefined);
  const pinch = useRef<PinchGesture | undefined>(undefined);
  const animationFrame = useRef<number | undefined>(undefined);
  const queuedView = useRef<View | undefined>(undefined);
  const [view, setView] = useState<View>({ x: 12, y: 16, scale: 0.76 });
  const viewRef = useRef(view);
  const [viewportSize, setViewportSize] = useState({ width: 400, height: 500 });
  const [isDragging, setDragging] = useState(false);
  const [isFullscreen, setFullscreen] = useState(false);

  const layout = useMemo(() => {
    const rounds = [...new Map(matches.map((match) => [match.roundCode, {
      code: match.roundCode,
      name: match.roundName,
      order: match.roundOrder,
    }])).values()].sort((a, b) => {
      const lowerA = a.code.match(/^LB(\d+)$/);
      const lowerB = b.code.match(/^LB(\d+)$/);
      if (lowerA && lowerB) return Number(lowerB[1]) - Number(lowerA[1]);
      if (lowerA) return -1;
      if (lowerB) return 1;
      const winnerOrder = (code: string) => code === "R1" ? 0 : code.startsWith("WB") ? Number(code.slice(2)) : 100;
      const winnerA = winnerOrder(a.code);
      const winnerB = winnerOrder(b.code);
      if (winnerA !== 100 || winnerB !== 100) return winnerA - winnerB;
      const playoffOrder = ["8F", "QF", "SF", "F"];
      return playoffOrder.indexOf(a.code) - playoffOrder.indexOf(b.code);
    });
    const maxInRound = Math.max(1, ...rounds.map((round) => matches.filter((match) => match.roundCode === round.code).length));
    const contentHeight = TOP + maxInRound * (CARD_HEIGHT + ROW_GAP) + 40;
    const positions = new Map<string, Position>();
    rounds.forEach((round, column) => {
      const roundMatches = matches.filter((match) => match.roundCode === round.code).sort((a, b) => a.number - b.number);
      const groupHeight = roundMatches.length * CARD_HEIGHT + Math.max(0, roundMatches.length - 1) * ROW_GAP;
      const startY = TOP + Math.max(0, (contentHeight - TOP - 40 - groupHeight) / 2);
      roundMatches.forEach((match, row) => positions.set(match.id, {
        x: LEFT + column * (CARD_WIDTH + COLUMN_GAP),
        y: startY + row * (CARD_HEIGHT + ROW_GAP),
      }));
    });
    return {
      rounds,
      positions,
      width: LEFT * 2 + rounds.length * CARD_WIDTH + Math.max(0, rounds.length - 1) * COLUMN_GAP,
      height: contentHeight,
    };
  }, [matches]);

  useEffect(() => {
    const openingColumn = Math.max(0, layout.rounds.findIndex((round) => round.code === "R1"));
    const next = { x: 18 - openingColumn * (CARD_WIDTH + COLUMN_GAP) * 0.76, y: 16, scale: 0.76 };
    viewRef.current = next;
    setView(next);
  }, [matches.length, matches[0]?.id]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => setViewportSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => {
    if (animationFrame.current !== undefined) cancelAnimationFrame(animationFrame.current);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    document.body.classList.add("bracket-fullscreen-open");
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.classList.remove("bracket-fullscreen-open");
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isFullscreen]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const handleWheel = (event: globalThis.WheelEvent) => {
      if (Math.abs(event.deltaY) < 0.01) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const current = queuedView.current ?? viewRef.current;
      const sensitivity = event.ctrlKey ? 0.01 : 0.0025;
      const anchorX = event.clientX - rect.left;
      const anchorY = event.clientY - rect.top;
      scheduleView(zoomBracketAt(current, current.scale * Math.exp(-event.deltaY * sensitivity), { x: anchorX, y: anchorY }));
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, []);

  const routes = useMemo<Route[]>(() => matches.flatMap((match) => {
    const from = layout.positions.get(match.id);
    if (!from) return [];
    return (["winner", "loser"] as const).flatMap((kind) => {
      const destination = kind === "winner" ? match.winnerDestination : match.loserDestination;
      if (destination.type !== "match" || !destination.matchId) return [];
      const destinationMatch = matches.find((candidate) => candidate.id === destination.matchId);
      if (match.stage === "losers" && destinationMatch?.stage === "playoff") return [];
      const to = layout.positions.get(destination.matchId);
      if (!to) return [];
      const movesRight = to.x >= from.x;
      const x1 = movesRight ? from.x + CARD_WIDTH : from.x;
      const y1 = from.y + (kind === "winner" ? 75 : 91);
      const x2 = movesRight ? to.x : to.x + CARD_WIDTH;
      const y2 = to.y + CARD_HEIGHT / 2;
      const middleX = x1 + (x2 - x1) / 2;
      return [{
        id: `${match.id}-${kind}`,
        kind,
        d: `M ${x1} ${y1} H ${middleX} V ${y2} H ${x2}`,
        bounds: {
          left: Math.min(x1, x2, middleX),
          right: Math.max(x1, x2, middleX),
          top: Math.min(y1, y2),
          bottom: Math.max(y1, y2),
        },
      }];
    });
  }), [layout, matches]);

  const visibleBounds = useMemo(() => {
    const overscan = 140 / view.scale;
    return {
      left: -view.x / view.scale - overscan,
      right: (viewportSize.width - view.x) / view.scale + overscan,
      top: -view.y / view.scale - overscan,
      bottom: (viewportSize.height - view.y) / view.scale + overscan,
    };
  }, [view, viewportSize]);

  const visibleMatches = useMemo(() => matches.filter((match) => {
    const position = layout.positions.get(match.id);
    if (!position) return false;
    return position.x + CARD_WIDTH >= visibleBounds.left
      && position.x <= visibleBounds.right
      && position.y + CARD_HEIGHT >= visibleBounds.top
      && position.y <= visibleBounds.bottom;
  }), [layout, matches, visibleBounds]);

  const visibleRoutes = useMemo(() => routes.filter((route) => route.bounds.right >= visibleBounds.left
    && route.bounds.left <= visibleBounds.right
    && route.bounds.bottom >= visibleBounds.top
    && route.bounds.top <= visibleBounds.bottom), [routes, visibleBounds]);

  const visibleRounds = useMemo(() => layout.rounds.map((round, column) => ({
    ...round,
    x: LEFT + column * (CARD_WIDTH + COLUMN_GAP),
  })).filter((round) => round.x + CARD_WIDTH >= visibleBounds.left
    && round.x <= visibleBounds.right
    && TOP >= visibleBounds.top
    && 0 <= visibleBounds.bottom), [layout.rounds, visibleBounds]);

  function cancelQueuedView() {
    if (animationFrame.current !== undefined) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = undefined;
    queuedView.current = undefined;
  }

  function scheduleView(nextView: View) {
    queuedView.current = nextView;
    if (animationFrame.current !== undefined) return;
    animationFrame.current = requestAnimationFrame(() => {
      animationFrame.current = undefined;
      const next = queuedView.current;
      queuedView.current = undefined;
      if (next) {
        viewRef.current = next;
        setView(next);
      }
    });
  }

  function zoom(delta: number) {
    const current = queuedView.current ?? viewRef.current;
    const scale = clampBracketScale(current.scale + delta);
    const anchorX = viewportSize.width / 2;
    const anchorY = viewportSize.height / 2;
    cancelQueuedView();
    const next = zoomBracketAt(current, scale, { x: anchorX, y: anchorY });
    viewRef.current = next;
    setView(next);
  }

  function fit() {
    const width = viewport.current?.clientWidth ?? 400;
    const height = viewport.current?.clientHeight ?? 500;
    const scale = Math.min(0.9, Math.max(MIN_BRACKET_SCALE, Math.min((width - 28) / layout.width, (height - 28) / layout.height)));
    cancelQueuedView();
    const next = { x: 14, y: 18, scale };
    viewRef.current = next;
    setView(next);
  }

  function beginPan(point: Position, targetMatchId?: string) {
    pan.current = { start: point, origin: queuedView.current ?? viewRef.current, targetMatchId };
    pinch.current = undefined;
  }

  function beginPinch(element: HTMLDivElement) {
    const [first, second] = [...pointers.current.values()];
    if (!first || !second) return;
    const rect = element.getBoundingClientRect();
    const center = { x: (first.x + second.x) / 2 - rect.left, y: (first.y + second.y) / 2 - rect.top };
    const current = queuedView.current ?? viewRef.current;
    pinch.current = {
      startDistance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
      startScale: current.scale,
      anchor: { x: (center.x - current.x) / current.scale, y: (center.y - current.y) / current.scale },
    };
    pan.current = undefined;
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.closest(".bracket-controls, .bracket-fullscreen-toggle, .bracket-match-action")) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2) beginPinch(event.currentTarget);
    else beginPan({ x: event.clientX, y: event.clientY }, target.closest<HTMLElement>(".bracket-match")?.dataset.matchId);
    setDragging(true);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    event.preventDefault();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2) {
      if (!pinch.current) beginPinch(event.currentTarget);
      const gesture = pinch.current;
      const [first, second] = [...pointers.current.values()];
      if (!gesture || !first || !second) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const center = { x: (first.x + second.x) / 2 - rect.left, y: (first.y + second.y) / 2 - rect.top };
      const distance = Math.max(1, Math.hypot(second.x - first.x, second.y - first.y));
      scheduleView(pinchBracketAt(gesture.startScale, gesture.startDistance, distance, gesture.anchor, center));
      return;
    }
    const gesture = pan.current;
    if (!gesture) {
      beginPan({ x: event.clientX, y: event.clientY });
      return;
    }
    scheduleView({
      scale: gesture.origin.scale,
      x: gesture.origin.x + event.clientX - gesture.start.x,
      y: gesture.origin.y + event.clientY - gesture.start.y,
    });
  }

  function pointerUp(event: PointerEvent<HTMLDivElement>) {
    const gesture = pan.current;
    const tappedMatchId = pointers.current.size === 1 && gesture?.targetMatchId
      && Math.hypot(event.clientX - gesture.start.x, event.clientY - gesture.start.y) < 7
      ? gesture.targetMatchId
      : undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    pointers.current.delete(event.pointerId);
    if (pointers.current.size >= 2) beginPinch(event.currentTarget);
    else if (pointers.current.size === 1) beginPan([...pointers.current.values()][0]);
    else {
      pan.current = undefined;
      pinch.current = undefined;
      setDragging(false);
    }
    if (tappedMatchId) {
      const tappedMatch = matches.find((match) => match.id === tappedMatchId);
      if (tappedMatch) onSelect?.(tappedMatch);
    }
  }

  return (
    <div
      ref={viewport}
      className={`bracket-viewport ${isDragging ? "dragging" : ""} ${isFullscreen ? "fullscreen" : ""}`}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={pointerUp}
    >
      <button className="bracket-fullscreen-toggle" onClick={(event) => { event.stopPropagation(); setFullscreen((current) => !current); }} aria-label={t(isFullscreen ? "exitFullscreen" : "enterFullscreen")}>
        <span aria-hidden="true">{isFullscreen ? "↙" : "⛶"}</span>{t(isFullscreen ? "exitFullscreen" : "enterFullscreen")}
      </button>
      <div className="bracket-controls">
        <button onClick={() => zoom(-0.1)} aria-label={t("zoomOut")}>−</button>
        <span>{Math.round(view.scale * 100)}%</span>
        <button onClick={() => zoom(0.1)} aria-label={t("zoomIn")}>+</button>
        <button className="fit-button" onClick={fit}>{t("fitBracket")}</button>
      </div>
      <div className="canvas-help">{t("bracketPanHelp")}</div>
      <div className="bracket-canvas">
        {visibleRounds.map((round) => (
          <div className="round-heading" key={round.code} style={{ width: CARD_WIDTH, transform: `translate(${view.x + round.x * view.scale}px, ${view.y + 20 * view.scale}px) scale(${view.scale})` }}>
            <span>{round.code}</span><strong>{round.name}</strong>
          </div>
        ))}
        <svg
          className="bracket-routes"
          width="100%"
          height="100%"
          viewBox={`${-view.x / view.scale} ${-view.y / view.scale} ${viewportSize.width / view.scale} ${viewportSize.height / view.scale}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {visibleRoutes.map((route) => <path key={route.id} d={route.d} className={route.kind} />)}
        </svg>
        {visibleMatches.map((match) => {
          const position = layout.positions.get(match.id);
          if (!position) return null;
          return <div className="match-position" key={match.id} style={{ transform: `translate(${view.x + position.x * view.scale}px, ${view.y + position.y * view.scale}px) scale(${view.scale})` }}><MatchTile match={match} selected={selectedId === match.id} organizer={organizer} onSelect={onSelect} onStart={onStart} /></div>;
        })}
      </div>
    </div>
  );
}
