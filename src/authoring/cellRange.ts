import { svgEl } from '../core/dom.js';
import type { SvgAttributes } from './diagram.js';

export interface CellRangeOptions {
  mount: SVGElement;
  x: number;
  y: number;
  pitch: number;
  height: number;
  start: number;
  count: number;
  attributes?: SvgAttributes;
}
/** One complete outline over a stationary cell strip. Fractional starts/counts
 * are intentional: the caller can interpolate either during a morph. */
export function createCellRange({
  mount,
  x,
  y,
  pitch,
  height,
  start,
  count,
  attributes,
}: CellRangeOptions) {
  if (![x, y, pitch, height].every(Number.isFinite) || pitch <= 0 || height <= 0)
    throw new Error('Invalid cell range geometry');
  const bounds = (first: number, length: number) => {
    if (!Number.isFinite(first) || !Number.isFinite(length) || length <= 0)
      throw new Error('Invalid cell range');
    return { x: x + first * pitch, y, width: length * pitch, height };
  };
  const element = svgEl('rect', { fill: 'none', ...attributes, ...bounds(start, count) });
  mount.append(element);
  const update = (first: number, length = count) => {
    const b = bounds(first, length);
    for (const [key, value] of Object.entries(b)) element.setAttribute(key, String(value));
  };
  return { element, bounds, update, destroy: () => element.remove() };
}
