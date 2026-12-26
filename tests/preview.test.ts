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
import { assertSafeOutputDir, escapeHtml, safeSegment } from '../src/relay/preview.js';

describe('preview output hardening', () => {
  it('escapes HTML syntax characters for generated gallery markup', () => {
    expect(escapeHtml(`<a href="x&y">'z'</a>`)).toBe(
      '&lt;a href=&quot;x&amp;y&quot;&gt;&#39;z&#39;&lt;/a&gt;',
    );
  });

  it('sanitizes scene and beat identifiers into safe filename segments', () => {
    expect(safeSegment('zoom-out')).toBe('zoom-out');
    expect(safeSegment('step_2')).toBe('step_2');
    expect(safeSegment('../../etc/passwd')).toBe('etc_passwd');
    expect(safeSegment('a/b:c?d')).toBe('a_b_c_d');
    expect(safeSegment('...')).toBe('item');
    expect(safeSegment('')).toBe('item');
  });

  it('rejects root, home, cwd, and ancestors of cwd before recursive removal', () => {
    const cwd = '/tmp/work/project';
    const home = '/home/tester';
    expect(() => assertSafeOutputDir('/', cwd, home)).toThrow(/unsafe output directory/i);
    expect(() => assertSafeOutputDir(home, cwd, home)).toThrow(/unsafe output directory/i);
    expect(() => assertSafeOutputDir(cwd, cwd, home)).toThrow(/unsafe output directory/i);
    expect(() => assertSafeOutputDir('/tmp/work', cwd, home)).toThrow(/unsafe output directory/i);
    expect(() => assertSafeOutputDir('/tmp/handoffs', cwd, home)).not.toThrow();
    expect(() => assertSafeOutputDir('/tmp/work/project/out', cwd, home)).not.toThrow();
  });
});
