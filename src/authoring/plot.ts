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
import type {
  Brace,
  BraceOptions,
  Dot,
  DotOptions,
  Group,
  LineOptions,
  PathHandle,
  RectHandle,
  TextHandle,
} from './canvas.js';
import { round, type Carry, type NodeHandle, type StrokeWeight, type Tone } from './handle.js';
import { BELOW_AXIS, GUTTER, linesAway, SMALL } from './layout.js';
import { scaleLinear, type Scale, type Span } from './numeric.js';
import { region, type Region } from './region.js';

export interface TrackOptions {
  domain: Span;
  /** Values that get a small mark on the line. */
  ticks?: readonly number[];
  label?: string;
  sublabel?: string;
  labelTone?: Tone;
  labelCarry?: Carry;
  tone?: Tone;
  strokeWidth?: StrokeWeight;
  carry?: Carry;
}

export interface Track extends Group {
  readonly y: number;
  /** Stage position of a value. */
  x: Scale;
  mark(value: number, options?: DotOptions): Dot;
  tick(
    value: number,
    options?: LineOptions & { above?: number; below?: number },
  ): NodeHandle<SVGLineElement>;
  /** Bracket a range of values. Defaults to 44 units off the line. */
  span(from: number, to: number, options?: BraceOptions & { y?: number }): Brace;
}

/** A labeled number line through the middle of `bounds`, addressed by value. */
export function createTrack(
  group: Group,
  { x: left, y: top, w, h }: Rect,
  options: TrackOptions,
): Track {
  const { domain, ticks = [], label, sublabel, labelTone = 'muted', labelCarry } = options;
  const { tone = 'rule-strong', strokeWidth = 'base', carry } = options;
  const y = top + h / 2;
  const x = scaleLinear(domain, [left, left + w]);
  group.line(left, y, left + w, y, { tone, strokeWidth, carry });
  const name = { x: left - GUTTER, anchor: 'end', tone: labelTone } as const;
  if (label !== undefined && sublabel === undefined)
    group.text(label, { ...name, y, size: 16, baseline: 'central', carry: labelCarry });
  if (label !== undefined && sublabel !== undefined) {
    // Two lines, centered on the track as a pair.
    const [, height] = linesAway([20, SMALL], 0);
    const [first, second] = linesAway([20, SMALL], -height / 2);
    group.text(label, { ...name, y: y + first, size: 20, weight: 600, carry: labelCarry });
    group.text(sublabel, { ...name, y: y + second, size: SMALL, tone: 'faint' });
  }
  for (const value of ticks) group.line(x(value), y - 4, x(value), y + 4);

  const track: Omit<Track, keyof Group> = {
    x,
    y,
    mark: (value, dot) => group.dot([x(value), y], dot),
    tick: (value, { above = 10, below = 10, ...line } = {}) =>
      group.line(x(value), y - above, x(value), y + below, {
        tone: 'cool',
        strokeWidth: 'base',
        strokeOpacity: 0.78,
        ...line,
      }),
    span: (from, to, { y: at, ...brace } = {}) =>
      group.brace(x(from), x(to), at ?? y + (brace.up ? -44 : 44), brace),
  };
  return Object.assign(group, track);
}

export interface AxisOptions {
  ticks: readonly number[];
  format?: (value: number) => string;
  /** Optional label set beside the axis. */
  label?: string;
  labelTone?: Tone;
  labelCarry?: Carry;
  /** Extend each tick across the plot. */
  grid?: boolean;
  carry?: Carry;
}

export interface PlotOptions {
  x: Span;
  /** Leave out when only the horizontal position carries meaning. */
  y?: Span;
  xAxis?: AxisOptions;
  yAxis?: AxisOptions;
  /** Short title aligned with the top-left corner of the plot. */
  title?: string;
  titleCarry?: Carry;
  /** Secondary note aligned with the top-right corner of the plot. */
  note?: string;
  /** Draw the line where y is zero. */
  zeroLine?: boolean | { carry: Carry };
}

export interface StepOptions {
  tone?: Tone;
  strokeWidth?: StrokeWeight;
  carry?: Carry;
  /** Show only the slice inside `[from, to]`, starting at the held value at `from`. */
  from?: number;
  to?: number;
}
export interface StepHandle extends PathHandle {
  /** Redraw the same step series cropped to a new horizontal window. */
  slice(from: number, to: number): this;
}

export interface BarLabelOptions {
  size?: number;
  weight?: number;
  format?: (value: number) => string;
  carry?: Carry;
}
export interface BarOptions {
  /** Thickness in stage units (width for vertical bars, height for horizontal). Default 12. */
  size?: number;
  tone?: Tone;
  /** `'vertical'` grows from the x-axis; `'horizontal'` grows from the y-axis. */
  axis?: 'vertical' | 'horizontal';
  /** Show the numeric value beside the free end of the bar. */
  label?: boolean | BarLabelOptions;
  carry?: Carry;
}
export interface Bar extends RectHandle {
  readonly label?: TextHandle;
  setValue(value: number, tone?: Tone): this;
}

export interface Plot extends Group {
  readonly region: Region;
  x: Scale;
  y: Scale;
  point(x: number, y: number): Pt;
  /** Full-height band over a range of x, for shading or a frame. */
  band(from: number, to: number): Rect;
  /** Hold each value until the next point, then to `to` or the right edge. */
  step(points: readonly (readonly [number, number])[], options?: StepOptions): StepHandle;
  /** A single bar anchored at the axis, with an optional live value label. */
  bar(at: number, value?: number, options?: BarOptions): Bar;
}

