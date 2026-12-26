import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';

export type OutputFormat = 'mp4' | 'webm' | 'mov' | 'gif';

/** Infer the output container format from a file path extension. */
export function formatFromPath(file: string): OutputFormat {
  const match = /\.(mp4|webm|mov|gif)$/i.exec(file);
  if (!match) throw new Error('Choose an .mp4, .webm, .mov, or .gif output file');
  return match[1].toLowerCase() as OutputFormat;
}

/** File extension used for intermediate per-scene segments of `format`. */
export function segmentExtension(format: OutputFormat): string {
  return format === 'gif' ? 'mkv' : format;
}

/** Run FFmpeg, optionally streaming frame buffers to stdin and aborting via `signal`. */
export async function runFfmpeg(
  args: readonly string[],
  {
    frames,
    signal,
    logLevel = 'error',
  }: { frames?: AsyncIterable<Buffer>; signal?: AbortSignal; logLevel?: string } = {},
): Promise<string> {
  if (signal?.aborted) throw new Error('Render aborted', { cause: signal.reason });
  const child = spawn(
    process.env.FFMPEG_BIN ?? 'ffmpeg',
    ['-hide_banner', '-loglevel', logLevel, ...args],
    { stdio: ['pipe', 'ignore', 'pipe'] },
  );
  let log = '';
  child.stderr.setEncoding('utf8').on('data', (data) => {
    log = (log + data).slice(-65536);
  });
  const onAbort = () => child.kill('SIGTERM');
  signal?.addEventListener('abort', onAbort, { once: true });
  const closed = once(child, 'close');
  try {
    const [[code]] = await Promise.all([closed, pipeline(frames ?? [], child.stdin)]);
    if (signal?.aborted) throw new Error('Render aborted', { cause: signal.reason });
    if (code !== 0) throw new Error(`FFmpeg exited with code ${code}`);
    return log;
  } catch (error) {
    child.kill('SIGTERM');
    await closed.catch(() => {});
    if (signal?.aborted) throw new Error('Render aborted', { cause: signal.reason });
    const tail = log.trim().slice(-4096);
    if (tail) throw new Error(`FFmpeg failed. ${tail}`, { cause: error });
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

export interface Encoding {
  fps: number;
  format?: OutputFormat;
  /** Format of the streamed screenshots. */
  image: 'png' | 'jpeg';
  /** Preserve alpha channel (supported on webm, mov, and gif). */
  transparent?: boolean;
  /** Override the default video encoder (e.g. `h264_nvenc`, `h264_videotoolbox`, `libx265`). */
  codec?: string;
  /** Default rate/speed arguments used when encoding with `libx264`. */
  x264?: readonly string[];
  /** Quality parameter forwarded as `-crf` (or default per-codec CRF when omitted). */
  crf?: number;
  /** Encoder speed preset forwarded as `-preset` (e.g. `ultrafast`, `slow`, `p4`). */
  preset?: string;
  /** Extra encoder-specific FFmpeg output flags appended after the codec options. */
  videoArgs?: readonly string[];
  /** Use faster preview settings where applicable. */
  fast?: boolean;
  /** Soundtrack, padded or cut to the length of the picture. */
  audio?: string;
  /** Cap encoder thread count when running multiple FFmpeg workers in parallel. */
  threads?: number;
  /** Explicit video track timescale so concatenated segments share one timebase. */
  timescale?: number;
  signal?: AbortSignal;
}

export interface SubtitleTrack {
  srt: string;
  vtt: string;
  embed: boolean;
  burn?: boolean;
}

export interface Chapter {
  readonly scene: string;
  readonly title: string;
  readonly startSec: number;
  readonly endSec: number;
}

const escapeMeta = (value: string) => value.replace(/\\/g, '\\\\').replace(/([=;#\n])/g, '\\$1');

/** Format chapters as an FFmpeg `FFMETADATA1` document (millisecond timebase). */
export function chaptersMetadata(chapters: readonly Chapter[]): string {
  const lines = [';FFMETADATA1'];
  for (const chapter of chapters) {
    lines.push(
      '[CHAPTER]',
      'TIMEBASE=1/1000',
      `START=${Math.max(0, Math.round(chapter.startSec * 1000))}`,
      `END=${Math.max(0, Math.round(chapter.endSec * 1000))}`,
      `title=${escapeMeta(chapter.title)}`,
    );
  }
  return lines.join('\n') + '\n';
}

/** Format chapters as YouTube-style timestamps (`0:00 Intro`, or `H:MM:SS` for >= 1 hour). */
export function formatChapters(chapters: readonly Chapter[]): string {
  const hasHours = chapters.some((c) => c.startSec >= 3600);
  return chapters
    .map((chapter) => {
      const total = Math.max(0, Math.floor(chapter.startSec));
      const h = Math.floor(total / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = hasHours ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
      return `${stamp} ${chapter.title}`;
    })
    .join('\n');
}

/** Chrome's JPEGs are full-range BT.601. PNGs are RGB. Both leave as limited-range BT.709. */
const COLOR = {
  png: 'scale=in_range=full:out_color_matrix=bt709:out_range=tv',
  jpeg: 'scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv',
};

const escapeFilterPath = (file: string) =>
  file
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/([[\]])/g, '\\$1');

export function hasVideoFilterFlag(args?: readonly string[]): boolean {
  if (!args) return false;
  return args.some(
    (flag) =>
      flag === '-vf' ||
      flag === '-filter' ||
      flag === '-filter:v' ||
      flag.startsWith('-filter:v:') ||
      flag === '-filter_complex' ||
      flag === '-lavfi',
  );
}

function codecArgs(
  encoding: Encoding,
  { forSegment = false, extraFilter = '', skipColorConvert = false } = {},
): string[] {
  const format = encoding.format ?? 'mp4';
  const transparent = Boolean(encoding.transparent);
  const extra = encoding.videoArgs ? [...encoding.videoArgs] : [];
  const hasCustomVf = hasVideoFilterFlag(extra);
  if (extraFilter && hasCustomVf) {
    throw new Error(
      'Cannot combine burned subtitles with a custom video filter flag in videoArgs. Remove -vf/-filter:v or use subtitles: "files".',
    );
  }
  const filters: string[] = [];

  if (format === 'gif') {
    // Store raw PNG packets in MKV so finalize runs a single palettegen/paletteuse pass.
    return ['-c:v', 'copy'];
  }

  if (format === 'webm') {
    const codec = encoding.codec ?? 'libvpx-vp9';
    const args = ['-c:v', codec];
    if (codec === 'libvpx-vp9') {
      args.push('-b:v', '0', '-crf', String(encoding.crf ?? (encoding.fast ? 34 : 30)));
      if (encoding.fast) args.push('-deadline', 'realtime', '-cpu-used', '4');
      if (transparent) args.push('-auto-alt-ref', '0');
    } else {
      if (encoding.crf !== undefined) args.push('-crf', String(encoding.crf));
      if (encoding.preset) args.push('-preset', encoding.preset);
    }
    if (encoding.threads) args.push('-threads', String(encoding.threads));
    args.push('-pix_fmt', transparent ? 'yuva420p' : 'yuv420p');
    if (extraFilter) filters.push(extraFilter);
    if (filters.length && !hasCustomVf) args.push('-vf', filters.join(','));
    return [...args, ...extra];
  }

  if (format === 'mov') {
    const codec = encoding.codec ?? 'prores_ks';
    const args = ['-c:v', codec];
    if (codec === 'prores_ks') {
      args.push('-profile:v', transparent ? '4' : '3');
      args.push('-pix_fmt', transparent ? 'yuva444p10le' : 'yuv422p10le');
    } else {
      if (encoding.crf !== undefined) args.push('-crf', String(encoding.crf));
      if (encoding.preset) args.push('-preset', encoding.preset);
    }
    if (encoding.threads) args.push('-threads', String(encoding.threads));
    if (extraFilter) filters.push(extraFilter);
    if (filters.length && !hasCustomVf) args.push('-vf', filters.join(','));
    if (encoding.timescale) args.push('-video_track_timescale', String(encoding.timescale));
    if (!forSegment) args.push('-movflags', '+faststart');
    return [...args, ...extra];
  }

  // MP4
  const codec = encoding.codec ?? 'libx264';
  const args = ['-c:v', codec];
  if (codec === 'libx264') {
    if (encoding.preset || encoding.crf !== undefined) {
      if (encoding.preset) args.push('-preset', encoding.preset);
      args.push('-crf', String(encoding.crf ?? 16));
    } else {
      args.push(...(encoding.x264 ?? ['-crf', '16']));
    }
  } else {
    if (encoding.preset) args.push('-preset', encoding.preset);
    if (encoding.crf !== undefined) args.push('-crf', String(encoding.crf));
  }
  if (encoding.threads) args.push('-threads', String(encoding.threads));
  args.push('-pix_fmt', 'yuv420p');
  if (extraFilter) filters.push(extraFilter);
  if (!hasCustomVf) {
    if (!skipColorConvert) filters.push(COLOR[encoding.image]);
    if (filters.length) args.push('-vf', filters.join(','));
    args.push(
      '-color_range',
      'tv',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
    );
  }
  if (encoding.timescale) args.push('-video_track_timescale', String(encoding.timescale));
  if (!forSegment) args.push('-movflags', '+faststart');
  return [...args, ...extra];
}

function segmentArgs(encoding: Encoding, file: string, forSegment: boolean): string[] {
  return [
    '-f',
    'image2pipe',
    '-framerate',
    String(encoding.fps),
    '-c:v',
    encoding.image === 'jpeg' ? 'mjpeg' : 'png',
    '-i',
    'pipe:0',
    '-an',
    ...codecArgs(encoding, { forSegment }),
    file,
  ];
}

export interface FinalizeOptions {
  encoding: Encoding;
  audio?: string;
  seconds: number;
  track: SubtitleTrack | null;
  chapters?: readonly Chapter[];
}

async function finalize(
  output: string,
  temp: string,
  videoInput: string[],
  singleFile: string | undefined,
  { encoding, audio, seconds, track, chapters }: FinalizeOptions,
) {
  const format = encoding.format ?? formatFromPath(output);
  const srt = join(temp, 'subtitles.srt');
  const vtt = join(temp, 'subtitles.vtt');
  if (track) {
    await writeFile(srt, track.srt);
    await writeFile(vtt, track.vtt);
  }
  const hasChapters = Boolean(chapters?.length) && format !== 'gif';
  let video = singleFile;

  if (format === 'gif') {
    video = join(temp, 'muxed.gif');
    const burn = track?.burn ? `subtitles='${escapeFilterPath(srt)}',` : '';
    const palette = `palettegen=stats_mode=diff${encoding.transparent ? ':reserve_transparent=1' : ''}`;
    const filter = `[0:v]${burn}split[s0][s1];[s0]${palette}[p];[s1][p]paletteuse=dither=sierra2_4a`;
    await runFfmpeg([...videoInput, '-lavfi', filter, '-loop', '0', video], {
      signal: encoding.signal,
    });
  } else if (!video || audio || track?.embed || track?.burn || hasChapters) {
    video = join(temp, `muxed.${format}`);
    const inputs = [...videoInput];
    const burnFilter = track?.burn ? `subtitles='${escapeFilterPath(srt)}'` : '';
    const vArgs = track?.burn
      ? codecArgs(
          { ...encoding, format, image: 'png', threads: undefined },
          { forSegment: false, extraFilter: burnFilter, skipColorConvert: true },
        )
      : ['-c:v', 'copy'];
    const streams = ['-map', '0:v:0', ...vArgs];
    let nextInput = 1;
    if (audio) {
      inputs.push('-i', audio);
      const audioCodec =
        format === 'webm' ? ['-c:a', 'libopus', '-b:a', '128k'] : ['-c:a', 'aac', '-b:a', '192k'];
      streams.push(
        '-map',
        `${nextInput++}:a:0`,
        '-af',
        `apad,atrim=0:${seconds.toFixed(6)}`,
        ...audioCodec,
      );
    }
    if (track?.embed) {
      inputs.push('-i', vtt);
      streams.push(
        '-map',
        `${nextInput++}:s:0`,
        '-c:s',
        format === 'webm' ? 'webvtt' : 'mov_text',
        '-disposition:s:0',
        '0',
      );
    }
    if (hasChapters) {
      const meta = join(temp, 'chapters.txt');
      await writeFile(meta, chaptersMetadata(chapters!));
      inputs.push('-f', 'ffmetadata', '-i', meta);
      const idx = nextInput++;
      streams.push('-map_metadata', String(idx), '-map_chapters', String(idx));
    }
    if (encoding.timescale && (format === 'mp4' || format === 'mov') && !track?.burn)
      streams.push('-video_track_timescale', String(encoding.timescale));
    if ((format === 'mp4' || format === 'mov') && !track?.burn)
      streams.push('-movflags', '+faststart');
    await runFfmpeg([...inputs, ...streams, video], { signal: encoding.signal });
  }

  await rename(video, output);
  if (!track) return null;
  const base = output.replace(/\.[^.]+$/, '');
  await rename(srt, base + '.srt');
  await rename(vtt, base + '.vtt');
  return { srt: base + '.srt', vtt: base + '.vtt' };
}

/** Encode one video-only segment into `file` without muxing audio or subtitles. */
export async function encodeSegment(
  file: string,
  encoding: Encoding,
  frames: AsyncIterable<Buffer>,
) {
  await runFfmpeg(segmentArgs(encoding, file, true), { frames, signal: encoding.signal });
}

/** Cue times and length are known only after streaming. Add sound, subtitles and chapters without
 * re-encoding the video (except for GIF paletteization or burned-in subtitles). */
export async function encode(
  output: string,
  encoding: Encoding,
  frames: AsyncIterable<Buffer>,
  finish: () => {
    seconds: number;
    track: SubtitleTrack | null;
    chapters?: readonly Chapter[];
  },
) {
  const format = encoding.format ?? formatFromPath(output);
  const resolved: Encoding = { ...encoding, format };
  const dir = dirname(output);
  await mkdir(dir, { recursive: true });
  const temp = await mkdtemp(join(dir, '.explanim-'));
  const file = join(temp, `video.${segmentExtension(format)}`);
  try {
    await runFfmpeg(segmentArgs(resolved, file, format === 'gif'), {
      frames,
      signal: resolved.signal,
    });
    return await finalize(output, temp, ['-i', file], format === 'gif' ? undefined : file, {
      encoding: resolved,
      audio: resolved.audio,
      ...finish(),
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** Concatenate pre-encoded segments without re-encoding video, then mux optional audio, subtitles
 * and chapter metadata and move the finished files into place. */
export async function concatSegments(
  output: string,
  temp: string,
  segments: readonly string[],
  options: FinalizeOptions,
) {
  const list = join(temp, 'concat.txt');
  const lines = segments.map((seg) => `file '${resolve(seg).replaceAll("'", "'\\''")}'`);
  await writeFile(list, lines.join('\n') + '\n');
  return finalize(output, temp, ['-f', 'concat', '-safe', '0', '-i', list], undefined, options);
}
