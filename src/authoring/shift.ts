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

import type { Arrow } from './arrow.js';
import type { Group, LabelStyle, TextHandle } from './canvas.js';
import { handle, round, type NodeHandle, type StrokeWeight, type Tone } from './handle.js';

export interface ShiftOptions extends LabelStyle {
  /** Distance left clear from each row centerline for the dashed plumb drops. Default 12. */
  clearance?: number;
  tone?: Tone;
  plumbTone?: Tone;
  strokeWidth?: StrokeWeight;
  label?: string;
}

export interface Shift extends NodeHandle<SVGGElement> {
  readonly drop: NodeHandle<SVGLineElement>;
  readonly land: NodeHandle<SVGLineElement>;
  readonly arrow: Arrow;
  readonly label: TextHandle;
  /** Point the level arrow to `x`. `landed` (0..1) extends the destination plumb drop. */
  reach(x: number, landed?: number): this;
}

/** A level offset callout between two horizontal rows: dashed plumb lines meet an arrow midway. */
export function createShift(
  group: Group,
  fromX: number,
  fromY: number,
  toY: number,
  {
    clearance = 12,
    tone = 'accent',
    plumbTone = 'rule-strong',
    strokeWidth = 'strong',
    label = '',
    labelSize = 20,
    labelWeight = 600,
    labelTone = tone,
    halo,
  }: ShiftOptions = {},
): Shift {
  const dir = Math.sign(toY - fromY) || 1;
  const mid = (fromY + toY) / 2;
  const plumb = { tone: plumbTone, strokeWidth: 'base', dashed: '3 4' } as const;
  const drop = group.line(fromX, fromY + dir * clearance, fromX, mid, plumb);
  const land = group.line(fromX, mid, fromX, toY - dir * clearance, plumb);
  const origin = { x: fromX, y: mid };
  const arrow = group.arrow(origin, origin, { tone, strokeWidth });
  const text = group.text(label, {
    x: fromX,
    y: mid - 14,
    size: labelSize,
    weight: labelWeight,
    tone: labelTone,
    anchor: 'middle',
    halo,
  });
  const shift: Shift = Object.assign(handle(group.element), {
    drop,
    land,
    arrow,
    label: text,
    reach(x: number, landed = 1) {
      arrow.setEndpoints(origin, { x, y: mid });
      land
        .attr('x1', round(x))
        .attr('x2', round(x))
        .attr('y2', round(mid + (toY - dir * clearance - mid) * landed));
      text.attr('x', round((fromX + x) / 2));
      return shift;
    },
  });
  return shift;
}
