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

import { borderToward, center, sideMid, type Pt, type Rect, type Side } from '../core/geom.js';
import {
  boundsOf,
  draw,
  round,
  strokeVar,
  toneVar,
  type BoxTarget,
  type NodeHandle,
  type StrokeWeight,
  type Tone,
} from './handle.js';
import { clamp, subProgress } from './numeric.js';

export interface ArrowOptions {
  tone?: Tone;
  strokeWidth?: StrokeWeight;
  dashed?: string | boolean;
  headLength?: number;
  /** Which side to attach to. By default, wherever the line meets the border. */
  fromSide?: Side;
  toSide?: Side;
}

export interface Arrow extends NodeHandle<SVGGElement> {
  /** Follow ends that moved. */
  update(): void;
  setEndpoints(from: BoxTarget, to: BoxTarget): void;
  /** Draw the first part of the arrow, 0..1. The head travels with the tip. */
  progress(t: number): void;
}

const HEAD_ANGLE = 0.48;

/** The node, or the part of it that the arrow meets. */
const port = (end: BoxTarget): BoxTarget =>
  end instanceof Element ? end : 'element' in end ? (end.port ?? end.element) : end;
const isRound = (target: BoxTarget) =>
  target instanceof SVGCircleElement || target instanceof SVGEllipseElement;

/** Where both ends can be met along one axis: a box anywhere but near its corners, a dot only in
 * the middle. */
function shared(
  targets: readonly BoxTarget[],
  boxes: readonly Rect[],
  at: 'x' | 'y',
  size: 'w' | 'h',
): number | undefined {
  const spans = boxes.map((box, i) => {
    const inset = isRound(targets[i]) ? box[size] / 2 : Math.min(8, box[size] / 4);
    return [box[at] + inset, box[at] + box[size] - inset];
  });
  const low = Math.max(...spans.map(([start]) => start));
  const high = Math.min(...spans.map(([, end]) => end));
  return low <= high ? (low + high) / 2 : undefined;
}

/** Where a line from inside the target toward `goal` leaves it: a round shape's rim or a box's
 * border. */
function attach(target: BoxTarget, box: Rect, side: Side, inside: Pt, goal: Pt): Pt {
  if (side === 'left' || side === 'right') return { ...sideMid(box, side), y: inside.y };
  if (side !== 'auto') return { ...sideMid(box, side), x: inside.x };
  if (!isRound(target)) return borderToward(box, goal, inside);
  const dx = goal.x - inside.x;
  const dy = goal.y - inside.y;
  const reach = Math.hypot(dx / (box.w / 2), dy / (box.h / 2)) || 1;
  return { x: inside.x + dx / reach, y: inside.y + dy / reach };
}

/** A straight connector, level or upright wherever its ends overlap. Shaft and head are separate,
 * so a dashed line keeps a solid head. */
export function connect(
  group: NodeHandle<SVGGElement>,
  from: BoxTarget,
  to: BoxTarget,
  {
    tone = 'muted',
    strokeWidth = 'base',
    dashed,
    headLength = 9,
    fromSide = 'auto',
    toSide = 'auto',
  }: ArrowOptions,
): Arrow {
  const paint = { fill: 'none', stroke: toneVar(tone), 'stroke-width': strokeVar(strokeWidth) };
  const shaft = draw('path', {
    ...paint,
    'stroke-dasharray': dashed === true ? '5 4' : dashed || undefined,
  });
  const head = draw('path', { ...paint, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  group.element.append(shaft, head);
  group.element.dataset.arrow = '';
  // The theme owns the real width; the round tip must stop half of it short of the target.
  const width = parseFloat(getComputedStyle(shaft).strokeWidth);

  let start: Pt = { x: 0, y: 0 };
  let end: Pt = start;
  const line = (tip: Pt) => {
    const length = Math.hypot(tip.x - start.x, tip.y - start.y);
    const ux = (tip.x - start.x) / length || 0;
    const uy = (tip.y - start.y) / length || 0;
    const back = (distance: number): Pt => ({ x: tip.x - ux * distance, y: tip.y - uy * distance });
    const apex = back(Math.min(width / 2, length * 0.4));
    const stop = back(Math.min(width * 1.15, length * 0.9));
    const size = Math.min(headLength, length);
    const wing = (turn: number): Pt => ({
      x: apex.x - size * (ux * Math.cos(turn) - uy * Math.sin(turn)),
      y: apex.y - size * (uy * Math.cos(turn) + ux * Math.sin(turn)),
    });
    const path = (...points: Pt[]) =>
      'M' + points.map((p) => `${round(p.x)},${round(p.y)}`).join('L');
    shaft.setAttribute('d', path(start, stop));
    head.setAttribute('d', path(wing(-HEAD_ANGLE), apex, wing(HEAD_ANGLE)));
  };

  const update = () => {
    const ends = [port(from), port(to)];
    const [a, b] = ends.map((end) => boundsOf(end, group.element));
    // Aim from center to center, unless the ends overlap and a straighter line will do.
    const [p, q] = [center(a), center(b)];
    const level = shared(ends, [a, b], 'y', 'h');
    const upright = shared(ends, [a, b], 'x', 'w');
    if (level !== undefined && upright === undefined) p.y = q.y = level;
    if (upright !== undefined && level === undefined) p.x = q.x = upright;
    start = attach(ends[0], a, fromSide, p, q);
    end = attach(ends[1], b, toSide, q, p);
    line(end);
  };
  update();

  return Object.assign(group, {
    update,
    setEndpoints(nextFrom: BoxTarget, nextTo: BoxTarget) {
      from = nextFrom;
      to = nextTo;
      update();
    },
    progress(t: number) {
      const at = clamp(t);
      shaft.style.visibility = at > 0.001 ? 'visible' : 'hidden';
      head.style.opacity = String(subProgress(at, 0.08, 0.24));
      line({ x: start.x + (end.x - start.x) * at, y: start.y + (end.y - start.y) * at });
    },
  });
}
