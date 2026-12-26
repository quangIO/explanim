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

import type { Rect } from '../core/geom.js';
import type { Group, RectHandle, TextHandle } from './canvas.js';
import type { Carry, NodeHandle, Tone } from './handle.js';
import { linesAway, SMALL } from './layout.js';
import { region, type Region } from './region.js';

export interface StripCell {
  /** Units. Leave out to share the remaining width by `grow`. */
  width?: number;
  grow?: number;
  label?: string;
  tone?: Tone;
  fillOpacity?: number;
  labelTone?: Tone;
  labelWeight?: number;
  /** Strong outline in the cell's tone, 0..1. */
  outline?: number;
  /** A line below the cell. */
  note?: string;
  carry?: Carry;
}

export interface StripOptions<Key extends string> {
  cells: Record<Key, StripCell>;
  borderTone?: Tone;
  labelSize?: number;
}

export interface Strip<Key extends string> extends Group {
  /** Where a cell currently is. */
  cell(key: Key): Region;
  /** Change any part of any cell. Neighbors slide to stay packed. */
  update(changes: Partial<Record<Key, Omit<StripCell, 'grow' | 'note' | 'carry'>>>): void;
}

interface Slot {
  cell: StripCell & { width: number };
  left: number;
  fill: RectHandle;
  outline: RectHandle;
  label: TextHandle;
  seam?: NodeHandle<SVGLineElement>;
  anchor?: RectHandle;
  note?: TextHandle;
}

/** Contiguous cells that share single borders. Fills, seams, the frame, outlines and labels are
 * separate layers, so an outlined cell is never clipped by the neighbor drawn after it. */
export function createStrip<Key extends string>(
  group: Group,
  { x, y, w, h }: Rect,
  { cells, borderTone = 'rule-strong', labelSize = 20 }: StripOptions<Key>,
): Strip<Key> {
  const specs = Object.entries(cells) as [Key, StripCell][];
  const fixed = specs.reduce((sum, [, { width = 0 }]) => sum + width, 0);
  const shares = specs.reduce((sum, [, c]) => sum + (c.width === undefined ? (c.grow ?? 1) : 0), 0);
  const unit = Math.max(0, w - fixed) / (shares || 1);

  const [fills, seams, frames, outlines, labels] = Array.from({ length: 5 }, () => group.group());
  const none = { x, y, w: 0, h };
  const slots = new Map(
    specs.map(([key, cell], i): [Key, Slot] => [
      key,
      {
        cell: { ...cell, width: cell.width ?? (cell.grow ?? 1) * unit },
        left: x,
        fill: fills.rect(none),
        seam: i ? seams.line(x, y, x, y + h, { tone: borderTone }) : undefined,
        outline: outlines.rect(none, { fill: 'none', stroke: 'accent', strokeWidth: 'strong' }),
        label: labels.text('', {
          y: y + h / 2,
          size: labelSize,
          anchor: 'middle',
          baseline: 'central',
        }),
      },
    ]),
  );
  const frame = frames.rect(none, { fill: 'none', stroke: borderTone });

  const slotOf = (key: Key) => {
    const slot = slots.get(key);
    if (!slot) throw new Error(`Unknown strip cell: ${key}`);
    return slot;
  };
  const cell = (key: Key) => {
    const { left, cell } = slotOf(key);
    return region({ x: left, y, w: cell.width, h });
  };
  const update: Strip<Key>['update'] = (changes) => {
    for (const [key, change] of Object.entries(changes) as [Key, StripCell][])
      Object.assign(slotOf(key).cell, change);
    let left = x;
    for (const slot of slots.values()) {
      const { cell, fill, seam, outline, label } = slot;
      const { width, tone, labelTone = 'ink', labelWeight = 500 } = cell;
      slot.left = left;
      fill
        .set({ x: left, w: width })
        .tone(tone ?? 'surface')
        .attr('fill-opacity', cell.fillOpacity ?? (tone ? 0.08 : 1));
      seam?.attr('x1', left).attr('x2', left);
      outline
        .set({ x: left, w: width })
        .tone(tone ?? 'accent')
        .opacity(cell.outline ?? 0);
      label
        .set(cell.label ?? '')
        .tone(labelTone)
        .attr('font-weight', labelWeight)
        .attr('x', left + width / 2);
      slot.anchor?.set({ x: left, w: width });
      slot.note?.attr('x', left + width / 2);
      left += width;
    }
    frame.set({ w: left - x });
  };

  for (const [key, { note, tone, labelTone, carry }] of specs) {
    const slot = slotOf(key);
    if (carry) slot.anchor = group.rect(none, { fill: 'none', carry });
    if (note !== undefined)
      slot.note = group.text(note, {
        x,
        y: y + h + linesAway([SMALL], 14)[0],
        size: SMALL,
        tone: labelTone ?? tone ?? 'faint',
        anchor: 'middle',
      });
  }
  update({});
  return Object.assign(group, { cell, update });
}
