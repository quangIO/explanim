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

import type { Canvas, Dot, Group, RectHandle } from '../authoring/canvas.js';
import type { Carry, Tone } from '../authoring/handle.js';
import type { Span } from '../authoring/numeric.js';
import type { Track } from '../authoring/plot.js';
import type { Rect } from '../core/geom.js';

export interface PairedRowSpec {
  label: string;
  tone: Tone;
  y: number;
  /** Carry key stem for the line (`${key}-line`) and label (`name-${key}`). Defaults to `label`. */
  key?: string;
}

export interface PairedFrameOptions {
  bounds?: Rect;
  padX?: number;
  padY?: number;
  tone?: Tone;
  strokeOpacity?: number;
  dashed?: string;
  carry?: Carry;
}

export interface PairedTargetOptions {
  label: string;
  /** Value on the top row. */
  at: number;
  /** Initial value on the bottom row. Defaults to `at`. */
  to?: number;
  tone?: Tone;
  labelSize?: number;
  labelWeight?: number;
  carry?: Carry;
}

export interface PairedTracksOptions {
  /** Horizontal span of both tracks (`x` left edge, `w` width). */
  span: { x: number; w: number };
  domain: Span;
  rows: readonly [PairedRowSpec, PairedRowSpec];
  frame?: PairedFrameOptions;
  target?: PairedTargetOptions;
}

export interface PairedTarget {
  readonly home: Dot;
  readonly place: Group;
  readonly solid: Dot;
  readonly hollow: Dot;
  /** Crossfade the bottom marker from an empty dashed ring (`0`) to a filled dot (`1`). */
  know(t: number): void;
  /** Reposition the bottom marker at `value` along the bottom track. */
  moveTo(value: number): number;
}

/** Two vertically aligned comparison `Track`s with optional surrounding window frame and a target
 * marker that transitions from hollow (unknown) to solid (located) across scenes. */
export function createPairedTracks(
  canvas: Canvas,
  { span, domain, rows, frame: frameOpt, target: targetOpt }: PairedTracksOptions,
) {
  const [first, second] = rows;
  const topY = Math.min(first.y, second.y);
  const bottomY = Math.max(first.y, second.y);
  let frame: RectHandle | undefined;
  if (frameOpt) {
    const {
      bounds,
      padX = 96,
      padY = 112,
      tone = 'good',
      strokeOpacity = 0.6,
      dashed = '7 5',
      carry,
    } = frameOpt;
    const rect = bounds ?? {
      x: span.x - padX,
      y: topY - padY,
      w: span.w + padX * 2,
      h: bottomY - topY + padY * 2,
    };
    frame = canvas.rect(rect, { fill: 'none', stroke: tone, strokeOpacity, dashed, carry });
  }
  const make = ({ label, tone, y, key = label }: PairedRowSpec): Track =>
    canvas.track(
      { x: span.x, y, w: span.w, h: 0 },
      {
        domain,
        label,
        labelTone: tone,
        labelCarry: `name-${key}`,
        carry: { key: `${key}-line`, morph: true },
      },
    );
  const top = make(first);
  const bottom = make(second);

  let target: PairedTarget | undefined;
  if (targetOpt) {
    const {
      label,
      at,
      to = at,
      tone = 'danger',
      labelSize = 20,
      labelWeight = 600,
      carry,
    } = targetOpt;
    const style = { tone, labelSize, labelWeight };
    const home = top.mark(at, { ...style, above: label, carry });
    const place = canvas.group();
    const x = bottom.x(to);
    const solid = place.dot([x, bottom.y], { ...style, below: label });
    const hollow = place.dot([x, bottom.y], { tone, hollow: true, dashed: '3 3' });
    target = {
      home,
      place,
      solid,
      hollow,
      know(t: number) {
        solid.circle.opacity(t);
        hollow.opacity(1 - t);
      },
      moveTo(value: number) {
        const nextX = bottom.x(value);
        solid.at(nextX, bottom.y);
        hollow.at(nextX, bottom.y);
        return nextX;
      },
    };
  }

  return { top, bottom, frame, target };
}
