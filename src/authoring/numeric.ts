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

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

/** Progress through one part of a longer move: 0 before `start`, 1 after `end`. */
export function subProgress(t: number, start: number, end: number, ease = 'none'): number {
  return gsap.parseEase(ease)(clamp((t - start) / (end - start)));
}

export type Span = readonly [number, number];
export type Scale = (value: number) => number;

/** Map data values to stage units. */
export function scaleLinear([d0, d1]: Span, [r0, r1]: Span): Scale {
  if (d0 === d1) throw new Error('A scale needs two different domain values');
  return (value) => lerp(r0, r1, (value - d0) / (d1 - d0));
}
