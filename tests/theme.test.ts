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

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/theme/index.css', 'utf8');
/** Relative luminance of a theme color, as WCAG defines it. */
function luminance(token: string): number {
  const hex = css.match(new RegExp(`--${token}: #([0-9a-f]+);`))![1];
  const channels = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
  const [r, g, b] = channels.match(/../g)!.map((pair) => {
    const c = parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (token: string, ground: string) =>
  (luminance(token) + 0.05) / (luminance(ground) + 0.05);

describe('theme colors', () => {
  it.each(['ink', 'muted', 'faint', 'accent', 'cool', 'danger', 'good', 'violet'])(
    'keeps small type in --%s readable on the stage and on a panel',
    (tone) => {
      expect(contrast(tone, 'bg')).toBeGreaterThan(9);
      expect(contrast(tone, 'surface')).toBeGreaterThan(7);
    },
  );

  it('shows structure clearly and keeps a grid behind it', () => {
    expect(contrast('rule-strong', 'bg')).toBeGreaterThan(3);
    expect(contrast('rule', 'bg')).toBeGreaterThan(1.5);
    expect(contrast('rule', 'bg')).toBeLessThan(2);
  });

  it('tells good from danger by lightness as well as by hue', () => {
    expect(contrast('good', 'danger')).toBeGreaterThan(1.4);
  });
});
