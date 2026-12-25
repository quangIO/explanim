import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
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

/** Final cue times are known only after streaming. Add the track without re-encoding the video. */
export async function encode(
  output: string,
  fps: number,
  frames: AsyncIterable<Buffer>,
  subtitles: () => { srt: string; vtt: string; embed: boolean } | null,
) {
  const dir = dirname(output);
  await mkdir(dir, { recursive: true });
  const temp = await mkdtemp(join(dir, '.explanim-'));
  const file = join(temp, 'video.mp4');
  try {
    // prettier-ignore
    await ffmpeg([
      '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', 'pipe:0',
      '-an', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p',
      '-vf', 'scale=out_color_matrix=bt709', '-colorspace', 'bt709',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', file,
    ], frames);
    const track = subtitles();
    if (!track) {
      await rename(file, output);
      return null;
    }

    const base = output.slice(0, -4);
    const srt = join(temp, 'subtitles.srt');
    const vtt = join(temp, 'subtitles.vtt');
    await writeFile(srt, track.srt);
    await writeFile(vtt, track.vtt);
    let video = file;
    if (track.embed) {
      video = join(temp, 'subtitled.mp4');
      // prettier-ignore
      await ffmpeg([
        '-i', file, '-i', vtt, '-map', '0:v:0', '-map', '1:s:0',
        '-c:v', 'copy', '-c:s', 'mov_text', '-disposition:s:0', '0',
        '-movflags', '+faststart', video,
      ]);
    }
    await rename(srt, base + '.srt');
    await rename(vtt, base + '.vtt');
    await rename(video, output);
    return { srt: base + '.srt', vtt: base + '.vtt' };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
