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
import { linesAway, placeBox, stackBoxes } from '../src/authoring/layout.js';
import { scaleLinear, subProgress } from '../src/authoring/numeric.js';
import { safeArea } from '../src/authoring/sceneFrame.js';
import { cinema, editorial } from '../src/theme/index.js';

describe('scene layout', () => {
  const chart = { x: 100, y: 100, w: 200, h: 80 };
  const label = { w: 40, h: 20 };

  it('places a box on each side of its neighbor, or centered in it', () => {
    expect(placeBox(label, chart, 'above', { gap: 8 })).toEqual({ x: 180, y: 72 });
    expect(placeBox(label, chart, 'below', { gap: 8, align: 'start' })).toEqual({ x: 100, y: 188 });
    expect(placeBox(label, chart, 'leftOf', { align: 'end' })).toEqual({ x: 50, y: 160 });
    expect(placeBox(label, chart, 'rightOf')).toEqual({ x: 310, y: 130 });
    expect(placeBox(label, { x: 10, y: 10, w: 0, h: 0 }, 'in')).toEqual({ x: -10, y: 0 });
  });

  it('stacks boxes from either end or around the middle', () => {
    const sizes = [label, { w: 60, h: 40 }];
    expect(stackBoxes(sizes, 'row', { x: 200, y: 10, gap: 10, anchor: 'end' })).toEqual([
      { x: 90, y: 20 },
      { x: 140, y: 10 },
    ]);
    expect(
      stackBoxes(sizes, 'column', { x: 10, y: 100, gap: 8, anchor: 'center', align: 'start' }),
    ).toEqual([
      { x: 10, y: 66 },
      { x: 10, y: 94 },
    ]);
  });

  it('leads lines away from a point the same way up as down', () => {
    // Capitals are 14 and 9.8 units tall. Each span below runs from their top to the baseline.
    const spans = (up: boolean) =>
      linesAway([20, 14], 18, up).map((y, i) => [y - [14, 9.8][i], y].map((v) => +v.toFixed(1)));
    expect(spans(false)).toEqual([
      [18, 32],
      [41, 50.8],
    ]);
    expect(spans(true)).toEqual([
      [-32, -18],
      [-50.8, -41],
    ]);
  });

  it('leaves the diagram the space its frame does not use, on any stage', () => {
    const stage = { width: 1280, height: 720 };
    expect(safeArea(stage, editorial.frame)).toEqual({ x: 96, y: 236, w: 1088, h: 428 });
    expect(safeArea(stage, cinema.frame)).toEqual({ x: 80, y: 96, w: 1120, h: 518 });
    expect(safeArea(stage)).toEqual({ x: 64, y: 48, w: 1152, h: 624 });
    const narrow = { layout: { x: 64, width: 832, chapterY: 36, titleY: 68, captionY: 144 } };
    expect(safeArea({ width: 960, height: 540 }, narrow)).toEqual({
      x: 64,
      y: 200,
      w: 832,
      h: 284,
    });
  });

  it('maps values and splits progress into parts', () => {
    const scale = scaleLinear([0, 100], [210, 10]);
    expect([scale(0), scale(50), scale(100)]).toEqual([210, 110, 10]);
    expect(() => scaleLinear([5, 5], [0, 1])).toThrow('two different');
    expect([0, 0.5, 0.75, 1].map((t) => subProgress(t, 0.5, 1))).toEqual([0, 0, 0.5, 1]);
    expect(subProgress(0.5, 0, 1, 'power2.out')).toBe(0.875);
  });
});
