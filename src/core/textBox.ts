import type { Pt, Rect } from './geom.js';

export type TextBoxAlign = 'start' | 'middle' | 'end';
export interface TextBoxPlacement {
  /** Bounds in the text parent's user coordinates. */
  bounds: Rect;
  /** Horizontal alignment; the visible glyphs are always centered vertically. */
  align?: TextBoxAlign;
  /** Horizontal inset for start/end alignment. No text fitting is performed. */
  inset?: number;
}

interface Placement {
  bounds: Rect;
  align: TextBoxAlign;
  inset: number;
}
export interface TextBoxLayout {
  element: SVGTextElement;
  /** Geometry-only update. Use refresh() after changing inherited typography. */
  place(next: TextBoxPlacement): void;
  refresh(): void;
  /** Measure an incoming value without publishing it or moving the current label. */
  position(value?: string): Pt;
  destroy(): void;
}

const layouts = new WeakMap<SVGTextElement, TextBoxLayout>();
type Metrics = {
  context: CanvasRenderingContext2D;
  cache: Map<string, number>;
  subscribers: Set<() => void>;
  invalidate: () => void;
  epoch: number;
};
const documents = new WeakMap<Document, Metrics>();

export function normalizeTextBox({ bounds, align = 'middle', inset = 0 }: TextBoxPlacement) {
  if (
    ![bounds.x, bounds.y, bounds.w, bounds.h, inset].every(Number.isFinite) ||
    bounds.w < 0 ||
    bounds.h < 0 ||
    inset < 0 ||
    !(['start', 'middle', 'end'] as const).includes(align)
  )
    throw new RangeError('Invalid text-box geometry or alignment');
  return { bounds: { ...bounds }, align, inset } satisfies Placement;
}

function documentMetrics(doc: Document): Metrics {
  const previous = documents.get(doc);
  if (previous) return previous;
  const context = doc.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Text layout needs a 2D text-measurement context');
  const metrics: Metrics = {
    context,
    cache: new Map(),
    subscribers: new Set(),
    epoch: 0,
    invalidate() {
      metrics.cache.clear();
      for (const refresh of [...metrics.subscribers]) refresh();
    },
  };
  documents.set(doc, metrics);
  return metrics;
}

function fontSubscription(doc: Document, refresh: () => void) {
  const metrics = documentMetrics(doc);
  if (!metrics.subscribers.size) {
    metrics.cache.clear();
    const epoch = ++metrics.epoch;
    doc.fonts.addEventListener('loadingdone', metrics.invalidate);
    doc.fonts.addEventListener('loadingerror', metrics.invalidate);
    // This also covers a font that was loading before the first label existed.
    void doc.fonts.ready.then(() => {
      if (metrics.epoch === epoch && metrics.subscribers.size) metrics.invalidate();
    });
  }
  metrics.subscribers.add(refresh);
  return () => {
    metrics.subscribers.delete(refresh);
    if (!metrics.subscribers.size) {
      metrics.epoch++;
      doc.fonts.removeEventListener('loadingdone', metrics.invalidate);
      doc.fonts.removeEventListener('loadingerror', metrics.invalidate);
    }
  };
}

