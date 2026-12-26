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

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { runFfmpeg } from './encode.js';
import type { DeckStop } from './page.js';
import { timedSubtitleFiles, type TimedSubtitle } from './subtitles.js';

export type Silence = readonly [startSec: number, endSec: number];
export interface ScriptLine {
  text: string;
  /** Character index inside `text` where each `[cue]` marker stood. */
  cues: Record<string, number>;
}

/** Strip `[name]` cue markers from one script line, returning the clean text and offsets. */
export function parseMarkedLine(marked: string): ScriptLine {
  const cues: Record<string, number> = {};
  let text = '';
  for (const part of marked.split(/(\[\w+\])/)) {
    if (/^\[\w+\]$/.test(part)) cues[part.slice(1, -1)] = text.length;
    else text += part;
  }
  return { text, cues };
}

/** Parse a `scene/beat = Some [cue]text.` script file. Blank lines and `#` comments are skipped. */
export function parseScript(source: string): Record<string, ScriptLine> {
  const out: Record<string, ScriptLine> = {};
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) throw new Error(`Expected "scene/beat = text", got: ${line}`);
    out[line.slice(0, eq).trim()] = parseMarkedLine(line.slice(eq + 1).trim());
  }
  return out;
}

export type Anchor = readonly [charIndex: number, startSec: number, endSec: number];

/** Match punctuation breaks in `text` to measured pause intervals in order via dynamic programming. */
export function alignAnchors(
  text: string,
  duration: number,
  silences: readonly Silence[],
): Anchor[] {
  const cuts: { index: number; mark: string }[] = [];
  for (const match of text.matchAll(/[,.:?](?=\s)/g))
    cuts.push({ index: match.index + match[0].length, mark: match[0] });
  const totalPause = silences.reduce((sum, [a, b]) => sum + (b - a), 0);
  const speech = duration - totalPause;
  const pauseBefore = [0];
  for (const [a, b] of silences) pauseBefore.push(pauseBefore.at(-1)! + (b - a));
  const expected = (index: number, before: number) =>
    (speech * index) / Math.max(1, text.length) + pauseBefore[before];

  const n = cuts.length;
  const m = silences.length;
  const key = (i: number, j: number) => i * (m + 1) + j;
  const best = new Map<number, { cost: number; path: Anchor[] }>([[0, { cost: 0, path: [] }]]);
  const offer = (i: number, j: number, cost: number, path: Anchor[]) => {
    const k = key(i, j);
    const prev = best.get(k);
    if (!prev || cost < prev.cost) best.set(k, { cost, path });
  };
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const cur = best.get(key(i, j));
      if (!cur) continue;
      if (i < n) offer(i + 1, j, cur.cost + (cuts[i].mark === ',' ? 0.25 : 0.8), cur.path);
      if (j < m)
        offer(i, j + 1, cur.cost + 1.2 * (silences[j][1] - silences[j][0]) + 0.05, cur.path);
      if (i < n && j < m) {
        const [a, b] = silences[j];
        offer(i + 1, j + 1, cur.cost + Math.abs(expected(cuts[i].index, j) - a), [
          ...cur.path,
          [cuts[i].index, a, b],
        ]);
      }
    }
  }
  return best.get(key(n, m))?.path ?? [];
}

/** Estimate when speech reaches character `index` inside `text`, spreading letters evenly between
 * matched punctuation pauses. */
export function cueTime(
  text: string,
  duration: number,
  silences: readonly Silence[],
  index: number,
): number {
  let leftIndex = 0;
  let leftSec = 0;
  for (const [at, start, end] of [
    ...alignAnchors(text, duration, silences),
    [text.length, duration, duration] as const,
  ]) {
    if (index < at || at === text.length)
      return leftSec + ((start - leftSec) * (index - leftIndex)) / Math.max(1, at - leftIndex);
    leftIndex = at + 1;
    leftSec = end;
    if (index <= leftIndex) return end;
  }
  return duration;
}

export interface RecordedLine extends ScriptLine {
  /** Stop key in `scene/beat` form. */
  key: string;
  duration: number;
  silences: readonly Silence[];
  lead?: number;
  tail?: number;
  subtitle?: string;
}

