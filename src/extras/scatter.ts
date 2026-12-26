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

import { lerp, type Span } from '../authoring/numeric.js';
import type { Pt, Rect } from '../core/geom.js';

/** Deterministic pseudo-random generator returning values in `[0, 1)`. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

export interface PlaceInBoxOptions {
  /** Input domain along x. Default `[0, 1]`. */
  x?: Span;
  /** Input domain along y (maps top to bottom). Default `[0, 1]`. */
  y?: Span;
  /** Fractional inner margin kept clear on each horizontal side (0..0.5). Default `0`. */
  padX?: number;
  /** Fractional inner margin kept clear on each vertical side (0..0.5). Default `0`. */
  padY?: number;
}

/** Project a point in `[x, y]` domain coordinates into `box`, leaving optional fractional padding. */
export function placeInBox(
  box: Rect,
  point: Pt,
  { x = [0, 1], y = [0, 1], padX = 0, padY = 0 }: PlaceInBoxOptions = {},
): Pt {
  const u = (point.x - x[0]) / (x[1] - x[0]);
  const v = (point.y - y[0]) / (y[1] - y[0]);
  return {
    x: lerp(box.x, box.x + box.w, padX + (1 - 2 * padX) * u),
    y: lerp(box.y, box.y + box.h, padY + (1 - 2 * padY) * v),
  };
}

export interface ScatterOptions {
  count: number;
  /** Horizontal sampling range. Default `[0, 1]`. */
  x?: Span;
  /** Vertical sampling range. Default `[0, 1]`. */
  y?: Span;
  /** Minimum pairwise distance (after multiplying deltas by `scale`). Default `0`. */
  minDistance?: number;
  /** Aspect-ratio weights applied when checking `minDistance`. Default `{ x: 1, y: 1 }`. */
  scale?: Pt;
  /** Existing points to keep at least `minDistance` away from. */
  avoid?: readonly Pt[];
  /** Optional extra predicate; return `false` to reject a candidate. */
  accept?: (point: Pt) => boolean;
  /** Numeric seed or custom `[0, 1)` RNG. Default `1`. */
  seed?: number | (() => number);
  /** Cap on sampling attempts so infeasible spacing terminates cleanly. Default `count * 500`. */
  maxAttempts?: number;
}

/** Sample deterministic, non-overlapping 2D points (useful for noise beds and scatter fields). */
export function scatterPoints({
  count,
  x = [0, 1],
  y = [0, 1],
  minDistance = 0,
  scale = { x: 1, y: 1 },
  avoid = [],
  accept,
  seed = 1,
  maxAttempts = Math.max(count * 500, 100),
}: ScatterOptions): Pt[] {
  const next = typeof seed === 'function' ? seed : seededRandom(seed);
  const placed: Pt[] = [];
  const far = (a: Pt, b: Pt) =>
    minDistance <= 0 || Math.hypot((a.x - b.x) * scale.x, (a.y - b.y) * scale.y) > minDistance;
  for (let attempt = 0; placed.length < count && attempt < maxAttempts; attempt++) {
    const point: Pt = { x: lerp(x[0], x[1], next()), y: lerp(y[0], y[1], next()) };
    if (accept && !accept(point)) continue;
    if (avoid.every((other) => far(point, other)) && placed.every((other) => far(point, other)))
      placed.push(point);
  }
  return placed;
}
