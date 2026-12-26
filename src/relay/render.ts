import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { CDPSession, Page } from 'playwright';
import type { StageSize } from '../core/size.js';
import { concatSegments, encode, encodeSegment, type Encoding } from './encode.js';
import {
  openDeck,
  withDeck,
  withServer,
  type DeckSource,
  type DeckStop,
  type OpenDeck,
} from './page.js';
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
  /** Separate browser processes used to render multi-scene decks in parallel. */
  concurrency?: number;
  /** Called with the number of frames captured so far. */
  onProgress?: (frames: number) => void;
}

type CaptureParams =
  | { readonly format: 'png'; readonly optimizeForSpeed: true }
  | { readonly format: 'jpeg'; readonly quality: number };

const QUALITY = {
  final: {
    fps: 60,
    capture: { format: 'png', optimizeForSpeed: true } as CaptureParams,
    x264: ['-crf', '16'],
  },
  preview: {
    fps: 24,
    capture: { format: 'jpeg', quality: 92 } as CaptureParams,
    x264: ['-preset', 'ultrafast', '-crf', '22'],
  },
} as const;

function checkTiming({ fps, hold }: { fps: number; hold?: number }) {
  if (!Number.isSafeInteger(fps) || fps < 1 || fps > 240)
    throw new Error('Use an integer frame rate between 1 and 240');
  if (hold !== undefined && (!Number.isFinite(hold) || hold < 0))
    throw new Error('Use nonnegative seconds for hold');
}

function outputDimensions(size: StageSize, width?: number): StageSize {
  const w = width ?? size.width;
  const h = (w * size.height) / size.width;
  if (![w, h].every((n) => Number.isSafeInteger(n) && n > 0 && n % 2 === 0))
    throw new Error(
      `MP4 needs even dimensions. Choose a width compatible with ${size.width} × ${size.height}.`,
    );
  return { width: w, height: h };
}

async function createCapturer(page: Page, params: CaptureParams) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  return async () => {
    const { data } = await cdp.send('Page.captureScreenshot', params);
    return Buffer.from(data, 'base64');
  };
}

interface StreamResult {
  frames: number;
  changes: SubtitleChange[];
  stops: DeckStop[];
}