export interface PlanOptions {
  /** Lead-in seconds before the voice starts. Defaults to 0.30 on `start` stops, 0.22 otherwise. */
  lead?: (line: RecordedLine, index: number) => number;
  /** Quiet tail seconds after the voice ends. Defaults to 0.90 on the last stop of a scene, 0.52 otherwise. */
  tail?: (line: RecordedLine, isLastInScene: boolean) => number;
  /** Minimum hold after motion settles. Default 0.45. */
  minHold?: number;
  /** Minimum breathing room after `motionSec` before advancing. Default 0.55. */
  afterMotion?: number;
}

export interface PlannedLine {
  key: string;
  hold: number;
  cues: Record<string, number>;
  startSec: number;
  endSec: number;
  speechStartSec: number;
  speechEndSec: number;
  subtitle: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Compute per-stop `hold` durations, word-aligned cue offsets and speech intervals from recorded
 * takes and the stops reported by `measureVideoTiming`. */
export function planNarration(
  lines: readonly RecordedLine[],
  stops: readonly DeckStop[],
  options: PlanOptions = {},
): PlannedLine[] {
  const { minHold = 0.45, afterMotion = 0.55 } = options;
  const byKey = new Map(stops.map((stop) => [`${stop.scene}/${stop.beat}`, stop]));
  return lines.map((line, i) => {
    const [scene, beat] = line.key.split('/');
    const nextScene = lines[i + 1]?.key.split('/')[0];
    const isLast = i + 1 === lines.length || nextScene !== scene;
    const lead = line.lead ?? options.lead?.(line, i) ?? (beat === 'start' ? 0.3 : 0.22);
    const tail = line.tail ?? options.tail?.(line, isLast) ?? (isLast ? 0.9 : 0.52);
    const stop = byKey.get(line.key);
    const motion = stop?.motionSec ?? 0;
    const total = Math.max(motion + afterMotion, lead + line.duration + tail);
    const hold = round2(Math.max(minHold, total - motion));
    const cues: Record<string, number> = {};
    for (const [name, index] of Object.entries(line.cues))
      cues[name] = round2(lead + cueTime(line.text, line.duration, line.silences, index));
    const startSec = stop?.startSec ?? 0;
    const endSec = stop?.endSec ?? startSec + motion + hold;
    return {
      key: line.key,
      hold,
      cues,
      startSec,
      endSec,
      speechStartSec: startSec + lead,
      speechEndSec: startSec + lead + line.duration,
      subtitle: line.subtitle ?? line.text,
    };
  });
}

export interface SpeechOverlap {
  previous: string;
  next: string;
  gapSec: number;
}

/** Report adjacent lines whose gap falls below `minGapSec` (default 0.15 s). */
export function findSpeechOverlaps(
  plan: readonly PlannedLine[],
  minGapSec = 0.15,
): SpeechOverlap[] {
  const issues: SpeechOverlap[] = [];
  for (let i = 1; i < plan.length; i++) {
    const gapSec = plan[i].speechStartSec - plan[i - 1].speechEndSec;
    if (gapSec < minGapSec)
      issues.push({ previous: plan[i - 1].key, next: plan[i].key, gapSec: round2(gapSec) });
  }
  return issues;
}

/** Build speech-locked SRT and VTT subtitles, lingering briefly past speech end within each stop. */
export function narrationSubtitles(plan: readonly PlannedLine[], lingerSec = 0.18) {
  const entries: TimedSubtitle[] = plan.map((line) => ({
    startSec: line.speechStartSec,
    endSec: Math.min(line.endSec - 0.04, line.speechEndSec + lingerSec),
    text: line.subtitle,
  }));
  return timedSubtitleFiles(entries);
}

/** Generate a typed TypeScript module exporting `hold(key)` and `cue(key, word)`. */
export function formatTimingModule(plan: readonly PlannedLine[]): string {
  const rows = plan.map(({ key, hold, cues }) => {
    const pairs = Object.entries(cues)
      .map(([name, sec]) => `${JSON.stringify(name)}: ${sec}`)
      .join(', ');
    const body = pairs ? `{ ${pairs} }` : '{}';
    return `  ${JSON.stringify(key)}: { hold: ${hold}, cues: ${body} },`;
  });
  return [
    '/** When each line is spoken, in seconds from the start of its stop. `hold` is what is left of the',
    ' * line once the scene has stopped moving, and the cues are the words that a move waits for.',
    ' * Generated from the recording, so a new take moves everything along. */',
    'const NARRATION = {',
    ...rows,
    '};',
    'type Narration = typeof NARRATION;',
    '',
    'export const hold = (key: keyof Narration): number => NARRATION[key].hold;',
    '',
    '/** When the line of a stop reaches one of its marked words. */',
    'export const cue = <Key extends keyof Narration>(',
    '  key: Key,',
    "  word: keyof Narration[Key]['cues'],",
    '): number => (NARRATION[key].cues as Record<PropertyKey, number>)[word];',
    '',
  ].join('\n');
}

export interface WordTimestamp {
  readonly word: string;
  readonly start: number;
  readonly end: number;
}

export interface WhisperAlignment {
  readonly words?: readonly WordTimestamp[];
  readonly segments?: readonly { readonly words?: readonly WordTimestamp[] }[];
}

/** Normalize word-level timestamps from a flat array or Whisper/WhisperX verbose JSON. */
export function importWordAlignment(
  source: WhisperAlignment | readonly WordTimestamp[],
): WordTimestamp[] {
  const raw: readonly WordTimestamp[] = Array.isArray(source)
    ? source
    : ((source as WhisperAlignment).words ??
      (source as WhisperAlignment).segments?.flatMap((segment) => segment.words ?? []) ??
      []);
  return raw
    .filter(
      (item): item is WordTimestamp =>
        typeof item?.word === 'string' && Number.isFinite(item.start) && Number.isFinite(item.end),
    )
    .map((item) => ({
      word: item.word.trim(),
      start: Math.max(0, item.start),
      end: Math.max(item.start, item.end),
    }))
    .filter((item) => item.word.length > 0);
}

const normWord = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Map `[cue]` character offsets in `marked` to forced-aligned word start times (in seconds). */
export function cueTimesFromWords(
  marked: ScriptLine,
  words: readonly WordTimestamp[],
): Record<string, number> {
  const entries = Object.entries(marked.cues);
  if (!entries.length) return {};
  if (!words.length) throw new Error('Word alignment is empty');

  const tokens: { text: string; start: number; end: number }[] = [];
  for (const match of marked.text.matchAll(/\S+/g)) {
    tokens.push({ text: match[0], start: match.index, end: match.index + match[0].length });
  }

  // Greedily align normalized script tokens to aligned words with a short lookahead.
  const matched: (WordTimestamp | undefined)[] = new Array(tokens.length);
  let cursor = 0;
  for (let i = 0; i < tokens.length && cursor < words.length; i++) {
    const target = normWord(tokens[i].text);
    if (!target) continue;
    let found = -1;
    const limit = Math.min(words.length, cursor + 6);
    for (let j = cursor; j < limit; j++) {
      if (normWord(words[j].word) === target) {
        found = j;
        break;
      }
    }
    if (found >= 0) {
      matched[i] = words[found];
      cursor = found + 1;
    }
  }

  const out: Record<string, number> = {};
  for (const [name, offset] of entries) {
    let chosen: number | undefined;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].end > offset && matched[i]) {
        chosen = matched[i]!.start;
        break;
      }
    }
    if (chosen === undefined) {
      for (let i = tokens.length - 1; i >= 0; i--) {
        if (tokens[i].start <= offset && matched[i]) {
          chosen = matched[i]!.end;
          break;
        }
      }
    }
    if (chosen === undefined) {
      const ratio = offset / Math.max(1, marked.text.length);
      chosen = words[Math.min(words.length - 1, Math.floor(ratio * words.length))].start;
    }
    out[name] = round2(chosen);
  }
  return out;
}

