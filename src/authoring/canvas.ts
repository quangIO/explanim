// Copyright 2026 The Explanim Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import type { Pt, Rect } from '../core/geom.js';
import { connect, type Arrow, type ArrowOptions } from './arrow.js';
import {
  applyCarry,
  draw,
  handle,
  round,
  strokeVar,
  toneVar,
  type BoxTarget,
  type Carry,
  type NodeHandle,
  type StrokeWeight,
  type Target,
  type Tone,
} from './handle.js';
import {
  createStack,
  isPlaced,
  linesAway,
  place,
  SMALL,
  type Placement,
  type Stack,
  type StackOptions,
} from './layout.js';
import { clamp, lerp } from './numeric.js';
import {
  createPlot,
  createTrack,
  type Plot,
  type PlotOptions,
  type Track,
  type TrackOptions,
} from './plot.js';
import { createShift, type Shift, type ShiftOptions } from './shift.js';
import { createStrip, type Strip, type StripOptions } from './strip.js';

interface NodeOptions {
  opacity?: number;
  /** Continue this object from, and into, the neighboring scenes. */
  carry?: Carry;
  /** Stay in frame, as a heading does, while the camera zooms into the next scene. */
  fixed?: boolean;
}
interface StrokeOptions extends NodeOptions {
  strokeWidth?: StrokeWeight;
  strokeOpacity?: number;
  dashed?: string | boolean;
}
export interface ShapeOptions extends StrokeOptions {
  fill?: Tone;
  fillOpacity?: number;
  stroke?: Tone;
}
export interface LineOptions extends StrokeOptions {
  tone?: Tone;
}
export interface PathOptions extends ShapeOptions {
  linecap?: 'butt' | 'round' | 'square';
}
export interface TextOptions extends NodeOptions, Placement {
  /** Baseline origin. Leave out when placing the text next to something. */
  x?: number;
  y?: number;
  size?: number;
  weight?: number;
  tone?: Tone;
  anchor?: 'start' | 'middle' | 'end';
  /** `'central'` centers the line on `y` instead of resting it there. */
  baseline?: 'auto' | 'central';
  tracking?: string;
  /** Clear a margin around the glyphs so they read on top of lines. */
  halo?: boolean;
  /** Wrap long copy onto multiple `<tspan>` lines within this width (in stage units). */
  maxWidth?: number;
  /** Line-height multiplier used when `maxWidth` wraps or text contains newlines. Default 1.28. */
  lineHeight?: number;
}
export interface ImageOptions extends NodeOptions {
  /** How the image scales inside `bounds`. Default `'contain'`. */
  fit?: 'contain' | 'cover' | 'fill';
  /** Optional corner radius in stage units. */
  radius?: number;
}
/** How a component sets its own label. */
export interface LabelStyle {
  labelSize?: number;
  labelWeight?: number;
  labelTone?: Tone;
  halo?: boolean;
}
export interface DotOptions extends LabelStyle, NodeOptions {
  r?: number;
  tone?: Tone;
  /** Draw only the outline, for something absent. */
  hollow?: boolean;
  dashed?: string;
  /** One line, or several counting away from the dot. Later lines are secondary. */
  above?: string | readonly string[];
  below?: string | readonly string[];
}
export interface BraceOptions extends LabelStyle {
  depth?: number;
  up?: boolean;
  tone?: Tone;
  strokeWidth?: StrokeWeight;
  label?: string;
}

export interface TextHandle extends NodeHandle<SVGTextElement> {
  set(content: string): this;
}
export interface PathHandle extends NodeHandle<SVGPathElement> {
  set(d: string): this;
}
export interface RectHandle extends NodeHandle<SVGRectElement> {
  set(bounds: Partial<Rect>): this;
}
export interface Dot extends NodeHandle<SVGGElement> {
  readonly circle: NodeHandle<SVGCircleElement>;
  /** Arrows meet the circle, not the box around its labels. */
  readonly port: SVGCircleElement;
  readonly above: readonly TextHandle[];
  readonly below: readonly TextHandle[];
}
export interface Brace extends NodeHandle<SVGGElement> {
  readonly label?: TextHandle;
}
export interface Ripple extends NodeHandle<SVGCircleElement> {
  /** Expand and fade once as `t` goes from 0 to 1. */
  progress(t: number): void;
}

