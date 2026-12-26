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
  alignAnchors,
  cueTime,
  findSpeechOverlaps,
  formatTimingModule,
  narrationSubtitles,
  parseScript,
  planNarration,
} from '../src/relay/narration.js';

describe('narration cue alignment and planning', () => {
  it('parses [cue] markers and ignores comments and blank lines', () => {
    const parsed = parseScript(`
      # Opening
      intro/start = Hello [wave]world, [end]friend.

      intro/next = Plain line.
    `);
    expect(parsed).toEqual({
      'intro/start': { text: 'Hello world, friend.', cues: { wave: 6, end: 13 } },
      'intro/next': { text: 'Plain line.', cues: {} },
    });
  });

  it('anchors punctuation breaks to measured pauses and interpolates cues', () => {
    const text = 'Wait. Now look closely.';
    const silences = [[1.0, 1.5]] as const;
    expect(alignAnchors(text, 4.0, silences)).toEqual([[5, 1.0, 1.5]]);
    expect(cueTime(text, 4.0, silences, 0)).toBe(0);
    expect(cueTime(text, 4.0, silences, 6)).toBe(1.5);
    expect(cueTime(text, 4.0, silences, text.length)).toBeCloseTo(4.0);
  });

  it('plans holds, detects overlaps, formats timing module and emits subtitles', () => {
    const script = parseScript(`
      a/start = First [go]beat.
      a/end = Second beat.
    `);
    const lines = [
      { key: 'a/start', ...script['a/start'], duration: 2.0, silences: [] },
      { key: 'a/end', ...script['a/end'], duration: 1.5, silences: [] },
    ];
    const stops = [
      { scene: 'a', beat: 'start', startSec: 0, motionSec: 1.0, endSec: 2.82 },
      { scene: 'a', beat: 'end', startSec: 2.82, motionSec: 0.4, endSec: 5.44 },
    ];
    const plan = planNarration(lines, stops);
    expect(plan[0].hold).toBeCloseTo(1.82);
    expect(plan[0].cues.go).toBeGreaterThan(0.3);
    expect(plan[1].hold).toBeCloseTo(2.22);
    expect(findSpeechOverlaps(plan)).toEqual([]);

    const tight = [
      { ...plan[0], speechEndSec: 3.1 },
      { ...plan[1], speechStartSec: 3.0 },
    ];
    expect(findSpeechOverlaps(tight)).toEqual([
      { previous: 'a/start', next: 'a/end', gapSec: -0.1 },
    ]);

    const ts = formatTimingModule(plan);
    expect(ts).toContain('export const hold =');
    expect(ts).toContain('export const cue =');
    expect(ts).toContain('"a/end": { hold: 2.22, cues: {} }');

    const subs = narrationSubtitles(plan)!;
    expect(subs.srt).toContain('00:00:00,300 --> 00:00:02,480\nFirst beat.');
    expect(subs.vtt).toMatch(/^WEBVTT/);
  });
});