/** Parse `[start, end]` pause pairs from FFmpeg's `silencedetect` stderr log. */
export function parseSilenceLog(stderr: string, duration?: number): Silence[] {
  const silences: Silence[] = [];
  let openStart: number | undefined;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = /silence_start:\s*([-\d.]+)/.exec(line);
    if (startMatch) {
      openStart = Math.max(0, Number(startMatch[1]));
      continue;
    }
    const endMatch = /silence_end:\s*([-\d.]+)/.exec(line);
    if (endMatch && openStart !== undefined) {
      const end = Math.max(openStart, Number(endMatch[1]));
      silences.push([openStart, end]);
      openStart = undefined;
    }
  }
  if (openStart !== undefined && duration !== undefined && duration > openStart) {
    silences.push([openStart, duration]);
  }
  return silences;
}

/** Read the exact duration of an audio file in seconds via `ffprobe`. */
export async function probeAudioDuration(file: string): Promise<number> {
  if (!existsSync(file)) throw new Error(`Audio file not found: ${file}`);
  const child = spawn(
    process.env.FFPROBE_BIN ?? 'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    stderr += chunk;
  });
  const [code] = await once(child, 'close');
  if (code !== 0) throw new Error(`ffprobe failed. ${stderr.trim()}`);
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration < 0)
    throw new Error(`Could not parse audio duration for ${file}`);
  return duration;
}

