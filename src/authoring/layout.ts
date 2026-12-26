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
import {
  boundsOf,
  elementOf,
  round,
  type BoxTarget,
  type NodeHandle,
  type Target,
} from './handle.js';

type Align = 'start' | 'center' | 'end';
type Side = 'above' | 'below' | 'leftOf' | 'rightOf' | 'in';

/** Name one neighbor: `{ below: chart }`, `{ in: region }` to center, or `{ in: point }`. */
export type Placement = Partial<Record<Side, BoxTarget>> & {
  /** Space between the two boxes. Default 10. */
  gap?: number;
  /** Line up the near edges, the middles or the far edges. Default `'center'`. */
  align?: Align;
};

const SIDES = ['above', 'below', 'leftOf', 'rightOf', 'in'] as const;
export const isPlaced = (options: Placement) => SIDES.some((side) => options[side] !== undefined);

const along = (align: Align, start: number, span: number, size: number) =>
  start + (span - size) * { start: 0, center: 0.5, end: 1 }[align];

/** Height of a capital or a digit, as a share of the font size. */
export const CAP = 0.7;
/** Secondary text: ticks, notes and the later lines of a label. */
export const SMALL = 14;
/** Row names and y-axis tick labels end this far left of the axis, so they share one edge. */
export const GUTTER = 16;

/** Baselines of lines that begin `distance` from a point and lead away from it. Spacing runs from
 * ink to ink, so labels above and below the same point mirror each other at any size. */
export function linesAway(sizes: readonly number[], distance: number, up = false): number[] {
  let edge = distance;
  return sizes.map((size) => {
    const cap = size * CAP;
    const baseline = up ? -edge : edge + cap;
    edge += cap + 9;
    return baseline;
  });
}

/** Baseline of a tick label below a horizontal axis, matching what `plot` draws. */
export const BELOW_AXIS = linesAway([SMALL], 11)[0];

/** The corner where a box of this size belongs next to, or centered in, `anchor`. */
export function placeBox(
  { w, h }: { w: number; h: number },
  anchor: Rect,
  side: Side,
  { gap = 10, align = 'center' }: { gap?: number; align?: Align } = {},
): Pt {
  const x = along(side === 'in' ? 'center' : align, anchor.x, anchor.w, w);
  const y = along(side === 'in' ? 'center' : align, anchor.y, anchor.h, h);
  switch (side) {
    case 'in':
      return { x, y };
    case 'above':
      return { x, y: anchor.y - gap - h };
    case 'below':
      return { x, y: anchor.y + anchor.h + gap };
    case 'leftOf':
      return { x: anchor.x - gap - w, y };
    case 'rightOf':
      return { x: anchor.x + anchor.w + gap, y };
  }
}

/** Corners of a row or column of boxes. `anchor` says which end sits on the starting point. */
export function stackBoxes(
  sizes: readonly { w: number; h: number }[],
  direction: 'row' | 'column',
  { x = 0, y = 0, gap = 12, align = 'center' as Align, anchor = 'start' as Align } = {},
): Pt[] {
  const row = direction === 'row';
  const length = sizes.reduce((sum, { w, h }) => sum + (row ? w : h), gap * (sizes.length - 1));
  const breadth = Math.max(0, ...sizes.map(({ w, h }) => (row ? h : w)));
  let cursor = along(anchor, row ? x : y, 0, length);
  return sizes.map(({ w, h }) => {
    const at = row
      ? { x: cursor, y: along(align, y, breadth, h) }
      : { x: along(align, x, breadth, w), y: cursor };
    cursor += (row ? w : h) + gap;
    return at;
  });
}

/** Translate a node so its bounds land on `to`, keeping any scale or rotation it already has. */
function moveTo(target: Target, to: Pt, stage: SVGGraphicsElement): void {
  const element = elementOf(target);
  const from = boundsOf(element, stage);
  if (!(element instanceof SVGGraphicsElement)) {
    element.style.position = 'absolute';
    element.style.left = `${round((parseFloat(element.style.left) || 0) + to.x - from.x)}px`;
    element.style.top = `${round((parseFloat(element.style.top) || 0) + to.y - from.y)}px`;
    return;
  }
  const parent = (element.parentNode as SVGGraphicsElement).getScreenCTM()!;
  const { a, b, c, d } = parent.inverse().multiply(stage.getScreenCTM()!);
  const dx = a * (to.x - from.x) + c * (to.y - from.y);
  const dy = b * (to.x - from.x) + d * (to.y - from.y);
  const own = element.transform.baseVal.consolidate()?.matrix;
  const x = round((own?.e ?? 0) + dx);
  const y = round((own?.f ?? 0) + dy);
  const plain = !own || (own.a === 1 && own.b === 0 && own.c === 0 && own.d === 1);
  element.setAttribute(
    'transform',
    plain ? `translate(${x} ${y})` : `matrix(${own.a} ${own.b} ${own.c} ${own.d} ${x} ${y})`,
  );
}

/** Position a mounted SVG or HTML node relative to another node, region or point. */
export function place(target: Target, placement: Placement, stage: SVGGraphicsElement): void {
  const side = SIDES.find((name) => placement[name] !== undefined);
  if (!side) throw new Error('Place it above, below, leftOf, rightOf or in something');
  const to = placement[side]!;
  const { style } = elementOf(target);
  const { display } = style;
  // A label can live in the group it annotates. Measure that group without it.
  const within = (to instanceof Element || 'element' in to) && elementOf(to);
  if (within && within.contains(elementOf(target))) style.display = 'none';
  const anchor = boundsOf(to, stage);
  style.display = display;
  moveTo(target, placeBox(boundsOf(target, stage), anchor, side, placement), stage);
}

export interface StackOptions {
  /** Center the whole stack in a region. */
  in?: BoxTarget;
  /** Or start it at a point. */
  x?: number;
  y?: number;
  /** Which end of the stack sits on that point. Default `'start'`. */
  anchor?: Align;
  gap?: number;
  align?: Align;
}

export interface Stack extends NodeHandle<SVGGElement> {
  /** Measure the children again after one of them changes size. */
  layout(): void;
}

/** Lay out mounted nodes in a row or column. They move into `group`, so the stack is one node. */
export function createStack(
  group: NodeHandle<SVGGElement>,
  direction: 'row' | 'column',
  children: readonly Target[],
  { in: box, ...options }: StackOptions,
  stage: SVGGraphicsElement,
): Stack {
  const nodes = children.map(elementOf);
  group.element.append(...nodes);
  const layout = () => {
    // Children are measured in the group, which itself may sit inside a moved or scaled one.
    const space = group.element;
    const corners = stackBoxes(
      nodes.map((node) => boundsOf(node, space)),
      direction,
      options,
    );
    nodes.forEach((node, i) => moveTo(node, corners[i], space));
    if (box) place(group, { in: box }, stage);
  };
  layout();
  return Object.assign(group, { layout });
}