/** The drawing vocabulary. The scene and every group in it share the same methods. */
export interface Canvas {
  /** The SVG node this canvas draws into. */
  readonly element: SVGGraphicsElement;
  group(options?: NodeOptions): Group;
  rect(bounds: Rect, options?: ShapeOptions): RectHandle;
  circle(cx: number, cy: number, r: number, options?: ShapeOptions): NodeHandle<SVGCircleElement>;
  /** A labeled point drawn around its own origin. Move it, labels included, with `at`. */
  dot(at: Pt | readonly [number, number], options?: DotOptions): Dot;
  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    options?: LineOptions,
  ): NodeHandle<SVGLineElement>;
  path(d: string, options?: PathOptions): PathHandle;
  text(content: string, options?: TextOptions): TextHandle;
  /** Embed a raster or SVG image inside `bounds`. */
  image(src: string, bounds: Rect, options?: ImageOptions): NodeHandle<SVGImageElement>;
  brace(x1: number, x2: number, y: number, options?: BraceOptions): Brace;
  /** Connect two nodes, regions or points. The ends stop at borders and dot rims. */
  arrow(from: BoxTarget, to: BoxTarget, options?: ArrowOptions): Arrow;
  ripple(
    x: number,
    y: number,
    options?: { r?: number; maxR?: number; tone?: Tone; strokeWidth?: StrokeWeight },
  ): Ripple;
  row(children: readonly Target[], options?: StackOptions): Stack;
  col(children: readonly Target[], options?: StackOptions): Stack;
  /** Level offset callout bridging two horizontal rows with dashed plumb drops. */
  shift(fromX: number, fromY: number, toY: number, options?: ShiftOptions): Shift;
  strip<Key extends string>(bounds: Rect, options: StripOptions<Key>): Strip<Key>;
  track(bounds: Rect, options: TrackOptions): Track;
  plot(bounds: Rect, options: PlotOptions): Plot;
}
export type Group = NodeHandle<SVGGElement> & Canvas;

function strokeAttributes(tone: Tone, { strokeWidth, strokeOpacity, dashed }: StrokeOptions) {
  return tone === 'none'
    ? { stroke: 'none' }
    : {
        stroke: toneVar(tone),
        'stroke-width': strokeVar(strokeWidth ?? 'base'),
        'stroke-opacity': strokeOpacity,
        'stroke-dasharray': dashed === true ? '5 4' : dashed || undefined,
      };
}
const lines = (value: string | readonly string[] = []) =>
  typeof value === 'string' ? [value] : value;

