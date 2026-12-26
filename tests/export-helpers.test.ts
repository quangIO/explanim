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

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  chaptersMetadata,
  formatChapters,
  formatFromPath,
  hasVideoFilterFlag,
  runFfmpeg,
  segmentExtension,
} from '../src/relay/encode.js';
import { renderVideo } from '../src/relay/render.js';
import {
  assembleNarration,
  cueTimesFromWords,
  formatTimingModule,
  importWordAlignment,
  measureClip,
  parseMarkedLine,
  parseSilenceLog,
  probeAudioDuration,
} from '../src/relay/narration.js';

describe('export format and chapter helpers', () => {
  it('infers container format and segment extension from file path', () => {
    expect(formatFromPath('out/video.mp4')).toBe('mp4');
    expect(formatFromPath('out/video.WEBM')).toBe('webm');
    expect(formatFromPath('out/overlay.mov')).toBe('mov');
    expect(formatFromPath('out/clip.gif')).toBe('gif');
    expect(() => formatFromPath('out/clip.avi')).toThrow(/mp4, \.webm, \.mov, or \.gif/i);
    expect(segmentExtension('gif')).toBe('mkv');
    expect(segmentExtension('mp4')).toBe('mp4');
  });

  it('rejects combining burned subtitles with custom video filter flags', async () => {
    for (const flag of ['-vf', '-filter', '-filter:v', '-filter:v:0', '-filter_complex', '-lavfi'])
      expect(hasVideoFilterFlag([flag, 'hflip'])).toBe(true);
    expect(hasVideoFilterFlag(['-af', 'volume=0.5', '-filter:a', 'loudnorm'])).toBe(false);
    expect(hasVideoFilterFlag(undefined)).toBe(false);

    const dir = await mkdtemp(join(tmpdir(), 'explanim-burn-test-'));
    try {
      await expect(
        renderVideo({
          output: join(dir, 'out.mp4'),
          url: 'http://127.0.0.1:1/',
          subtitles: 'burn',
          videoArgs: ['-vf', 'hflip'],
        }),
      ).rejects.toThrow(/cannot combine subtitles: "burn"/i);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('formats FFMETADATA1 chapters with escaping and YouTube timestamps', () => {
    const chapters = [
      { scene: 'a', title: 'Intro = 1; #ok', startSec: 0, endSec: 65.25 },
      { scene: 'b', title: 'Deep dive', startSec: 65.25, endSec: 120 },
    ];
    const meta = chaptersMetadata(chapters);
    expect(meta).toContain(';FFMETADATA1');
    expect(meta).toContain('START=0\nEND=65250\ntitle=Intro \\= 1\\; \\#ok');
    expect(meta).toContain('START=65250\nEND=120000\ntitle=Deep dive');
    expect(formatChapters(chapters)).toBe('0:00 Intro = 1; #ok\n1:05 Deep dive');

    expect(
      formatChapters([
        { scene: 'a', title: 'Start', startSec: 0, endSec: 3661 },
        { scene: 'b', title: 'Late', startSec: 3661, endSec: 3700 },
      ]),
    ).toBe('0:00:00 Start\n1:01:01 Late');
  });
});

describe('narration alignment import and FFmpeg helpers', () => {
  it('imports flat and Whisper-style word alignments and maps cue markers', () => {
    const whisper = {
      segments: [
        {
          words: [
            { word: ' Hello', start: 0.1, end: 0.4 },
            { word: 'world,', start: 0.45, end: 0.8 },
          ],
        },
        {
          words: [
            { word: 'focus', start: 1.2, end: 1.55 },
            { word: 'here.', start: 1.6, end: 1.9 },
          ],
        },
      ],
    };
    const words = importWordAlignment(whisper);
    expect(words).toHaveLength(4);
    expect(words[0].word).toBe('Hello');

    const marked = parseMarkedLine('Hello [w]world, [f]focus here.[end]');
    expect(cueTimesFromWords(marked, words)).toEqual({ w: 0.45, f: 1.2, end: 1.9 });
  });

  it('parses silencedetect logs including trailing open silences', () => {
    const log = [
      '[silencedetect @ 0x1] silence_start: 0.5',
      '[silencedetect @ 0x1] silence_end: 1.25 | silence_duration: 0.75',
      '[silencedetect @ 0x1] silence_start: 3.0',
    ].join('\n');
    expect(parseSilenceLog(log, 3.8)).toEqual([
      [0.5, 1.25],
      [3.0, 3.8],
    ]);
  });

  it('safely quotes apostrophes and special characters in formatTimingModule', () => {
    const ts = formatTimingModule([
      {
        key: "it's/a\\b",
        hold: 1.5,
        cues: { 'next-up': 0.8 },
        startSec: 0,
        endSec: 2,
        speechStartSec: 0.2,
        speechEndSec: 1.1,
        subtitle: 'ok',
      },
    ]);
    expect(ts).toContain(String.raw`"it's/a\\b": { hold: 1.5, cues: { "next-up": 0.8 } }`);
  });

  it('measures pauses and assembles delayed clips with a music bed', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'explanim-nar-'));
    try {
      const clip = join(dir, 'clip.wav');
      const bed = join(dir, 'bed.wav');
      const master = join(dir, 'master.wav');
      // 0.3s tone, 0.4s silence, 0.3s tone
      await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'sine=f=440:d=0.3',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=44100:cl=mono:d=0.4',
        '-f',
        'lavfi',
        '-i',
        'sine=f=660:d=0.3',
        '-filter_complex',
        '[0:a][1:a][2:a]concat=n=3:v=0:a=1[a]',
        '-map',
        '[a]',
        '-y',
        clip,
      ]);
      await runFfmpeg(['-f', 'lavfi', '-i', 'sine=f=220:d=0.5', '-y', bed]);

      const measured = await measureClip(clip, { noiseDb: -35, minDuration: 0.2 });
      expect(measured.duration).toBeCloseTo(1.0, 1);
      expect(measured.silences.length).toBeGreaterThanOrEqual(1);
      expect(measured.silences[0][1] - measured.silences[0][0]).toBeGreaterThan(0.25);

      await assembleNarration({
        output: master,
        duration: 2.5,
        clips: [{ file: clip, startSec: 0.5 }],
        bed: { file: bed, volumeDb: -24, fadeOutSec: 0.5 },
        loudnorm: true,
      });
      expect(await probeAudioDuration(master)).toBeCloseTo(2.5, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