/** SVG path data for a right-continuous step series, optionally sliced to `[from, to]`. */
export function stepPath(
  points: readonly (readonly [number, number])[],
  x: Scale,
  y: Scale,
  range?: { from?: number; to?: number; rightEdge?: number },
): string {
  const from = range?.from ?? points[0][0];
  let held = points[0][1];
  for (const [px, py] of points) {
    if (px <= from) held = py;
    else break;
  }
  const to = range?.to;
  const turns = points
    .filter(([px]) => px > from && (to === undefined || px < to))
    .map(([px, py]) => `H${round(x(px))}V${round(y(py))}`)
    .join('');
  const end = to === undefined ? round(range?.rightEdge ?? x(points.at(-1)![0])) : round(x(to));
  return `M${round(x(from))},${round(y(held))}${turns}H${end}`;
}

/** Two linear scales over `bounds`. Draw into the plot with stage units from `x` and `y`. */
export function createPlot(
  group: Group,
  bounds: Rect,
  { x: domain, y: range = [0, 1], xAxis, yAxis, title, titleCarry, note, zeroLine }: PlotOptions,
): Plot {
  const box = region(bounds);
  const x = scaleLinear(domain, [box.left, box.right]);
  const y = scaleLinear(range, [box.bottom, box.top]);
  const label = { size: SMALL, tone: 'faint' } as const;
  if (title !== undefined)
    group.text(title, {
      x: box.left,
      y: box.top - 14,
      size: 16,
      tone: 'muted',
      carry: titleCarry,
    });
  if (note !== undefined)
    group.text(note, { ...label, x: box.right, y: box.top - 14, anchor: 'end' });
  if (yAxis) {
    const { ticks, format = String, grid, carry, label: axisLabel, labelTone, labelCarry } = yAxis;
    if (grid) for (const v of ticks) group.line(box.left, y(v), box.right, y(v), { tone: 'rule' });
    group.line(box.left, box.bottom, box.left, box.top, { carry });
    for (const v of ticks)
      group.text(format(v), {
        ...label,
        x: box.left - GUTTER,
        y: y(v),
        anchor: 'end',
        baseline: 'central',
      });
    if (axisLabel !== undefined)
      group.text(axisLabel, {
        ...label,
        tone: labelTone ?? 'faint',
        x: box.left - GUTTER,
        y: box.top,
        anchor: 'end',
        baseline: 'central',
        carry: labelCarry,
      });
  }
  if (xAxis) {
    const { ticks, format = String, grid, carry, label: axisLabel, labelTone, labelCarry } = xAxis;
    if (grid) for (const v of ticks) group.line(x(v), box.top, x(v), box.bottom, { tone: 'rule' });
    group.line(box.left, box.bottom, box.right, box.bottom, { carry });
    for (const v of ticks) {
      group.line(x(v), box.bottom, x(v), box.bottom + 5);
      group.text(format(v), {
        ...label,
        x: x(v),
        y: box.bottom + BELOW_AXIS,
        anchor: 'middle',
      });
    }
    if (axisLabel !== undefined)
      group.text(axisLabel, {
        ...label,
        tone: labelTone ?? 'faint',
        x: box.left - GUTTER,
        y: box.bottom,
        anchor: 'end',
        baseline: 'central',
        carry: labelCarry,
      });
  }
  if (zeroLine)
    group.line(box.left, y(0), box.right, y(0), {
      strokeWidth: 'base',
      carry: zeroLine === true ? undefined : zeroLine.carry,
    });

  const plot: Omit<Plot, keyof Group> = {
    region: box,
    x,
    y,
    point: (px, py) => ({ x: x(px), y: y(py) }),
    band: (from, to) => ({ x: x(from), y: box.top, w: x(to) - x(from), h: box.h }),
    step(points, { tone = 'cool', strokeWidth = 'strong', carry, from, to } = {}) {
      const path = group.path(stepPath(points, x, y, { from, to, rightEdge: box.right }), {
        stroke: tone,
        strokeWidth,
        carry,
      });
      const handle: StepHandle = Object.assign(path, {
        slice(start: number, end: number) {
          path.set(stepPath(points, x, y, { from: start, to: end }));
          return handle;
        },
      });
      return handle;
    },
    bar(at, initial = 0, options = {}) {
      const { size = 12, tone = 'cool', axis = 'vertical', label: labelOpt, carry } = options;
      const horiz = axis === 'horizontal';
      const rect = group.rect(
        horiz
          ? { x: box.left, y: y(at) - size / 2, w: 0, h: size }
          : { x: x(at) - size / 2, y: box.bottom, w: size, h: 0 },
        { fill: tone, carry },
      );
      const spec = labelOpt === true ? {} : labelOpt || undefined;
      const format = spec?.format ?? String;
      const text = spec
        ? group.text('', {
            x: horiz ? box.left : x(at),
            y: horiz ? y(at) : box.bottom,
            size: spec.size ?? SMALL,
            weight: spec.weight ?? 600,
            tone,
            anchor: horiz ? 'start' : 'middle',
            baseline: horiz ? 'central' : 'auto',
            carry: spec.carry,
          })
        : undefined;
      const bar: Bar = Object.assign(rect, {
        label: text,
        setValue(value: number, nextTone?: Tone) {
          const color = nextTone ?? tone;
          if (horiz) {
            const w = Math.max(0, x(value) - box.left);
            rect.set({ w }).tone(color);
            text
              ?.set(format(value))
              .attr('x', box.left + w + 9)
              .tone(color);
          } else {
            const h = Math.max(0, box.bottom - y(value));
            rect.set({ y: box.bottom - h, h }).tone(color);
            text
              ?.set(format(value))
              .attr('y', box.bottom - h - 10)
              .tone(color);
          }
          return bar;
        },
      });
      return bar.setValue(initial);
    },
  };
  return Object.assign(group, plot);
}
