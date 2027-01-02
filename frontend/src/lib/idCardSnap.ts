// Positioning maths for the ID card designer: placing an element on the card and Canva-style snapping.
// Elements are stored in % of the card, but everything here works in mm, so both directions and rotation behave the same.
import type { IdEl } from "./idCard";

export type HPos = "left" | "center" | "right";
export type VPos = "top" | "middle" | "bottom";
type Box = Pick<IdEl, "x" | "y" | "w" | "h" | "rotate">;
type Dims = { w: number; h: number };
type Axis = "x" | "y";

/** A guide line: `axis` "x" is a vertical line at `at`, running from `from` to `to`. All in % of the card. */
export type Guide = { axis: Axis; at: number; from: number; to: number };

const r2 = (n: number) => Math.round(n * 100) / 100;
const EPS = 0.03; // mm; below this two edges count as lined up (stored values have 2 decimals)

/** Centre and half size (mm) of what is seen on the card, so a rotated element lines up by its visible edges. */
function visual(el: Box, d: Dims) {
  const w = (el.w / 100) * d.w;
  const h = (el.h / 100) * d.h;
  const a = ((el.rotate || 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(a));
  const sin = Math.abs(Math.sin(a));
  return {
    x: { c: (el.x / 100) * d.w + w / 2, half: (w * cos + h * sin) / 2 },
    y: { c: (el.y / 100) * d.h + h / 2, half: (w * sin + h * cos) / 2 },
  };
}

/** x and/or y that put the element at a place on the card, `gap` mm away from the edges. */
export function placeOnCard(el: Box, d: Dims, pos: { h?: HPos; v?: VPos }, gap: number): { x?: number; y?: number } {
  const b = visual(el, d);
  const centre = (size: number, half: number, p: 0 | 1 | 2) =>
    p === 1 ? size / 2 : p === 0 ? gap + half : size - gap - half;
  const out: { x?: number; y?: number } = {};
  if (pos.h) {
    const c = centre(d.w, b.x.half, pos.h === "left" ? 0 : pos.h === "center" ? 1 : 2);
    out.x = r2(el.x + ((c - b.x.c) / d.w) * 100);
  }
  if (pos.v) {
    const c = centre(d.h, b.y.half, pos.v === "top" ? 0 : pos.v === "middle" ? 1 : 2);
    out.y = r2(el.y + ((c - b.y.c) / d.h) * 100);
  }
  return out;
}

/** Lines on one axis that an edge or centre can stick to: the card's own, then those of the other elements. */
function lines(axis: Axis, d: Dims, others: Box[], gap: number) {
  const size = axis === "x" ? d.w : d.h;
  const cross = axis === "x" ? "y" : "x";
  const card = [size / 2, 0, size, ...(gap > 0 ? [gap, size - gap] : [])].map((at) => ({ at, span: null as null | [number, number] }));
  const rest = others.flatMap((o) => {
    const b = visual(o, d);
    const span: [number, number] = [b[cross].c - b[cross].half, b[cross].c + b[cross].half];
    return [b[axis].c, b[axis].c - b[axis].half, b[axis].c + b[axis].half].map((at) => ({ at, span }));
  });
  return [...card, ...rest];
}

/** Shift (mm) that brings the nearest anchor onto the nearest line, or 0 when none is within `tol`. */
function pull(anchors: number[], targets: { at: number }[], tol: number) {
  let best = 0;
  let dist = tol;
  let hit = false;
  for (const t of targets)
    for (const a of anchors) {
      const gap = Math.abs(t.at - a);
      if (gap < dist || (!hit && gap <= dist)) {
        dist = gap;
        best = t.at - a;
        hit = true;
      }
    }
  return best;
}

/** Every line the element is on right now. One guide per position, long enough to reach all elements on it. */
export function guidesFor(el: Box, d: Dims, others: Box[], gap: number): Guide[] {
  const me = visual(el, d);
  const out: Guide[] = [];
  for (const axis of ["x", "y"] as const) {
    const cross = axis === "x" ? "y" : "x";
    const size = axis === "x" ? d.w : d.h;
    const crossSize = axis === "x" ? d.h : d.w;
    const anchors = [me[axis].c, me[axis].c - me[axis].half, me[axis].c + me[axis].half];
    const found: { at: number; from: number; to: number }[] = [];
    for (const t of lines(axis, d, others, gap)) {
      if (!anchors.some((a) => Math.abs(a - t.at) <= EPS)) continue;
      const from = t.span ? Math.min(t.span[0], me[cross].c - me[cross].half) : 0;
      const to = t.span ? Math.max(t.span[1], me[cross].c + me[cross].half) : crossSize;
      const same = found.find((f) => Math.abs(f.at - t.at) <= EPS);
      if (same) {
        same.from = Math.min(same.from, from);
        same.to = Math.max(same.to, to);
      } else found.push({ at: t.at, from, to });
    }
    for (const f of found)
      out.push({ axis, at: (f.at / size) * 100, from: (f.from / crossSize) * 100, to: (f.to / crossSize) * 100 });
  }
  return out;
}

/** Sticks a moved element to nearby lines. `tol` is in mm. */
export function snapMove(el: Box, d: Dims, others: Box[], gap: number, tol: number): { x: number; y: number } {
  const b = visual(el, d);
  const shift = (axis: Axis) =>
    pull([b[axis].c, b[axis].c - b[axis].half, b[axis].c + b[axis].half], lines(axis, d, others, gap), tol);
  return { x: r2(el.x + (shift("x") / d.w) * 100), y: r2(el.y + (shift("y") / d.h) * 100) };
}

/** Sticks the dragged right / bottom edge to nearby lines. A rotated element is left alone: its edges are not upright. */
export function snapResize(el: Box, d: Dims, others: Box[], gap: number, tol: number): { w: number; h: number } {
  if (el.rotate) return { w: el.w, h: el.h };
  const b = visual(el, d);
  const shift = (axis: Axis) => pull([b[axis].c + b[axis].half], lines(axis, d, others, gap), tol);
  return {
    w: Math.max(0.5, r2(el.w + (shift("x") / d.w) * 100)),
    h: Math.max(0.5, r2(el.h + (shift("y") / d.h) * 100)),
  };
}
