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
import {
  STAGE_PRESETS,
  createVideoSlide,
  diffLines,
  portrait,
  portraitScene,
  scene,
  square,
  squareScene,
  tokenizeCode,
} from '../src/index.js';

describe('code block tokenizer and diff', () => {
  it('tokenizes TypeScript keywords, types, calls, strings, numbers, and comments', () => {
    const lines = tokenizeCode(
      ['/* block', '   comment */', 'const item: Widget = build("hi\\"x", 0xff_1); // note'].join(
        '\n',
      ),
      'ts',
    );
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual([{ kind: 'comment', text: '/* block' }]);
    expect(lines[1]).toEqual([{ kind: 'comment', text: '   comment */' }]);
    expect(lines[2].filter((t) => t.kind !== 'plain' && t.kind !== 'operator')).toEqual([
      { kind: 'keyword', text: 'const' },
      { kind: 'type', text: 'Widget' },
      { kind: 'fn', text: 'build' },
      { kind: 'string', text: '"hi\\"x"' },
      { kind: 'number', text: '0xff_1' },
      { kind: 'comment', text: '// note' },
    ]);
  });

  it('handles Python, case-insensitive SQL, and plain text', () => {
    const py = tokenizeCode('def f(x): # count', 'py')[0];
    expect(py.some((t) => t.kind === 'keyword' && t.text === 'def')).toBe(true);
    expect(py.some((t) => t.kind === 'comment' && t.text === '# count')).toBe(true);

    const sql = tokenizeCode('SELECT id FROM items -- all', 'sql')[0];
    expect(sql.filter((t) => t.kind === 'keyword').map((t) => t.text)).toEqual(['SELECT', 'FROM']);
    expect(sql.at(-1)).toEqual({ kind: 'comment', text: '-- all' });

    expect(tokenizeCode('raw line', 'plain')).toEqual([[{ kind: 'plain', text: 'raw line' }]]);
  });

  it('computes ordered LCS line diffs', () => {
    const entries = diffLines('a\nb\nc\nd', 'a\nx\nc\nd\ne');
    expect(entries.map((e) => `${e.kind}:${e.text}`)).toEqual([
      'same:a',
      'removed:b',
      'added:x',
      'same:c',
      'same:d',
      'added:e',
    ]);
  });
});

describe('stage presets, scene metadata, and aspect themes', () => {
  it('exposes standard stage presets and portrait/square helpers', () => {
    expect(STAGE_PRESETS.landscape).toEqual({ width: 1280, height: 720 });
    expect(STAGE_PRESETS.portrait).toEqual({ width: 720, height: 1280 });
    expect(STAGE_PRESETS.square).toEqual({ width: 1080, height: 1080 });
    expect(portrait.frame.layout.width).toBeLessThan(STAGE_PRESETS.portrait.width);
    expect(square.frame.layout.width).toBeLessThan(STAGE_PRESETS.square.width);
    expect(portraitScene('p', { title: 'Short' }, () => {}).id).toBe('p');
    expect(squareScene('q', { title: 'Card' }, () => {}).id).toBe('q');
  });

  it('propagates chapter and transition metadata onto scenes and video slides', () => {
    const s = scene(
      'intro',
      { chapter: 'Part 1', title: 'Opening', transition: { kind: 'slide', duration: 0.4 } },
      () => {},
    );
    expect(s.chapter).toBe('Part 1');
    expect(s.transition).toEqual({ kind: 'slide', duration: 0.4 });

    const v = createVideoSlide({
      id: 'clip',
      title: 'Demo',
      chapter: 'Part 2',
      transition: 'cut',
      hold: 3,
      source: { type: 'file', src: '/demo.mp4' },
    });
    expect(v.chapter).toBe('Part 2');
    expect(v.transition).toBe('cut');
    expect(v.holds).toEqual([3]);
  });
});
