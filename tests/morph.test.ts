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
import { pairGraphs } from '../src/core/transition/pathMorph.js';
import { scaleDasharray } from '../src/core/transition/screenPaint.js';
import { carry } from '../src/core/continuity.js';

function fakeElement() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute(k: string, v: string) {
      attrs.set(k, v);
    },
    removeAttribute(k: string) {
      attrs.delete(k);
    },
  } as unknown as Element & { attrs: Map<string, string> };
}

describe('morph continuity and dash scaling', () => {
  it('sets and clears the morph continuity attribute', () => {
    const el = fakeElement();
    carry(el, 'curve', { morph: true });
    expect(el.attrs.get('data-continuity')).toBe('curve');
    expect(el.attrs.get('data-continuity-morph')).toBe('true');
    carry(el, 'curve', { morph: false });
    expect(el.attrs.has('data-continuity-morph')).toBe(false);
  });

  it('pairs two graphs place by place, so steps stay upright on the way', () => {
    const flat = [0, 50, 100, 50];
    const step = [0, 50, 40, 50, 40, 10, 100, 10];
    expect(pairGraphs(flat, step)).toEqual([
      [0, 50, 40, 50, 40, 50, 100, 50],
      [0, 50, 40, 50, 40, 10, 100, 10],
    ]);
    // The same shape further on moves as one piece, whatever its width.
    const [from, to] = pairGraphs(step, [200, 50, 220, 50, 220, 10, 250, 10]);
    expect(from).toEqual(step);
    expect(to).toEqual([200, 50, 220, 50, 220, 10, 250, 10]);
  });

  it('scales numeric CSS stroke-dasharray values and rejects none', () => {
    expect(scaleDasharray('none', 1.5)).toBeUndefined();
    expect(scaleDasharray('', 1.5)).toBeUndefined();
    expect(scaleDasharray('6, 4', 1.5)).toBe('9 6');
    expect(scaleDasharray('8px 4px', 0.5)).toBe('4 2');
  });
});
