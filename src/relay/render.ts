import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { encode } from './encode.js';
import { withDeck, type DeckSource, type DeckStop } from './page.js';
import { subtitleFiles, type SubtitleChange } from './subtitles.js';

export type { DeckSource, DeckStop };
export {
  captureHandoffs,
  renderPreviews,
  type HandoffOptions,
  type HandoffRecord,
  type PreviewOptions,
} from './preview.js';

export interface TimingOptions extends DeckSource {
  /** Only include this slide ID. Omit for the whole deck. */
  scene?: string;
  /** Integer frames per second. Defaults to 60, or 24 for a preview. */
  fps?: number;
  /** Fix the pause in seconds for stops without their own hold. Omit for reading time. */
  hold?: number;
  /** Use the deck's animated handoffs. Set false for hard cuts. */
  transitions?: boolean;
}

export interface VideoOptions extends TimingOptions {
  /** Destination MP4. An existing file is replaced only after a successful encode. */
  output: string;
  /** Output width in pixels. Defaults to the logical stage width and preserves aspect ratio. */
  width?: number;
  /** `'preview'` trades compression and image fidelity for a render several times faster. */
  quality?: 'final' | 'preview';
  /** True adds a selectable track and both files. Use 'files' for SRT and VTT alone. */
  subtitles?: boolean | 'files';
  /** Soundtrack to add, padded or cut to the length of the video. */
  audio?: string;
  /** Called with the number of frames captured so far. */
  onProgress?: (frames: number) => void;
}

const QUALITY = {
  final: { fps: 60, capture: { type: 'png' }, x264: ['-crf', '16'] },
  preview: {
    fps: 24,
    capture: { type: 'jpeg', quality: 92 },
    x264: ['-preset', 'ultrafast', '-crf', '22'],
  },
} as const;

function checkTiming({ fps, hold }: { fps: number; hold?: number }) {
  if (!Number.isSafeInteger(fps) || fps < 1 || fps > 240)
    throw new Error('Use an integer frame rate between 1 and 240');
  if (hold !== undefined && (!Number.isFinite(hold) || hold < 0))
    throw new Error('Use nonnegative seconds for hold');
}

/** Run from Node. The presentation entry and slide definitions stay in the browser. */
export async function renderVideo({
  output,
  url,
  root,
  scene,
  width,
  quality = 'final',
  fps = QUALITY[quality]?.fps,
  hold,
  transitions = true,
  subtitles = true,
  audio,
  onProgress,
}: VideoOptions) {
  const preset = QUALITY[quality];
  if (!preset) throw new Error(`Unknown quality "${quality}". Use final or preview.`);
  if (!/\.mp4$/i.test(output)) throw new Error('Choose an .mp4 output file');
  if (audio !== undefined && !existsSync(audio)) throw new Error(`Audio not found: ${audio}`);
  checkTiming({ fps, hold });
  return withDeck({ url, root }, async ({ page, size, play }) => {
    const w = width ?? size.width;
    const h = (w * size.height) / size.width;
    if (![w, h].every((n) => Number.isSafeInteger(n) && n > 0 && n % 2 === 0))
      throw new Error(
        `MP4 needs even dimensions. Choose a width compatible with ${size.width} × ${size.height}.`,
      );
    await page.setViewportSize({ width: w, height: h });
    const changes: SubtitleChange[] = [];
    const stops: DeckStop[] = [];
    let frames = 0;
    async function* images() {
      for await (const event of play({ scene, fps, hold, transitions })) {
        if ('cue' in event && subtitles) changes.push(event.cue);
        else if ('stop' in event) stops.push(event.stop);
        else if ('copies' in event) {
          const image = await page.screenshot(preset.capture);
          for (let i = 0; i < event.copies; i++) {
            frames++;
            yield image;
          }
          onProgress?.(frames);
        }
      }
      if (!frames) throw new Error('The deck has no frames. Set a hold or add motion.');
    }
    const file = resolve(output);
    const encoding = { fps, audio, x264: preset.x264, image: preset.capture.type };
    const files = await encode(file, encoding, images(), () => {
      const track = subtitleFiles(changes, frames, fps);
      return { seconds: frames / fps, track: track && { ...track, embed: subtitles === true } };
    });
    return {
      output: file,
      width: w,
      height: h,
      fps,
      frames,
      duration: frames / fps,
      subtitles: files,
      stops,
    };
  });
}

/** Time every stop exactly as the renderer would, without capturing or encoding a frame. */
export async function measureVideoTiming({
  url,
  root,
  scene,
  fps = QUALITY.final.fps,
  hold,
  transitions = true,
}: TimingOptions = {}) {
  checkTiming({ fps, hold });
  return withDeck({ url, root }, async ({ page, size, play }) => {
    await page.setViewportSize(size);
    const stops: DeckStop[] = [];
    let frames = 0;
    for await (const event of play({ scene, fps, hold, transitions })) {
      if ('stop' in event) stops.push(event.stop);
      else if ('copies' in event) frames += event.copies;
    }
    return { fps, frames, duration: frames / fps, stops };
  });
}
