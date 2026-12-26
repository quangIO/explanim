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

import type { Canvas, Group } from '../authoring/canvas.js';
import type { Carry, StrokeWeight, Tone } from '../authoring/handle.js';

/** Draws a single minimalist icon centered on `(0, 0)` within roughly `[-28, 28]`. */
export type IconDrawer = (canvas: Canvas, tone: Tone, strokeWidth?: StrokeWeight) => void;

const line = (tone: Tone, strokeWidth: StrokeWeight = 'strong') =>
  ({ stroke: tone, strokeWidth, linecap: 'round' }) as const;

/** Minimalist stroke-based icons styled with the active theme palette and centered on `(0, 0)`. */
export const ICONS = {
  chat(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path(
      'M-26,-24H26A7,7 0 0 1 33,-17V9A7,7 0 0 1 26,16H-4L-18,29V16H-26A7,7 0 0 1 -33,9V-17A7,7 0 0 1 -26,-24Z',
      { stroke: tone, strokeWidth },
    );
    for (const x of [-13, 0, 13]) canvas.circle(x, -4, 3, { fill: tone });
  },
  music(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path('M-9,20V-18L19,-25V13', { stroke: tone, strokeWidth });
    canvas.path('M-9,-15L19,-22', { stroke: tone, strokeWidth: 7 });
    for (const [x, y] of [
      [-16, 20],
      [12, 13],
    ])
      canvas.circle(x, y, 7.5, { fill: tone });
  },
  coffee(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path('M-24,-6H16V10A18,18 0 0 1 -2,28H-6A18,18 0 0 1 -24,10Z', {
      stroke: tone,
      strokeWidth,
    });
    canvas.path('M16,0H20A8,8 0 0 1 20,16H15', { stroke: tone, strokeWidth });
    for (const x of [-12, 4])
      canvas.path(`M${x},-14C${x - 5},-20 ${x + 5},-24 ${x},-30`, {
        stroke: tone,
        strokeWidth: 'base',
        linecap: 'round',
      });
  },
  phone(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas
      .rect({ x: -16, y: -28, w: 32, h: 56 }, { fill: 'none', stroke: tone, strokeWidth })
      .attr('rx', 6);
    canvas.line(-5, -20, 5, -20, { tone, strokeWidth: 'base' });
    canvas.circle(0, 20, 2.2, { fill: tone });
  },
  server(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    for (const y of [-22, -4, 14]) {
      canvas
        .rect({ x: -24, y: y - 6, w: 48, h: 14 }, { fill: 'none', stroke: tone, strokeWidth })
        .attr('rx', 3);
      canvas.circle(15, y + 1, 2.2, { fill: tone });
      canvas.line(-16, y + 1, 2, y + 1, { tone, strokeWidth: 'base' });
    }
  },
  database(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path('M-22,-18A22,8 0 1 0 22,-18A22,8 0 1 0 -22,-18Z', line(tone, strokeWidth));
    canvas.path('M-22,-18V18A22,8 0 0 0 22,18V-18', line(tone, strokeWidth));
    canvas.path('M-22,0A22,8 0 0 0 22,0', line(tone, strokeWidth));
  },
  file(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path('M-18,-26H6L18,-14V26H-18Z', line(tone, strokeWidth));
    canvas.path('M6,-26V-14H18', line(tone, strokeWidth));
  },
  folder(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path('M-26,-20H-8L-2,-12H26V22H-26Z', line(tone, strokeWidth));
  },
  book(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas
      .rect({ x: -18, y: -26, w: 36, h: 52 }, { fill: 'none', stroke: tone, strokeWidth })
      .attr('rx', 3);
    canvas.line(-10, -26, -10, 26, { tone, strokeWidth: 'base' });
    canvas.line(-3, -10, 10, -10, { tone, strokeWidth: 'base' });
  },
  search(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.circle(-5, -5, 16, { fill: 'none', stroke: tone, strokeWidth });
    canvas.path('M7,7L24,24', line(tone, strokeWidth));
  },
  lock(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas
      .rect({ x: -20, y: -4, w: 40, h: 28 }, { fill: 'none', stroke: tone, strokeWidth })
      .attr('rx', 4);
    canvas.path('M-12,-4V-13A12,12 0 0 1 12,-13V-4', line(tone, strokeWidth));
    canvas.circle(0, 10, 3, { fill: tone });
  },
  check(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path('M-22,2L-6,18L22,-16', line(tone, strokeWidth));
  },
  warning(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.path('M0,-25L26,22H-26Z', line(tone, strokeWidth));
    canvas.line(0, -8, 0, 7, { tone, strokeWidth });
    canvas.circle(0, 15, 2.5, { fill: tone });
  },
  clock(canvas: Canvas, tone: Tone, strokeWidth: StrokeWeight = 'strong') {
    canvas.circle(0, 0, 24, { fill: 'none', stroke: tone, strokeWidth });
    canvas.path('M0,-14V0L11,7', line(tone, strokeWidth));
  },
} satisfies Record<string, IconDrawer>;

export type IconName = keyof typeof ICONS;

export interface IconOptions {
  x?: number;
  y?: number;
  /** Target visual box in stage units (base icon spans ~64 units). */
  size?: number;
  tone?: Tone;
  strokeWidth?: StrokeWeight;
  opacity?: number;
  carry?: Carry;
}

/** Place a named icon (or custom `IconDrawer`) on `canvas`, centered at `(x, y)`. */
export function drawIcon(
  canvas: Canvas,
  icon: IconName | IconDrawer,
  {
    x = 0,
    y = 0,
    size = 64,
    tone = 'ink',
    strokeWidth = 'strong',
    opacity,
    carry,
  }: IconOptions = {},
): Group {
  const group = canvas.group({ opacity, carry });
  const scale = size / 64;
  group.attr(
    'transform',
    scale === 1 ? `translate(${x} ${y})` : `translate(${x} ${y}) scale(${scale})`,
  );
  const drawer = typeof icon === 'function' ? icon : ICONS[icon];
  drawer(group, tone, strokeWidth);
  return group;
}
