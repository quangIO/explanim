import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { basename, dirname, join } from 'node:path';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

async function ffmpeg(args: string[], frames?: AsyncIterable<Buffer>) {
  const child = spawn(
    process.env.FFMPEG_BIN ?? 'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', ...args],
    {
      stdio: ['pipe', 'ignore', 'pipe'],
    },
  );
  let log = '';
  child.stderr.setEncoding('utf8').on('data', (data) => {
    log = (log + data).slice(-4096);
  });
  const closed = once(child, 'close');
  try {
    const [[code]] = await Promise.all([closed, pipeline(frames ?? [], child.stdin)]);
    if (code !== 0) throw new Error(`FFmpeg exited with code ${code}`);
  } catch (error) {
    child.kill();
    await closed.catch(() => {});
    if (log.trim()) throw new Error(`FFmpeg failed. ${log.trim()}`, { cause: error });
    throw error;
  }
}

export interface Encoding {
  fps: number;
  /** Format of the streamed screenshots. */
  image: 'png' | 'jpeg';
  /** Rate and speed arguments for libx264. */
  x264: readonly string[];
  /** Soundtrack, padded or cut to the length of the picture. */
  audio?: string;
  /** Cap encoder thread count when running multiple FFmpeg workers in parallel. */
  threads?: number;
  /** Explicit MP4 video track timescale so concatenated segments share one timebase. */
  timescale?: number;
}

export interface SubtitleTrack {
  srt: string;
  vtt: string;
  embed: boolean;
}

/** Chrome's JPEGs are full-range BT.601. PNGs are RGB. Both leave as limited-range BT.709. */
const COLOR = {
  png: 'scale=out_color_matrix=bt709',
  jpeg: 'scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv',
};

function videoArgs({ fps, image, x264, threads, timescale }: Encoding, file: string): string[] {
  // prettier-ignore
  return [
    '-f', 'image2pipe', '-framerate', String(fps),
    '-c:v', image === 'jpeg' ? 'mjpeg' : 'png', '-i', 'pipe:0',
    '-an', '-c:v', 'libx264', ...x264,
    ...(threads ? ['-threads', String(threads)] : []),
    '-pix_fmt', 'yuv420p',
    '-vf', COLOR[image], '-color_range', 'tv', '-colorspace', 'bt709',
    '-color_primaries', 'bt709', '-color_trc', 'bt709',
    ...(timescale ? ['-video_track_timescale', String(timescale)] : []),
    '-movflags', '+faststart', file,
  ];
}

async function finalize(
  output: string,
  temp: string,
  videoInput: string[],
  singleFile: string | undefined,
  {
    audio,
    seconds,
    track,
    timescale,
  }: { audio?: string; seconds: number; track: SubtitleTrack | null; timescale?: number },
) {
  const srt = join(temp, 'subtitles.srt');
  const vtt = join(temp, 'subtitles.vtt');
  if (track) {
    await writeFile(srt, track.srt);
    await writeFile(vtt, track.vtt);
  }
  let video = singleFile;
  if (!video || audio || track?.embed) {
    video = join(temp, 'muxed.mp4');
    const inputs = [...videoInput];
    const streams = ['-map', '0:v:0', '-c:v', 'copy'];
    if (audio) {
      // An explicit length keeps the last frames: -shortest would cut the picture at the
      // end of the final cue.
      inputs.push('-i', audio);
      streams.push('-map', '1:a:0', '-af', `apad,atrim=0:${seconds.toFixed(6)}`);
      streams.push('-c:a', 'aac', '-b:a', '192k');
    }
    if (track?.embed) {
      inputs.push('-i', vtt);
      streams.push('-map', `${audio ? 2 : 1}:s:0`, '-c:s', 'mov_text');
      streams.push('-disposition:s:0', '0');
    }
    if (timescale) streams.push('-video_track_timescale', String(timescale));
    await ffmpeg([...inputs, ...streams, '-movflags', '+faststart', video]);
  }
  await rename(video, output);
  if (!track) return null;
  const base = output.slice(0, -4);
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
  await ffmpeg(videoArgs(encoding, file), frames);
}

/** Cue times and length are known only after streaming. Add sound and subtitles without
 * re-encoding the video. */
export async function encode(
  output: string,
  encoding: Encoding,
  frames: AsyncIterable<Buffer>,
  finish: () => { seconds: number; track: SubtitleTrack | null },
) {
  const dir = dirname(output);
  await mkdir(dir, { recursive: true });
  const temp = await mkdtemp(join(dir, '.explanim-'));
  const file = join(temp, 'video.mp4');
  try {
    await encodeSegment(file, encoding, frames);
    return await finalize(output, temp, ['-i', file], file, {
      audio: encoding.audio,
      ...finish(),
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/** Concatenate pre-encoded segments (all stored inside `temp`) without re-encoding video, then
 * mux optional audio and subtitles and move the finished files into place. */
export async function concatSegments(
  output: string,
  temp: string,
  segments: readonly string[],
  options: { audio?: string; seconds: number; track: SubtitleTrack | null; timescale?: number },
) {
  const list = join(temp, 'concat.txt');
  const lines = segments.map((seg) => `file '${basename(seg).replaceAll("'", "'\\''")}'`);
  await writeFile(list, lines.join('\n') + '\n');
  return finalize(output, temp, ['-f', 'concat', '-safe', '0', '-i', list], undefined, options);
}