export interface SilenceOptions {
  /** Detection threshold in dBFS. Default `-35`. */
  noiseDb?: number;
  /** Minimum pause length in seconds. Default `0.15`. */
  minDuration?: number;
  signal?: AbortSignal;
}

/** Detect silent intervals inside an audio file using FFmpeg's `silencedetect` filter. */
export async function detectSilences(
  file: string,
  { noiseDb = -35, minDuration = 0.15, signal }: SilenceOptions = {},
): Promise<Silence[]> {
  if (!existsSync(file)) throw new Error(`Audio file not found: ${file}`);
  const stderr = await runFfmpeg(
    ['-i', file, '-af', `silencedetect=n=${noiseDb}dB:d=${minDuration}`, '-f', 'null', '-'],
    { signal, logLevel: 'info' },
  );
  return parseSilenceLog(stderr);
}

/** Measure both duration and silent pauses for a recorded narration take. */
export async function measureClip(
  file: string,
  options?: SilenceOptions,
): Promise<{ duration: number; silences: Silence[] }> {
  const [duration, silences] = await Promise.all([
    probeAudioDuration(file),
    detectSilences(file, options),
  ]);
  return { duration, silences };
}

export interface NarrationClip {
  readonly file: string;
  /** Placement offset from the start of the master track, in seconds. */
  readonly startSec: number;
  /** Optional clip gain adjustment in dB. */
  readonly gainDb?: number;
}

export interface MusicBed {
  readonly file: string;
  /** Attenuation/gain in dB relative to the voice track. Default `-22`. */
  readonly volumeDb?: number;
  /** Loop the music bed to cover the full master duration. Default `true`. */
  readonly loop?: boolean;
  /** Fade-out duration at the end of the track in seconds. Default `2.0`. */
  readonly fadeOutSec?: number;
}

export interface AssembleNarrationOptions {
  output: string;
  /** Total master track length in seconds. */
  duration: number;
  clips: readonly NarrationClip[];
  bed?: MusicBed;
  /** Apply EBU R128 loudness normalization (default target `-16 LUFS`, `-1.5 dBTP`, `11 LU`). */
  loudnorm?: boolean | { readonly i?: number; readonly tp?: number; readonly lra?: number };
  /** Output sample rate in Hz. Default `48000`. */
  sampleRate?: number;
  signal?: AbortSignal;
}

function audioCodecArgs(output: string): string[] {
  const ext = extname(output).toLowerCase();
  if (ext === '.wav') return ['-c:a', 'pcm_s16le'];
  if (ext === '.flac') return ['-c:a', 'flac'];
  if (ext === '.mp3') return ['-c:a', 'libmp3lame', '-b:a', '192k'];
  if (ext === '.m4a' || ext === '.aac') return ['-c:a', 'aac', '-b:a', '192k'];
  if (ext === '.ogg' || ext === '.opus') return ['-c:a', 'libopus', '-b:a', '128k'];
  throw new Error(`Unsupported audio output format: ${ext || '(none)'}`);
}

