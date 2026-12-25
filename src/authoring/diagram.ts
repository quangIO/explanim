import { svgEl } from '../core/dom.js';
import type { Pt, Rect } from '../core/geom.js';
import { rectAnchor } from './anchors.js';
import type { Anchor } from './anchors.js';

export type SvgAttributes = Record<string, string | number>;
export interface LabelOptions {
  key?: string;
  x: number;
  y: number;
  text: string;
  attributes?: SvgAttributes;
}

/** Return the actual text node so callers can retain, animate and annotate it. */
export function createLabel(mount: SVGElement, { x, y, text, attributes }: LabelOptions) {
  const element = svgEl('text', { ...attributes, x, y });
  element.textContent = text;
  mount.append(element);
  return element;
}

export interface LabeledBoxOptions {
  mount: SVGElement;
  bounds: Rect;
  attributes?: SvgAttributes;
  outline?: SvgAttributes;
  /** Baselines are offsets from the box origin, not inferred font metrics. */
  labels: readonly LabelOptions[];
}

/** A retained group with explicit outline and label handles; no DOM queries. */
export function createLabeledBox({
  mount,
  bounds: { x, y, w, h },
  attributes,
  outline,
  labels,
}: LabeledBoxOptions) {
  const keys = labels.flatMap((label) => (label.key === undefined ? [] : [label.key]));
  if (new Set(keys).size !== keys.length) throw new Error('Duplicate box label key');
  const element = svgEl('g', attributes);
  const rect = svgEl('rect', { ...outline, x, y, width: w, height: h });
  element.append(rect);
  const texts = labels.map((label) =>
    createLabel(element, { ...label, x: x + label.x, y: y + label.y }),
  );
  mount.append(element);
  const named = new Map(
    labels.flatMap((label, i) => (label.key === undefined ? [] : [[label.key, texts[i]] as const])),
  );
  const part = (key: string) => {
    const label = named.get(key);
    if (!label) throw new Error(`Unknown box label: ${key}`);
    return label;
  };
  return {
    element,
    outline: rect,
    labels: texts,
    part,
    anchor: (side: Parameters<typeof rectAnchor>[1], offset?: number) =>
      rectAnchor(rect, side, offset),
    destroy: () => element.remove(),
  };
}

export interface ArrowOptions {
  mount: SVGElement;
  from: Pt;
  to: Pt;
  attributes?: SvgAttributes;
  headLength?: number;
  headAngle?: number;
}

/** A straight connector whose shaft and open head share the exact endpoint.
 * update() patches the same path; callers supply border attachment points.
 */
export function createArrow({
  mount,
  from,
  to,
  attributes,
  headLength = 9,
  headAngle = 0.5,
}: ArrowOptions) {
  const element = svgEl('path', { fill: 'none', ...attributes });
  const update = (start: Pt, end: Pt) => {
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const n = Math.min(headLength, Math.hypot(end.x - start.x, end.y - start.y));
    element.setAttribute(
      'd',
      `M${start.x},${start.y} L${end.x},${end.y} M${end.x - n * Math.cos(angle - headAngle)},${end.y - n * Math.sin(angle - headAngle)} L${end.x},${end.y} L${end.x - n * Math.cos(angle + headAngle)},${end.y - n * Math.sin(angle + headAngle)}`,
    );
  };
  update(from, to);
  mount.append(element);
  return { element, update, destroy: () => element.remove() };
}

/** Geometry is refreshed explicitly by the caller's model render, never by a
 * second animation loop. Both endpoints resolve in the path parent's space.
 */
export function connectAnchors(
  options: Omit<ArrowOptions, 'from' | 'to' | 'mount'> & {
    mount: SVGGraphicsElement;
    from: Anchor;
    to: Anchor;
  },
) {
  const { mount, from, to } = options;
  const arrow = createArrow({ ...options, from: from(mount), to: to(mount) });
  return {
    element: arrow.element,
    update: () => arrow.update(from(mount), to(mount)),
    destroy: arrow.destroy,
  };
}
