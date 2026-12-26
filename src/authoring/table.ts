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

import { h } from '../core/dom.js';
import type { Rect } from '../core/geom.js';
import type { MountCtx } from '../core/types.js';
import { toneVar, type Tone } from './handle.js';

export interface TableCell {
  text: string;
  tone?: Tone;
  size?: number;
  weight?: number;
}
export interface TableRow {
  /** Address the row later, for example as the end of an arrow. */
  id?: string;
  cells: readonly (string | TableCell)[];
  /** Outline and tint the row in this tone. */
  highlight?: Tone;
}
export interface TableOptions {
  rows: readonly TableRow[];
  /** CSS grid columns. Equal widths by default. */
  cols?: string;
  rowHeight?: number;
  caption?: string;
  note?: string;
  noteTone?: Tone;
  /** Keep fixed to the viewport when the in-scene camera moves. Defaults to false. */
  fixed?: boolean;
}

/** An HTML table whose rows share single borders. Text wraps and rows grow like any CSS grid. */
export function createTable(stage: MountCtx, { x, y, w }: Rect, options: TableOptions) {
  const { rows, cols, rowHeight, caption, note, noteTone = 'muted', fixed = false } = options;
  const element = h('div', { class: 'story-table' });
  Object.assign(element.style, { left: `${x}px`, top: `${y}px`, width: `${w}px` });
  if (!fixed) element.dataset.camera = 'world';
  if (caption !== undefined) element.append(h('div', { class: 'story-table-caption' }, caption));

  const body = h('div', { class: 'story-table-rows' });
  body.style.setProperty('--cols', cols ?? `repeat(${rows[0].cells.length}, minmax(0, 1fr))`);
  const byId = new Map<string, HTMLElement>();
  for (const { id, cells, highlight } of rows) {
    const row = h('div', { class: 'story-table-row' });
    if (rowHeight) row.style.minHeight = `${rowHeight}px`;
    if (highlight) {
      row.dataset.highlight = '';
      row.style.setProperty('--highlight', toneVar(highlight));
    }
    for (const cell of cells) {
      const {
        text,
        tone = 'ink',
        size = 15,
        weight = 400,
      } = typeof cell === 'string' ? { text: cell } : cell;
      const node = h('div', {}, text);
      Object.assign(node.style, {
        color: toneVar(tone),
        fontSize: `${size}px`,
        fontWeight: String(weight),
      });
      row.append(node);
    }
    body.append(row);
    if (id) byId.set(id, row);
  }
  element.append(body);

  const footer = note === undefined ? undefined : h('div', { class: 'story-table-note' }, note);
  if (footer) {
    footer.style.color = toneVar(noteTone);
    element.append(footer);
  }
  stage.dom.append(element);
  return {
    element,
    /** The bordered rows alone, without the caption or note. */
    rows: body,
    note: footer,
    row(id: string) {
      const row = byId.get(id);
      if (!row) throw new Error(`Unknown table row: ${id}`);
      return row;
    },
    destroy: () => element.remove(),
  };
}
