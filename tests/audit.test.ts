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
import { inspectHandoff, unionArea } from '../src/devtools/audit.js';

describe('audit', () => {
  it('counts shared area once and ignores what is off the stage', () => {
    const stage = { x: 0, y: 0, w: 100, h: 100 };
    const boxes = [
      { x: 0, y: 0, w: 60, h: 50 },
      { x: 40, y: 0, w: 80, h: 50 },
      { x: 10, y: 80, w: 10, h: 10 },
    ];
    expect(unionArea(boxes, stage)).toBe(5100);
    expect(unionArea([], stage)).toBe(0);
  });

  it('reports broken continuity, not objects that simply enter or leave', () => {
    const issues = inspectHandoff({
      from: 'a',
      to: 'b',
      decisions: [
        { key: 'new', source: 'new', mode: 'unmatched', reason: 'No visible outgoing anchor' },
        { key: 'copy', source: 'origin', mode: 'unmatched', reason: 'No visible outgoing anchor' },
        { key: 'badge', source: 'badge', mode: 'crossfade', reason: 'Retained SVG paint changed' },
      ],
    });
    expect(issues.map(({ message }) => message)).toEqual([
      'a to b: "copy" found no "origin" to continue',
      'a to b: "badge" is retained but its paint changed',
    ]);
  });
});