function captureStream(
  deck: OpenDeck,
  capture: () => Promise<Buffer>,
  options: {
    scene?: string;
    leadIn?: boolean;
    fps: number;
    hold?: number;
    transitions: boolean;
    subtitles: boolean | 'files';
    onChunk: (copies: number) => void;
  },
): { frames: AsyncGenerator<Buffer, void>; result: StreamResult } {
  const result: StreamResult = { frames: 0, changes: [], stops: [] };
  async function* images() {
    let last: Buffer | undefined;
    for await (const event of deck.play({
      scene: options.scene,
      leadIn: options.leadIn,
      fps: options.fps,
      hold: options.hold,
      transitions: options.transitions,
    })) {
      if ('cue' in event && options.subtitles) result.changes.push(event.cue);
      else if ('stop' in event) result.stops.push(event.stop);
      else if ('copies' in event) {
        if (!event.unchanged || !last) last = await capture();
        for (let i = 0; i < event.copies; i++) yield last;
        result.frames += event.copies;
        options.onChunk(event.copies);
      }
    }
    if (!result.frames) throw new Error('The deck has no frames. Set a hold or add motion.');
  }
  return { frames: images(), result };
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
  concurrency,
  onProgress,
}: VideoOptions) {
  const preset = QUALITY[quality];
  if (!preset) throw new Error(`Unknown quality "${quality}". Use final or preview.`);
  if (!/\.mp4$/i.test(output)) throw new Error('Choose an .mp4 output file');
  if (audio !== undefined && !existsSync(audio)) throw new Error(`Audio not found: ${audio}`);
  if (concurrency !== undefined && (!Number.isSafeInteger(concurrency) || concurrency < 1))
    throw new Error('Use a positive integer for concurrency');
  checkTiming({ fps, hold });
  const file = resolve(output);
  const requestedWorkers =
    concurrency ?? Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2)));

  return withServer({ url, root }, (address) =>
    openDeck(address, async (firstDeck) => {
      const { width: w, height: h } = outputDimensions(firstDeck.size, width);
      await firstDeck.page.setViewportSize({ width: w, height: h });
      const baseEncoding: Encoding = {
        fps,
        audio,
        x264: preset.x264,
        image: preset.capture.format,
      };
      const sceneIds = scene === undefined ? firstDeck.scenes : [scene];
      const workerCount = scene === undefined ? Math.min(requestedWorkers, sceneIds.length) : 1;
      let completed = 0;
      const onChunk = (copies: number) => {
        completed += copies;
        onProgress?.(completed);
      };

      if (workerCount <= 1) {
        const capture = await createCapturer(firstDeck.page, preset.capture);
        const { frames, result } = captureStream(firstDeck, capture, {
          scene,
          fps,
          hold,
          transitions,
          subtitles,
          onChunk,
        });
        const files = await encode(file, baseEncoding, frames, () => {
          const track = subtitleFiles(result.changes, result.frames, fps);
          return {
            seconds: result.frames / fps,
            track: track && { ...track, embed: subtitles === true },
          };
        });
        return {
          output: file,
          width: w,
          height: h,
          fps,
          frames: result.frames,
          duration: result.frames / fps,
          subtitles: files,
          stops: result.stops,
        };
      }

      const dir = dirname(file);
      await mkdir(dir, { recursive: true });
      const temp = await mkdtemp(join(dir, '.explanim-'));
      const timescale = fps * 1000;
      const threads = Math.max(2, Math.floor(availableParallelism() / workerCount));
      const segmentEncoding: Encoding = {
        fps,
        image: preset.capture.format,
        x264: preset.x264,
        threads,
        timescale,
      };
      const segments = sceneIds.map((_, i) => join(temp, `seg-${String(i).padStart(4, '0')}.mp4`));
      const results: StreamResult[] = new Array(sceneIds.length);
      let nextIndex = 0;
      let failed = false;

      const runWorker = async (deck: OpenDeck) => {
        const capture = await createCapturer(deck.page, preset.capture);
        while (!failed) {
          const index = nextIndex++;
          if (index >= sceneIds.length) return;
          const { frames, result } = captureStream(deck, capture, {
            scene: sceneIds[index],
            leadIn: index > 0,
            fps,
            hold,
            transitions,
            subtitles,
            onChunk,
          });
          await encodeSegment(segments[index], segmentEncoding, frames);
          results[index] = result;
        }
      };

      try {
        await Promise.all(
          Array.from({ length: workerCount }, (_, worker) =>
            (worker === 0
              ? runWorker(firstDeck)
              : openDeck(address, runWorker, { width: w, height: h })
            ).catch((error) => {
              failed = true;
              throw error;
            }),
          ),
        );
        const changes: SubtitleChange[] = [];
        const stops: DeckStop[] = [];
        let totalFrames = 0;
        for (const result of results) {
          const offsetSec = totalFrames / fps;
          for (const change of result.changes)
            changes.push({ ...change, frame: change.frame + totalFrames });
          for (const stop of result.stops)
            stops.push({
              ...stop,
              startSec: stop.startSec + offsetSec,
              endSec: stop.endSec + offsetSec,
            });
          totalFrames += result.frames;
        }
        const track = subtitleFiles(changes, totalFrames, fps);
        const files = await concatSegments(file, temp, segments, {
          audio,
          seconds: totalFrames / fps,
          track: track && { ...track, embed: subtitles === true },
          timescale,
        });
        return {
          output: file,
          width: w,
          height: h,
          fps,
          frames: totalFrames,
          duration: totalFrames / fps,
          subtitles: files,
          stops,
        };
      } finally {
        await rm(temp, { recursive: true, force: true });
      }
    }),
  );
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
