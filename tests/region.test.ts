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
import { scaleLinear } from '../src/authoring/numeric.js';
import { stepPath } from '../src/authoring/plot.js';
import { lerpRegion, region, type RegionLog } from '../src/authoring/region.js';
import { TRANSITION_DURATION, ZOOM_OVERHEAD } from '../src/core/transition/play.js';

const box = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => [x, y, w, h];

describe('regions', () => {
  const page = region({ x: 100, y: 200, w: 1000, h: 400 });

  it('gives fixed tracks their size and shares the rest', () => {
    const { side, main, half } = page.cols({ side: 260, main: '2fr', half: '1fr' }, { gap: 20 });
    expect(box(side)).toEqual([100, 200, 260, 400]);
    expect(box(main)).toEqual([380, 200, 466.6666666666667, 400]);
    expect(half.right).toBeCloseTo(page.right);
    const [top, bottom] = page.rows(2, { gap: 40 });
    expect(box(top)).toEqual([100, 200, 1000, 180]);
    expect(box(bottom)).toEqual([100, 420, 1000, 180]);
  });

  it('insets, aligns and shifts without changing the original', () => {
    expect(box(page.pad({ x: 10, top: 20 }))).toEqual([110, 220, 980, 380]);
    expect(box(page.align({ w: 200, h: 100 }))).toEqual([500, 350, 200, 100]);
    expect(box(page.align({ h: 28, y: 'end' }).shift(0, -8))).toEqual([100, 564, 1000, 28]);
    expect(page.align({ w: 100, x: 0.25 }).x).toBe(325);
    expect(box(page)).toEqual([100, 200, 1000, 400]);
  });

  it('logs named regions for the inspector', () => {
    const log: RegionLog = new Map();
    region({ x: 0, y: 0, w: 100, h: 100 }, log)
      .cols({ left: 40, right: '1fr' })
      .right.rows({ top: 10 });
    expect([...log.keys()]).toEqual(['left', 'right', 'right.top']);
  });

  it('interpolates between two regions', () => {
    const mid = lerpRegion(
      { x: 0, y: 100, w: 200, h: 400 },
      { x: 100, y: 200, w: 400, h: 200 },
      0.5,
    );
    expect(box(mid)).toEqual([50, 150, 300, 300]);
  });

  it('slices step paths to a horizontal window starting at the held value', () => {
    const points = [
      [0, 0],
      [10, 5],
      [30, -5],
    ] as const;
    const x = scaleLinear([0, 40], [0, 400]);
    const y = scaleLinear([-10, 10], [200, 0]);
    expect(stepPath(points, x, y, { from: 15, to: 35 })).toBe('M150,50H300V150H350');
    expect(stepPath(points, x, y, { rightEdge: 400 })).toBe('M0,100H100V50H300V150H400');
  });

  it('derives zoom overhead from transition durations', () => {
    expect(TRANSITION_DURATION.carry).toBeCloseTo(0.8);
    expect(TRANSITION_DURATION.zoom).toBeCloseTo(1.8);
    expect(ZOOM_OVERHEAD).toBeCloseTo(1.0);
  });
});
