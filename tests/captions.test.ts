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
import { plainText } from '../src/authoring/sceneFrame.js';
import { richCaption, texToPlain } from '../src/math/render.js';

describe('captions with math', () => {
  it('typesets between dollar signs and escapes everything else', () => {
    const { html, plain } = richCaption(String.raw`a < b costs \$5, so $\Delta = +50$.`);
    expect(html).toMatch(/^a &lt; b costs \$5, so <span class="typeset-math"><mjx-container/);
    expect(plain).toBe('a < b costs $5, so Δ = +50.');
    expect(() => richCaption('one $ only')).toThrow('Unclosed $');
  });

  it('never lets TeX reach a subtitle', () => {
    expect(texToPlain(String.raw`\pm 16\,\text{ms}`)).toBe('±16 ms');
    expect(texToPlain(String.raw`12{,}345 + 67`)).toBe('12,345 + 67');
    expect(texToPlain(String.raw`\Delta = -42`)).toBe('Δ = −42');
    expect(texToPlain(String.raw`\frac{a}{b} \in \{\sqrt{2}, \sin x\}`)).toBe('a/b in √2, sin x');
    expect(plainText(richCaption(String.raw`$\frac{1}{2}$`, 'one half'))).toBe('one half');
  });
});
