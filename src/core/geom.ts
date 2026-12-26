// Geometry for sticky connectors: where an edge should attach to a box border.
export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Side = 'top' | 'bottom' | 'left' | 'right' | 'auto';

export const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** The point on rect `r`'s border where a ray from inside it toward `to` exits. */
export function borderToward(r: Rect, to: Pt, from = center(r)): Pt {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  if (dx === 0 && dy === 0) return from;
  // scale so the ray just reaches the nearest edge
  const sx = dx !== 0 ? (r.x + (dx > 0 ? r.w : 0) - from.x) / dx : Infinity;
  const sy = dy !== 0 ? (r.y + (dy > 0 ? r.h : 0) - from.y) / dy : Infinity;
  const s = Math.min(sx, sy);
  return { x: from.x + dx * s, y: from.y + dy * s };
}

/** Midpoint of a named side (with optional 0..1 offset along that side). */
export function sideMid(r: Rect, side: Exclude<Side, 'auto'>, t = 0.5): Pt {
  switch (side) {
    case 'top':
      return { x: r.x + r.w * t, y: r.y };
    case 'bottom':
      return { x: r.x + r.w * t, y: r.y + r.h };
    case 'left':
      return { x: r.x, y: r.y + r.h * t };
    case 'right':
      return { x: r.x + r.w, y: r.y + r.h * t };
  }
}

/** Unit perpendicular to a->b (for offsetting a label off the line). */
export function perp(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    len = Math.hypot(dx, dy) || 1;
  return { x: -dy / len, y: dx / len };
}
