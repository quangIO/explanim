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

import { describe, expect, it } from 'vitest';
import {
  drawIcon,
  ICONS,
  packSpans,
  placeInBox,
  scatterPoints,
  seededRandom,
  type IconName,
} from '../src/extras/index.js';
import type { Canvas } from '../src/authoring/canvas.js';

function stubCanvas(): Canvas & { count: number } {
  const self = {
    count: 0,
    attr() {
      return self;
    },
    group() {
      return self;
    },
    rect() {
      self.count++;
      return self;
    },
    circle() {
      self.count++;
      return self;
    },
    line() {
      self.count++;
      return self;
    },
    path() {
      self.count++;
      return self;
    },
  };
  return self as unknown as Canvas & { count: number };
}

describe('explanim/extras', () => {
  it('generates repeatable pseudo-random values in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const seq = Array.from({ length: 5 }, () => a());
    expect(seq).toEqual(Array.from({ length: 5 }, () => b()));
    for (const v of seq) expect(v >= 0 && v < 1).toBe(true);
  });

  it('projects points into a padded box', () => {
    const box = { x: 100, y: 200, w: 400, h: 100 };
    expect(placeInBox(box, { x: 0, y: 0 }, { x: [0, 100], padY: 0.1 })).toEqual({ x: 100, y: 210 });
    expect(placeInBox(box, { x: 50, y: 1 }, { x: [0, 100], padY: 0.1 })).toEqual({
      x: 300,
      y: 290,
    });
  });

  it('scatters deterministic points obeying spacing, avoid list, predicate and attempt cap', () => {
    const avoid = [{ x: 50, y: 0.5 }];
    const opts = {
      count: 15,
      x: [0, 100] as const,
      y: [0, 1] as const,
      minDistance: 12,
      scale: { x: 1, y: 100 },
      avoid,
      accept: ({ x }: { x: number }) => x >= 10,
      seed: 7,
    };
    const pts = scatterPoints(opts);
    expect(pts).toEqual(scatterPoints(opts));
    expect(pts.length).toBe(15);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(10);
      expect(Math.hypot(p.x - 50, (p.y - 0.5) * 100)).toBeGreaterThan(12);
    }
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 1; j < pts.length; j++)
        expect(Math.hypot(pts[i].x - pts[j].x, (pts[i].y - pts[j].y) * 100)).toBeGreaterThan(12);

    // Impossible spacing stops cleanly at maxAttempts.
    expect(scatterPoints({ count: 50, minDistance: 10, maxAttempts: 20 })).toHaveLength(1);
  });

  it('packs variable-width spans end to end', () => {
    expect(packSpans([10, 25, 15], 5)).toEqual([
      { at: 5, w: 10 },
      { at: 15, w: 25 },
      { at: 40, w: 15 },
    ]);
  });

  it('draws every bundled icon without error', () => {
    const names = Object.keys(ICONS) as IconName[];
    expect(names.length).toBeGreaterThanOrEqual(14);
    for (const name of names) {
      const canvas = stubCanvas();
      drawIcon(canvas, name, { x: 100, y: 200, size: 48, tone: 'cool' });
      expect(canvas.count).toBeGreaterThan(0);
    }
  });
});