/** Place recorded voice clips onto exact timestamps, optionally mix a background music bed and
 * normalize loudness, and write the finished master track atomically. */
export async function assembleNarration({
  output,
  duration,
  clips,
  bed,
  loudnorm = false,
  sampleRate = 48000,
  signal,
}: AssembleNarrationOptions): Promise<{ output: string; duration: number }> {
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error('Master duration must be a positive number of seconds');
  for (const clip of clips) {
    if (!existsSync(clip.file)) throw new Error(`Clip not found: ${clip.file}`);
    if (!Number.isFinite(clip.startSec) || clip.startSec < 0)
      throw new Error(`Invalid clip startSec for ${clip.file}`);
  }
  if (bed && !existsSync(bed.file)) throw new Error(`Music bed not found: ${bed.file}`);

  const file = resolve(output);
  const ext = extname(file) || '.wav';
  const dir = dirname(file);
  await mkdir(dir, { recursive: true });
  const temp = await mkdtemp(join(dir, '.explanim-audio-'));
  const tempOut = join(temp, `master${ext}`);

  try {
    const inputs: string[] = [];
    const filters: string[] = [];
    const mixLabels: string[] = [];
    let inputIndex = 0;

    if (!clips.length && !bed) {
      inputs.push('-f', 'lavfi', '-i', `anullsrc=r=${sampleRate}:cl=stereo`);
      filters.push(`[0:a]atrim=0:${duration.toFixed(6)},asetpts=PTS-STARTPTS[out]`);
    } else {
      for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        inputs.push('-i', clip.file);
        const chain = [
          `aresample=${sampleRate}`,
          'aformat=channel_layouts=stereo',
          ...(clip.gainDb ? [`volume=${clip.gainDb}dB`] : []),
        ];
        const delayMs = Math.round(clip.startSec * 1000);
        if (delayMs > 0) chain.push(`adelay=${delayMs}|${delayMs}`);
        filters.push(`[${inputIndex++}:a]${chain.join(',')}[c${i}]`);
        mixLabels.push(`[c${i}]`);
      }

      if (bed) {
        if (bed.loop !== false) inputs.push('-stream_loop', '-1');
        inputs.push('-i', bed.file);
        const vol = bed.volumeDb ?? -22;
        const fade = Math.min(duration, Math.max(0, bed.fadeOutSec ?? 2));
        const chain = [
          `aresample=${sampleRate}`,
          'aformat=channel_layouts=stereo',
          `atrim=0:${duration.toFixed(6)}`,
          'asetpts=PTS-STARTPTS',
          `volume=${vol}dB`,
          ...(fade > 0
            ? [`afade=t=out:st=${(duration - fade).toFixed(6)}:d=${fade.toFixed(6)}`]
            : []),
        ];
        filters.push(`[${inputIndex++}:a]${chain.join(',')}[bed]`);
        mixLabels.push('[bed]');
      }

      const norm = loudnorm
        ? (() => {
            const cfg = loudnorm === true ? {} : loudnorm;
            return `,loudnorm=I=${cfg.i ?? -16}:TP=${cfg.tp ?? -1.5}:LRA=${cfg.lra ?? 11}`;
          })()
        : '';
      if (mixLabels.length === 1) {
        filters.push(`${mixLabels[0]}apad,atrim=0:${duration.toFixed(6)}${norm}[out]`);
      } else {
        filters.push(
          `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=longest:normalize=0:dropout_transition=0,apad,atrim=0:${duration.toFixed(6)}${norm}[out]`,
        );
      }
    }

    await runFfmpeg(
      [
        ...inputs,
        '-filter_complex',
        filters.join(';'),
        '-map',
        '[out]',
        '-ar',
        String(sampleRate),
        ...audioCodecArgs(tempOut),
        '-y',
        tempOut,
      ],
      { signal },
    );
    await rename(tempOut, file);
    return { output: file, duration };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