function baselineOffset(element: SVGTextElement, value: string): number {
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  if (
    style.writingMode !== 'horizontal-tb' ||
    !['auto', 'alphabetic'].includes(style.dominantBaseline)
  )
    throw new Error('Text boxes require horizontal text with an alphabetic baseline');
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
  const wordSpacing = style.wordSpacing === 'normal' ? '0px' : style.wordSpacing;
  const key = [
    font,
    style.fontStretch,
    style.fontVariantCaps,
    style.fontKerning,
    letterSpacing,
    wordSpacing,
    style.direction,
    style.textRendering,
    value,
  ].join('\0');
  const { context, cache } = documentMetrics(element.ownerDocument);
  const known = cache.get(key);
  if (known !== undefined) return known;
  context.font = font;
  // CSS serializes normal font-stretch as 100%; canvas uses named widths.
  const widths: Record<string, CanvasFontStretch> = {
    '50%': 'ultra-condensed',
    '62.5%': 'extra-condensed',
    '75%': 'condensed',
    '87.5%': 'semi-condensed',
    '100%': 'normal',
    '112.5%': 'semi-expanded',
    '125%': 'expanded',
    '150%': 'extra-expanded',
    '200%': 'ultra-expanded',
  };
  context.fontStretch = widths[style.fontStretch] ?? (style.fontStretch as CanvasFontStretch);
  context.fontVariantCaps = style.fontVariantCaps as CanvasFontVariantCaps;
  context.fontKerning = style.fontKerning as CanvasFontKerning;
  context.letterSpacing = letterSpacing;
  context.wordSpacing = wordSpacing;
  context.direction = style.direction as CanvasDirection;
  context.textRendering = style.textRendering as CanvasTextRendering;
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  const text = context.measureText(value);
  const offset = (text.actualBoundingBoxAscent - text.actualBoundingBoxDescent) / 2;
  if (!Number.isFinite(offset)) throw new Error('Invalid text-box font metrics');
  if (cache.size >= 2048) cache.clear();
  cache.set(key, offset);
  return offset;
}

const set = (element: SVGElement, name: string, value: string | number) => {
  const next = String(value);
  if (element.getAttribute(name) !== next) element.setAttribute(name, next);
};
const coordinates = ({ bounds: b, align, inset }: Placement, offset: number): Pt => ({
  x: align === 'middle' ? b.x + b.w / 2 : align === 'start' ? b.x + inset : b.x + b.w - inset,
  y: b.y + b.h / 2 + offset,
});

/** One owner for a mounted, plain SVG label's x/y. Its alphabetic baseline is
 * derived from painted-glyph metrics, so '=', 'g', and 'ABC' share a visual
 * center. Geometry updates reuse the metrics; font completion refreshes them.
 * This creates no observer, animation loop, timeline, or text-fit behavior.
 */
export function bindTextToBox(element: SVGTextElement, initial: TextBoxPlacement): TextBoxLayout {
  if (
    !element.isConnected ||
    element.localName !== 'text' ||
    element.children.length ||
    ['dx', 'dy', 'rotate', 'textLength'].some((key) => element.hasAttribute(key))
  )
    throw new Error('Text boxes require mounted, plain single-line SVG text');
  if (layouts.has(element)) throw new Error('This SVG label already has a text-box layout');
  let placement = normalizeTextBox(initial),
    offset = 0,
    destroyed = false;
  const assertAlive = () => {
    if (destroyed) throw new Error('Text-box layout has been destroyed');
  };
  const render = () => {
    const { x, y } = coordinates(placement, offset);
    set(element, 'x', x);
    set(element, 'y', y);
    set(element, 'text-anchor', placement.align);
    set(element, 'data-text-box', 'true');
    for (const [name, value] of Object.entries(placement.bounds))
      set(element, `data-text-box-${name}`, value);
  };
  const refresh = () => {
    assertAlive();
    offset = baselineOffset(element, element.textContent ?? '');
    render();
  };
  const unsubscribe = fontSubscription(element.ownerDocument, () => {
    if (element.isConnected) refresh();
  });
  const layout: TextBoxLayout = {
    element,
    place(next) {
      assertAlive();
      placement = normalizeTextBox(next);
      render();
    },
    refresh,
    position(value = element.textContent ?? '') {
      assertAlive();
      return coordinates(placement, baselineOffset(element, value));
    },
    destroy() {
      if (destroyed) return;
      unsubscribe();
      layouts.delete(element);
      for (const key of ['data-text-box', 'x', 'y', 'w', 'h'].map((key, i) =>
        i ? `data-text-box-${key}` : key,
      ))
        element.removeAttribute(key);
      destroyed = true;
    },
  };
  try {
    refresh();
    layouts.set(element, layout);
  } catch (error) {
    unsubscribe();
    throw error;
  }
  return layout;
}

/** Internal motion bridge: measure the eventual target without publishing it. */
export function textBoxPosition(element: SVGTextElement, value: string) {
  return layouts.get(element)?.position(value);
}

/** Internal content bridge: mutation and layout finish before visibility changes. */
export function refreshTextBox(element: SVGTextElement) {
  layouts.get(element)?.refresh();
}
