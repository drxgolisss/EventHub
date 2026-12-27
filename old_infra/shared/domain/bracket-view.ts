export const MIN_BRACKET_SCALE = 0.16;
export const MAX_BRACKET_SCALE = 1.25;

export interface BracketPoint {
  x: number;
  y: number;
}

export interface BracketView {
  x: number;
  y: number;
  scale: number;
}

export function clampBracketScale(scale: number) {
  return Math.min(MAX_BRACKET_SCALE, Math.max(MIN_BRACKET_SCALE, scale));
}

export function zoomBracketAt(current: BracketView, requestedScale: number, anchor: BracketPoint): BracketView {
  const scale = clampBracketScale(requestedScale);
  return {
    scale,
    x: anchor.x - ((anchor.x - current.x) / current.scale) * scale,
    y: anchor.y - ((anchor.y - current.y) / current.scale) * scale,
  };
}

export function pinchBracketAt(startScale: number, startDistance: number, distance: number, anchor: BracketPoint, center: BracketPoint): BracketView {
  const scale = clampBracketScale(startScale * distance / Math.max(1, startDistance));
  return { scale, x: center.x - anchor.x * scale, y: center.y - anchor.y * scale };
}
