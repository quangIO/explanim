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

import { gsap } from 'gsap';
import { describe, expect, it } from 'vitest';
import { activeRanges, hasActivity } from '../src/presentation/render.js';

describe('render activeRanges and idle detection', () => {
  it('captures tween spans and zero-duration callbacks while skipping idle gaps', () => {
    const tl = gsap.timeline({ paused: true });
    const target = { x: 0 };
    tl.to(target, { x: 1, duration: 0.5 }, 0);
    tl.call(() => {}, [], 1.5);
    tl.to(target, { x: 2, duration: 0.4 }, 3.0);

    const ranges = activeRanges(tl);
    expect(hasActivity(ranges, 0, 0.25)).toBe(true);
    expect(hasActivity(ranges, 0.6, 1.2)).toBe(false);
    expect(hasActivity(ranges, 1.4, 1.6)).toBe(true);
    expect(hasActivity(ranges, 1.7, 2.9)).toBe(false);
    expect(hasActivity(ranges, 2.9, 3.05)).toBe(true);
    expect(hasActivity(ranges, 3.5, 4.0)).toBe(false);
  });

  it('walks nested timelines without collapsing separate intervals', () => {
    const tl = gsap.timeline({ paused: true });
    const child = gsap.timeline();
    child.to({ x: 0 }, { x: 1, duration: 0.2 }, 0.5);
    child.to({ x: 0 }, { x: 1, duration: 0.2 }, 2.0);
    tl.add(child, 1.0);

    const ranges = activeRanges(tl);
    expect(hasActivity(ranges, 0.1, 1.4)).toBe(false);
    expect(hasActivity(ranges, 1.45, 1.55)).toBe(true);
    expect(hasActivity(ranges, 1.8, 2.9)).toBe(false);
    expect(hasActivity(ranges, 2.95, 3.1)).toBe(true);
  });

  it('treats root onUpdate and reversed timelines as always active', () => {
    const tl = gsap.timeline({ paused: true, onUpdate: () => {} });
    expect(hasActivity(activeRanges(tl), 10, 11)).toBe(true);
    const rev = gsap.timeline({ paused: true, reversed: true });
    expect(hasActivity(activeRanges(rev), 10, 11)).toBe(true);
  });

  it('matches unoptimized sampling for scaled leaf tweens at 0.5x, 1x, and 2x', () => {
    for (const scale of [0.5, 1, 2]) {
      const build = () => {
        const tl = gsap.timeline({ paused: true });
        const target = { x: 0 };
        tl.to(target, { x: 100, duration: 1, ease: 'none' }, 0);
        (tl.recent() as gsap.core.Tween).timeScale(scale);
        return { tl, target };
      };
      const duration = 1 / scale;
      const steps = Math.round((duration + 0.5) * 10);
      const ref = build();
      const opt = build();
      const ranges = activeRanges(opt.tl);
      let lastPainted = 0;
      let hasCaptured = false;
      const refValues: number[] = [];
      const optValues: number[] = [];
      for (let i = 1; i <= steps; i++) {
        const t = i / 10;
        ref.tl.time(t, false);
        refValues.push(Number(ref.target.x.toFixed(4)));
        if (!hasCaptured || hasActivity(ranges, lastPainted, t)) {
          opt.tl.time(t, false);
          lastPainted = t;
          hasCaptured = true;
        }
        optValues.push(Number(opt.target.x.toFixed(4)));
      }
      expect(optValues).toEqual(refValues);
      expect(hasActivity(ranges, duration + 0.1, duration + 0.4)).toBe(false);
    }
  });

  it('handles scaled repeats, nested scaled timelines, and zero or infinite spans', () => {
    const tl = gsap.timeline({ paused: true });
    tl.to({ x: 0 }, { x: 1, duration: 1, repeat: 1, yoyo: true, repeatDelay: 0.5 }, 0);
    (tl.recent() as gsap.core.Tween).timeScale(0.5); // 2.5s unscaled -> 5s scaled
    const ranges = activeRanges(tl);
    expect(hasActivity(ranges, 4.2, 4.8)).toBe(true);
    expect(hasActivity(ranges, 5.1, 5.5)).toBe(false);

    const nested = gsap.timeline({ paused: true });
    const child = gsap.timeline({ onStart: () => {}, onComplete: () => {} });
    child.to({ x: 0 }, { x: 1, duration: 0.5 }, 0.5);
    child.timeScale(0.5);
    nested.add(child, 10);
    const nestedRanges = activeRanges(nested);
    expect(hasActivity(nestedRanges, 9.9, 10.1)).toBe(true);
    expect(hasActivity(nestedRanges, 10.2, 10.8)).toBe(false);
    expect(hasActivity(nestedRanges, 11.2, 11.8)).toBe(true);
    expect(hasActivity(nestedRanges, 12.2, 12.8)).toBe(false);

    const inf = gsap.timeline({ paused: true });
    inf.to({ x: 0 }, { x: 1, duration: 1, repeat: -1 }, 2);
    expect(hasActivity(activeRanges(inf), 1.0, 1.5)).toBe(false);
    expect(hasActivity(activeRanges(inf), 500, 501)).toBe(true);

    const zero = gsap.timeline({ paused: true });
    zero.to({ x: 0 }, { x: 1, duration: 1 }, 1);
    (zero.recent() as gsap.core.Tween).timeScale(0);
    expect(hasActivity(activeRanges(zero), 0.1, 0.5)).toBe(false);
    expect(hasActivity(activeRanges(zero), 50, 51)).toBe(true);
  });
});
