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

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertSafeOutputDir,
  buildPreviewLink,
  captureHandoffs,
  escapeHtml,
  safeSegment,
} from '../src/relay/preview.js';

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

  it('builds gallery debug links using catalog index without duplicating ? or debug', () => {
    expect(buildPreviewLink('../', 0, 0)).toBe('../?debug=1#s0.0');
    expect(buildPreviewLink('http://127.0.0.1:5173/case?case=gallery', 3, 0)).toBe(
      'http://127.0.0.1:5173/case?case=gallery&debug=1#s3.0',
    );
    expect(buildPreviewLink('http://127.0.0.1:5173/case?debug=1#old', 2, 1)).toBe(
      'http://127.0.0.1:5173/case?debug=1#s2.1',
    );
    expect(buildPreviewLink('http://127.0.0.1:5173/case?case=a&debug', 1, 2)).toBe(
      'http://127.0.0.1:5173/case?case=a&debug#s1.2',
    );
  });

  it('refuses nonempty handoff destinations without a valid Explanim manifest', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'explanim-preview-test-'));
    try {
      const marker = join(dir, 'other.txt');
      await writeFile(marker, 'keep me', 'utf8');
      await expect(captureHandoffs({ output: dir, url: 'http://127.0.0.1:1/' })).rejects.toThrow(
        /nonempty directory/i,
      );
      expect(await readFile(marker, 'utf8')).toBe('keep me');

      await writeFile(join(dir, 'meta.json'), '{not-json', 'utf8');
      await expect(captureHandoffs({ output: dir, url: 'http://127.0.0.1:1/' })).rejects.toThrow(
        /unreadable meta\.json/i,
      );
      expect(await readFile(marker, 'utf8')).toBe('keep me');

      await writeFile(join(dir, 'meta.json'), JSON.stringify([]), 'utf8');
      await expect(captureHandoffs({ output: dir, url: 'http://127.0.0.1:1/' })).rejects.toThrow(
        /not an Explanim handoffs manifest/i,
      );
      expect(await readFile(marker, 'utf8')).toBe('keep me');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
