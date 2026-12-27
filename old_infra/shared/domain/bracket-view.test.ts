import { describe, expect, it } from "vitest";
import { MAX_BRACKET_SCALE, MIN_BRACKET_SCALE, pinchBracketAt, zoomBracketAt } from "./bracket-view";

describe("bracket gestures", () => {
  it("zooms around the trackpad cursor without moving its bracket point", () => {
    const next = zoomBracketAt({ x: 10, y: 20, scale: 0.5 }, 1, { x: 110, y: 120 });
    expect(next).toEqual({ x: -90, y: -80, scale: 1 });
  });

  it("combines phone pinch zoom and two-finger movement", () => {
    const next = pinchBracketAt(0.5, 100, 200, { x: 200, y: 300 }, { x: 250, y: 350 });
    expect(next).toEqual({ x: 50, y: 50, scale: 1 });
  });

  it("keeps every gesture inside the supported zoom range", () => {
    expect(zoomBracketAt({ x: 0, y: 0, scale: 1 }, 10, { x: 0, y: 0 }).scale).toBe(MAX_BRACKET_SCALE);
    expect(pinchBracketAt(0.2, 100, 1, { x: 0, y: 0 }, { x: 0, y: 0 }).scale).toBe(MIN_BRACKET_SCALE);
  });
});
