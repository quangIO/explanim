import type { Subtitles } from '../core/types.js';

// Allow time to pick up a new cue. Long identifiers and expressions need time
// even when they contain few spaces.
function readingSeconds(text: string) {
  if (!text) return 1; // A blank entry in a sequence is a deliberate gap.
  const words = text.split(/\s+/u);
  const characters = Array.from(words.join(' ')).length;
  return 0.6 + Math.max(words.length / 3, characters / 16);
}

export function subtitleChange(frame: number, subtitles: Subtitles) {
  // A cleared caption is silent. Only a blank inside a sequence reserves a gap.
  const lines =
    typeof subtitles === 'string' ? [subtitles].filter((line) => line.trim()) : subtitles || [];
  const cues = lines.map((line) => {
    const text = line
      .trim()
      .replace(/\r\n?/g, '\n')
      .replace(/\n\s*\n/g, '\n');
    return { text, seconds: readingSeconds(text) };
  });
  const seconds = cues.reduce((sum, cue) => sum + cue.seconds, 0);
  return { frame, cues, seconds };
}

export type SubtitleChange = ReturnType<typeof subtitleChange>;

/** The endpoint is still on screen. Count it once and credit motion already shown. */
export function automaticCopies(change: SubtitleChange, frame: number, fps: number) {
  if (!change.cues.length) return 2 * fps;
  const shown = frame - change.frame;
  const target = Math.max(change.cues.length, Math.ceil(change.seconds * fps));
  return Math.max(Math.ceil(0.8 * fps), target - shown);
}

/** Format whole or fractional seconds as `HH:MM:SS.mmm` (or with `,` for SRT). */
export function formatTimestamp(seconds: number, comma = false): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pair = (n: number) => String(Math.floor(n)).padStart(2, '0');
  const time = [ms / 3600000, (ms / 60000) % 60, (ms / 1000) % 60].map(pair).join(':');
  return time + (comma ? ',' : '.') + String(ms % 1000).padStart(3, '0');
}

function timestamp(frame: number, fps: number) {
  return formatTimestamp(frame / fps);
}

/** Each boundary is derived from the original frame count, never a rounded cue duration. */
export function subtitleFiles(changes: readonly SubtitleChange[], frames: number, fps: number) {
  const srt: string[] = [];
  const vtt = ['WEBVTT\n'];
  for (const [i, { frame, cues, seconds }] of changes.entries()) {
    const length = (changes[i + 1]?.frame ?? frames) - frame;
    if (!length || !cues.length) continue;
    if (cues.length > length)
      throw new Error(
        `Cannot fit ${cues.length} subtitle cues into ${length} frames. Increase hold.`,
      );
    let elapsed = 0;
    let end = frame;
    for (const [index, cue] of cues.entries()) {
      const { text } = cue;
      const start = end;
      elapsed += cue.seconds;
      // Round cumulative boundaries, reserving a frame for each remaining cue.
      const boundary = frame + Math.round(length * (elapsed / seconds));
      const remaining = cues.length - index - 1;
      end = Math.min(frame + length - remaining, Math.max(start + 1, boundary));
      if (!text) continue;
      const interval = `${timestamp(start, fps)} --> ${timestamp(end, fps)}`;
      const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      srt.push(`${srt.length + 1}\n${interval.replaceAll('.', ',')}\n${text}\n`);
      vtt.push(`${interval}\n${escaped}\n`);
    }
  }
  return srt.length ? { srt: srt.join('\n'), vtt: vtt.join('\n') } : null;
}

export interface TimedSubtitle {
  startSec: number;
  endSec: number;
  text: string;
}

/** Build SRT and VTT tracks directly from measured speech intervals. */
export function timedSubtitleFiles(entries: readonly TimedSubtitle[]) {
  const srt: string[] = [];
  const vtt = ['WEBVTT\n'];
  for (const { startSec, endSec, text } of entries) {
    const clean = text.trim();
    if (!clean || endSec <= startSec) continue;
    const escaped = clean.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    srt.push(
      `${srt.length + 1}\n${formatTimestamp(startSec, true)} --> ${formatTimestamp(endSec, true)}\n${clean}\n`,
    );
    vtt.push(`${formatTimestamp(startSec)} --> ${formatTimestamp(endSec)}\n${escaped}\n`);
  }
  return srt.length ? { srt: srt.join('\n'), vtt: vtt.join('\n') } : null;
}
