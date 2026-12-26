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

import type { Canvas, Dot } from '../authoring/canvas.js';
import { handle, round, type Carry, type NodeHandle, type Tone } from '../authoring/handle.js';
import { clamp } from '../authoring/numeric.js';
import type { Track } from '../authoring/plot.js';

export interface BookPose {
  x: number;
  /** Y coordinate of the shelf surface the spine rests on. */
  bottom: number;
  w: number;
  h: number;
}
export interface BookStyle {
  tone?: Tone;
  fillOpacity?: number;
  /** Draw subtle horizontal decorative bands near the top and bottom of the spine. Default `true`. */
  bands?: boolean;
}
export interface BookSpine extends NodeHandle<SVGGElement> {
  /** Stand the book on `bottom` with the given dimensions and paint. */
  place(pose: BookPose, style?: BookStyle): this;
}

/** A book seen from its spine, suitable for packed variable-width shelf or record diagrams. */
export function createBookSpine(canvas: Canvas): BookSpine {
  const group = canvas.group();
  const cover = group.rect({ x: 0, y: 0, w: 0, h: 0 }, { stroke: 'cool', strokeWidth: 'thin' });
  const bars = [group.line(0, 0, 0, 0), group.line(0, 0, 0, 0)];
  const spine: BookSpine = Object.assign(handle(group.element), {
    place(
      { x, bottom, w, h }: BookPose,
      { tone = 'cool', fillOpacity = 0.16, bands = true }: BookStyle = {},
    ) {
      cover
        .set({ x, y: bottom - h, w, h })
        .tone(tone)
        .attr('fill-opacity', fillOpacity)
        .attr('stroke', `var(--${tone})`);
      const bandAlpha = bands ? 0.6 * clamp((h - 36) / 20) : 0;
      [bottom - h + 10, bottom - 10].forEach((y, i) =>
        bars[i]
          .attr('x1', round(x + 6))
          .attr('x2', round(Math.max(x + 6, x + w - 6)))
          .attr('y1', round(y))
          .attr('y2', round(y))
          .tone(tone)
          .attr('stroke-opacity', round(bandAlpha)),
      );
      return spine;
    },
  });
  return spine;
}

/** Lay out consecutive spans end to end starting at `start`. */
export function packSpans(widths: readonly number[], start = 0): { at: number; w: number }[] {
  let cursor = start;
  return widths.map((w) => {
    const at = cursor;
    cursor += w;
    return { at, w };
  });
}

export interface BookmarkOptions {
  x: number;
  top: number;
  bottom: number;
  tone?: Tone;
  width?: number;
  height?: number;
  dashed?: string | boolean;
  carry?: Carry;
}

/** A notched ribbon pin hanging from `top`, joined by a dashed guide down to `bottom`. */
export function createBookmark(
  canvas: Canvas,
  {
    x,
    top,
    bottom,
    tone = 'accent',
    width = 18,
    height = 34,
    dashed = '4 3',
    carry,
  }: BookmarkOptions,
): NodeHandle<SVGGElement> {
  const half = width / 2;
  const notch = Math.round(height * 0.26);
  const group = canvas.group({ carry });
  group.line(x, top + height - notch, x, bottom, { tone, strokeWidth: 'base', dashed });
  group.path(
    `M${x - half},${top}H${x + half}V${top + height}L${x},${top + height - notch}L${x - half},${top + height}Z`,
    { fill: tone, stroke: 'none' },
  );
  return handle(group.element);
}

export interface PatternBarOptions {
  labels?: readonly (string | undefined)[];
  tone?: Tone;
  r?: number;
  labelSize?: number;
  labelWeight?: number;
}
export interface PatternBar extends NodeHandle<SVGGElement> {
  readonly bar: NodeHandle<SVGLineElement>;
  readonly teeth: readonly Dot[];
  /** Slide the template by `offset` (in `track` domain units) at vertical stage coordinate `y`. */
  lay(offset: number, y?: number): this;
  /** Repaint the connecting bar and every tooth at once. */
  paint(tone: Tone): this;
}

/** A rigid 1D pattern template of dots on a shared bar, moved along a `Track` to test alignment. */
export function createPatternBar(
  canvas: Canvas,
  track: Track,
  values: readonly number[],
  { labels = [], tone = 'cool', r, labelSize = 20, labelWeight = 600 }: PatternBarOptions = {},
): PatternBar {
  const group = canvas.group();
  const bar = group.line(0, 0, 0, 0, { tone, strokeWidth: 'strong' });
  const teeth = values.map((_, i) =>
    group.dot([0, 0], { r, tone, labelSize, labelWeight, above: labels[i] }),
  );
  const template: PatternBar = Object.assign(handle(group.element), {
    bar,
    teeth,
    lay(offset: number, y = track.y) {
      if (!values.length) return template;
      const xs = values.map((value) => track.x(value + offset));
      bar
        .attr('x1', round(xs[0]))
        .attr('x2', round(xs.at(-1)!))
        .attr('y1', round(y))
        .attr('y2', round(y));
      teeth.forEach((tooth, i) => tooth.at(xs[i], y));
      return template;
    },
    paint(next: Tone) {
      bar.tone(next);
      for (const tooth of teeth) tooth.tone(next);
      return template;
    },
  });
  return template;
}
