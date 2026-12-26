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
import { aimCamera } from '../src/core/transition/zoom.js';

type Box = [left: number, top: number, width: number, height: number];
const pair = (...ends: [Box, Box]) => {
  const [from, to] = ends.map(([left, top, width, height]) => ({
    box: { left, top, width, height },
  }));
  return { from, to };
};
const flip = ({ from, to }: ReturnType<typeof pair>) => ({ from: to, to: from });
const land = ({ scale, x, y }: { scale: number; x: number; y: number }, [px, py]: number[]) =>
  [x + (px - x) * scale, y + (py - y) * scale].map((value) => +value.toFixed(6));

describe('camera aim', () => {
  // A tall window on a map opens into a wide frame. Both scenes show the dot inside it.
  const frame = pair([370, 140, 120, 420], [80, 110, 1080, 380]);
  const dot = pair([423, 270, 14, 14], [613, 210, 14, 14]);
  const outside = pair([900, 270, 14, 14], [900, 600, 14, 14]);
  const aim = aimCamera(frame, [dot, outside])!;

  it('fills the new frame at one scale and holds on to what both scenes show inside', () => {
    expect(aim.scale).toBe(9);
    expect([370, 490].map((x) => land(aim, [x, 0])[0])).toEqual([80, 1160]);
    expect(land(aim, [430, 277])).toEqual([620, 217]);
  });

  it('flies the same path backward on the way out', () => {
    const back = aimCamera(flip(frame), [flip(dot), flip(outside)])!;
    expect(back.scale).toBeCloseTo(1 / aim.scale);
    expect([back.x, back.y].map((v) => +v.toFixed(6))).toEqual(
      [aim.x, aim.y].map((v) => +v.toFixed(6)),
    );
  });

  it('leaves frames of nearly the same size to the plain handoff', () => {
    expect(aimCamera(pair([0, 0, 100, 100], [500, 200, 105, 105]))).toBeUndefined();
  });
});
