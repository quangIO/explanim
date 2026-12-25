import { svgEl } from '../core/dom.js';
import type { Rect } from '../core/geom.js';
import type { SvgAttributes } from './diagram.js';

let nextClip = 0;
const validRect = (r: Rect) => [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;
export interface SvgViewportOptions {
  mount: SVGElement;
  bounds: Rect;
  clipInset?: number;
  style?: Partial<Record<'root' | 'surface' | 'frame', SvgAttributes>>;
}

/** A clipped drawing with a complete border painted above its contents.
 * Coordinates remain in the parent's units; the caller owns all motion. */
export function createSvgViewport({
  mount,
  bounds,
  clipInset = 0,
  style = {},
}: SvgViewportOptions) {
  const { x, y, w, h } = bounds;
  if (
    !validRect(bounds) ||
    !Number.isFinite(clipInset) ||
    clipInset < 0 ||
    clipInset * 2 >= Math.min(w, h)
  )
    throw new Error('Invalid viewport bounds');
  const element = svgEl('g', style.root),
    id = `slide-viewport-${++nextClip}`;
  const defs = svgEl('defs'),
    clip = svgEl('clipPath', { id, clipPathUnits: 'userSpaceOnUse' });
  clip.append(
    svgEl('rect', {
      x: x + clipInset,
      y: y + clipInset,
      width: w - 2 * clipInset,
      height: h - 2 * clipInset,
    }),
  );
  defs.append(clip);
  const surface = svgEl('rect', { ...style.surface, x, y, width: w, height: h });
  const inside = svgEl('g', { 'clip-path': `url(#${id})` });
  const outline = svgEl('rect', { fill: 'none', ...style.frame, x, y, width: w, height: h });
  element.append(defs, surface, inside, outline);
  mount.append(element);
  return {
    element,
    surface,
    inside,
    outline,
    bounds: { ...bounds },
    project: (u: number, v: number) => ({ x: x + u * w, y: y + v * h }),
    destroy: () => element.remove(),
  };
}

export interface GridAxis {
  count: number;
  origin: number;
  step: number;
}
export interface SvgGridOptions {
  mount: SVGElement;
  bounds: Rect;
  vertical?: GridAxis;
  horizontal?: GridAxis;
  style?: Partial<Record<'root' | 'vertical' | 'horizontal', SvgAttributes>>;
}
/** Uniform retained grid. Pan/zoom patches coordinates, never replaces lines. */
export function createSvgGrid({ mount, bounds, vertical, horizontal, style = {} }: SvgGridOptions) {
  const valid = (a: GridAxis) =>
    Number.isSafeInteger(a.count) &&
    a.count >= 0 &&
    a.count <= 10000 &&
    Number.isFinite(a.origin) &&
    Number.isFinite(a.step) &&
    a.step > 0;
  if (!validRect(bounds) || (vertical && !valid(vertical)) || (horizontal && !valid(horizontal)))
    throw new Error('Invalid grid geometry');
  const element = svgEl('g', style.root),
    { x, y, w, h } = bounds;
  const xs = Array.from({ length: vertical?.count ?? 0 }, () => {
    const line = svgEl('line', { ...style.vertical, y1: y, y2: y + h });
    element.append(line);
    return line;
  });
  const ys = Array.from({ length: horizontal?.count ?? 0 }, () => {
    const line = svgEl('line', { ...style.horizontal, x1: x, x2: x + w });
    element.append(line);
    return line;
  });
  let vx = vertical,
    hy = horizontal;
  const update = (
    next: { vertical?: Omit<GridAxis, 'count'>; horizontal?: Omit<GridAxis, 'count'> } = {},
  ) => {
    const a = next.vertical ? { ...next.vertical, count: xs.length } : vx,
      b = next.horizontal ? { ...next.horizontal, count: ys.length } : hy;
    if ((next.vertical && !vx) || (next.horizontal && !hy) || (a && !valid(a)) || (b && !valid(b)))
      throw new Error('Invalid grid update');
    if (a)
      xs.forEach((line, i) => {
        const p = String(a.origin + i * a.step);
        line.setAttribute('x1', p);
        line.setAttribute('x2', p);
      });
    if (b)
      ys.forEach((line, i) => {
        const p = String(b.origin + i * b.step);
        line.setAttribute('y1', p);
        line.setAttribute('y2', p);
      });
    vx = a;
    hy = b;
  };
  update();
  mount.append(element);
  return { element, vertical: xs, horizontal: ys, update, destroy: () => element.remove() };
}
