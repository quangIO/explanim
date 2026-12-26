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
import { bareScene, scene, withPresenterStops } from '../src/index.js';

describe('scene definitions', () => {
  it('names the opening and keeps the authored order of its beats', () => {
    const shelf = scene('shelf', { title: 'Shelf', beats: { grow: {}, explain: {} } }, () => {});
    expect(shelf.beatNames).toEqual(['start', 'grow', 'explain']);
    expect(shelf.entryFrom).toBe('*');
    expect(withPresenterStops(shelf, [0, 2]).entryFrom).toBe('*');
  });

  it('rejects definitions that could not play as written', () => {
    const reordered = { late: {}, 2: {} } as never;
    expect(() => scene('a', { title: 'A', beats: reordered }, () => {})).toThrow(
      'Rename 2 to step2',
    );
    expect(() => bareScene('b', { title: 'B', caption: 'Shown where?' }, () => {})).toThrow(
      'Use subtitles',
    );
  });
});
