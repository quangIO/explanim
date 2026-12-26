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

  it('treats root onUpdate timelines as always active', () => {
    const tl = gsap.timeline({ paused: true, onUpdate: () => {} });
    expect(hasActivity(activeRanges(tl), 10, 11)).toBe(true);
  });
});
