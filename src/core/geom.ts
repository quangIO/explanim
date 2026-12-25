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

/** The point on rect `r`'s border where a ray from its center toward `to` exits. */
export function borderToward(r: Rect, to: Pt): Pt {
  const c = center(r);
  const dx = to.x - c.x,
    dy = to.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const hw = r.w / 2,
    hh = r.h / 2;
  // scale so the ray just reaches the nearest edge
  const sx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? hh / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: c.x + dx * s, y: c.y + dy * s };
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