/** `stage` is the slide's SVG layer: the coordinates that regions and points refer to. */
export function createCanvas(mount: SVGGraphicsElement, stage: SVGGraphicsElement): Canvas {
  const add = <T extends SVGGraphicsElement>(
    element: T,
    { opacity, carry, fixed }: NodeOptions,
  ): T => {
    if (opacity !== undefined) element.style.opacity = String(opacity);
    applyCarry(element, carry);
    if (fixed) element.dataset.fixed = '';
    mount.append(element);
    return element;
  };

  const canvas: Canvas = {
    element: mount,
    group(options = {}) {
      const element = add(draw('g', {}), options);
      return Object.assign(createCanvas(element, stage), handle(element));
    },
    rect({ x, y, w, h }, options = {}) {
      const { fill = 'surface', fillOpacity, stroke = 'none' } = options;
      const element = draw('rect', {
        fill: toneVar(fill),
        'fill-opacity': fillOpacity,
        ...strokeAttributes(stroke, options),
      });
      const rect = Object.assign(handle(element, fill === 'none' ? 'stroke' : 'fill'), {
        set(bounds: Partial<Rect>) {
          if (bounds.x !== undefined) element.setAttribute('x', String(round(bounds.x)));
          if (bounds.y !== undefined) element.setAttribute('y', String(round(bounds.y)));
          if (bounds.w !== undefined)
            element.setAttribute('width', String(round(Math.max(0, bounds.w))));
          if (bounds.h !== undefined)
            element.setAttribute('height', String(round(Math.max(0, bounds.h))));
          return rect;
        },
      });
      add(element, options);
      return rect.set({ x, y, w, h });
    },
    circle(cx, cy, r, options = {}) {
      const { fill = 'accent', fillOpacity, stroke = 'none' } = options;
      const element = draw('circle', {
        cx: round(cx),
        cy: round(cy),
        r: round(r),
        fill: toneVar(fill),
        'fill-opacity': fillOpacity,
        ...strokeAttributes(stroke, options),
      });
      return handle(add(element, options), fill === 'none' ? 'stroke' : 'fill');
    },
    dot(at, { r = 7, tone = 'accent', hollow, dashed, above, below, carry, ...options } = {}) {
      const [x, y] = 'x' in at ? [at.x, at.y] : at;
      const group = canvas.group({ opacity: options.opacity });
      const circle = group.circle(0, 0, r, {
        carry,
        ...(hollow ? { fill: 'none', stroke: tone, dashed } : { fill: tone }),
      });
      circle.element.dataset.point = '';
      const labels = (value: DotOptions['above'], up: boolean) => {
        const texts = lines(value);
        const sizes = texts.map((_, i) => (i ? SMALL : (options.labelSize ?? 20)));
        const baselines = linesAway(sizes, r + 11, up);
        return texts.map((text, i) =>
          group.text(text, {
            y: baselines[i],
            anchor: 'middle',
            size: sizes[i],
            ...(i
              ? { tone: 'faint' as const }
              : {
                  weight: options.labelWeight,
                  tone: options.labelTone ?? tone,
                  halo: options.halo,
                }),
          }),
        );
      };
      return Object.assign(group.at(x, y), {
        circle,
        port: circle.element,
        above: labels(above, true),
        below: labels(below, false),
        // Repainting a dot means the mark; its labels keep their own tones.
        tone(next: Tone) {
          circle.tone(next);
          return this;
        },
      });
    },
    line(x1, y1, x2, y2, options = {}) {
      const { tone = 'rule-strong', strokeWidth = 'thin' } = options;
      const element = draw('line', {
        x1: round(x1),
        y1: round(y1),
        x2: round(x2),
        y2: round(y2),
        ...strokeAttributes(tone, { ...options, strokeWidth }),
      });
      return handle(add(element, options), 'stroke');
    },
    path(d, options = {}) {
      const { fill = 'none', fillOpacity, stroke = 'ink', linecap } = options;
      const element = draw('path', {
        fill: toneVar(fill),
        'fill-opacity': fillOpacity,
        'stroke-linecap': linecap,
        ...strokeAttributes(stroke, options),
      });
      const path = Object.assign(handle(element, fill === 'none' ? 'stroke' : 'fill'), {
        set(next: string) {
          element.setAttribute('d', next);
          return path;
        },
      });
      add(element, options);
      return path.set(d);
    },
    text(content, options = {}) {
      const { x = 0, y = 0, size = 20, weight, tone = 'ink', baseline, tracking, halo } = options;
      const placed = isPlaced(options);
      // Centered text keeps its middle when `set` changes its length.
      const centered = placed && !options.leftOf && !options.rightOf && !options.align;
      const element = draw('text', {
        x: round(x),
        y: round(y),
        fill: toneVar(tone),
        'font-size': size,
        'font-weight': weight,
        'text-anchor': options.anchor ?? (centered ? 'middle' : undefined),
        'dominant-baseline': baseline,
        'letter-spacing': tracking,
        class: halo ? 'story-halo' : undefined,
      });
      const { maxWidth, lineHeight = 1.28 } = options;
      const fontSize = size ?? 20;
      const measureLine = (probe: SVGTextElement, value: string): number => {
        try {
          if (typeof probe.getComputedTextLength === 'function') {
            probe.textContent = value;
            const len = probe.getComputedTextLength();
            if (len > 0) return len;
          }
        } catch {
          /* fall through to estimate */
        }
        return value.length * fontSize * 0.56;
      };
      const wrapLines = (raw: string, limit: number): string[] => {
        const result: string[] = [];
        for (const paragraph of raw.replace(/\r\n?/g, '\n').split('\n')) {
          const words = paragraph.split(/\s+/).filter(Boolean);
          if (!words.length) {
            result.push('');
            continue;
          }
          let current = words[0];
          for (let i = 1; i < words.length; i++) {
            const candidate = `${current} ${words[i]}`;
            if (measureLine(element, candidate) <= limit) current = candidate;
            else {
              result.push(current);
              current = words[i];
            }
          }
          result.push(current);
        }
        return result;
      };
      let lastRaw: string | undefined;
      const text = Object.assign(handle(element), {
        set(next: string) {
          if (lastRaw === next) return text;
          lastRaw = next;
          if (maxWidth && maxWidth > 0) {
            const anchorX = element.getAttribute('x') ?? String(round(options.x ?? 0));
            const wrapped = wrapLines(next, maxWidth);
            element.replaceChildren(
              ...wrapped.map((line, i) => {
                const tspan = draw('tspan', {
                  x: anchorX,
                  dy: i === 0 ? undefined : round(fontSize * lineHeight),
                });
                tspan.textContent = line || ' ';
                return tspan;
              }),
            );
          } else {
            element.textContent = next;
          }
          return text;
        },
      });
      add(element, options);
      text.set(content);
      if (placed) {
        place(element, options, stage);
        if (maxWidth && maxWidth > 0) {
          const anchorX = element.getAttribute('x') ?? '0';
          for (const tspan of element.querySelectorAll('tspan')) tspan.setAttribute('x', anchorX);
        }
      }
      return text;
    },
    image(href, { x, y, w, h }, options = {}) {
      const { fit = 'contain', radius } = options;
      const aspect = fit === 'cover' ? 'xMidYMid slice' : fit === 'fill' ? 'none' : 'xMidYMid meet';
      const element = draw('image', {
        href,
        x: round(x),
        y: round(y),
        width: round(Math.max(0, w)),
        height: round(Math.max(0, h)),
        preserveAspectRatio: aspect,
      });
      if (radius && radius > 0) element.style.clipPath = `inset(0 round ${round(radius)}px)`;
      return handle(add(element, options));
    },
    brace(x1, x2, y, options = {}) {
      const {
        depth = 10,
        up = false,
        tone = 'muted',
        strokeWidth = 'thin',
        labelSize = SMALL,
      } = options;
      const way = up ? -1 : 1;
      const middle = (x1 + x2) / 2;
      const shelf = y + way * depth * 0.65;
      const group = canvas.group();
      group.path(
        `M${x1},${y}V${shelf}H${middle - 5}L${middle},${y + way * depth}L${middle + 5},${shelf}H${x2}V${y}`,
        { stroke: tone, strokeWidth },
      );
      const label =
        options.label === undefined
          ? undefined
          : group.text(options.label, {
              x: middle,
              y: y + linesAway([labelSize], depth + 9, up)[0],
              size: labelSize,
              weight: options.labelWeight,
              tone: options.labelTone ?? tone,
              halo: options.halo,
              anchor: 'middle',
            });
      return Object.assign(group, { label });
    },
    arrow: (from, to, options = {}) => connect(canvas.group(), from, to, options),
    ripple(x, y, { r = 6, maxR = 34, tone = 'accent', strokeWidth } = {}) {
      const circle = canvas.circle(x, y, r, {
        fill: 'none',
        stroke: tone,
        strokeWidth,
        opacity: 0,
      });
      return Object.assign(circle, {
        progress(t: number) {
          const p = clamp(t);
          circle.attr('r', round(lerp(r, maxR, p))).opacity(p > 0 ? round(1 - p) : 0);
        },
      });
    },
    row: (children, options = {}) => createStack(canvas.group(), 'row', children, options, stage),
    col: (children, options = {}) =>
      createStack(canvas.group(), 'column', children, options, stage),
    shift: (fromX, fromY, toY, options) => createShift(canvas.group(), fromX, fromY, toY, options),
    strip: (bounds, options) => createStrip(canvas.group(), bounds, options),
    track: (bounds, options) => createTrack(canvas.group(), bounds, options),
    plot: (bounds, options) => createPlot(canvas.group(), bounds, options),
  };
  return canvas;
}
