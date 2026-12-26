import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { CDPSession, Page } from 'playwright';
import type { StageSize } from '../core/size.js';
import {
  chaptersMetadata,
  concatSegments,
  encode,
  encodeSegment,
  formatChapters,
  formatFromPath,
  hasVideoFilterFlag,
  segmentExtension,
  type Chapter,
  type Encoding,
  type OutputFormat,
} from './encode.js';
import {
  openDeck,
  withDeck,
  withServer,
  type DeckSource,
  type DeckStop,
  type OpenDeck,
  type SceneCatalogEntry,
} from './page.js';
import { subtitleFiles, type SubtitleChange } from './subtitles.js';

export type { Chapter, DeckSource, DeckStop, OutputFormat, SceneCatalogEntry };
export { chaptersMetadata, formatChapters };
export { renderPdf, type PdfOptions, type PdfResult } from './pdf.js';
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
  /** Ordered list of slide IDs to include. Mutually exclusive with `scene`. */
  scenes?: readonly string[];
  /** Integer frames per second. Defaults to 60, or 24 for a preview. */
  fps?: number;
  /** Fix the pause in seconds for stops without their own hold. Omit for reading time. */
  hold?: number;
  /** Use the deck's animated handoffs. Set false for hard cuts. */
  transitions?: boolean;
}

export interface VideoOptions extends TimingOptions {
  /** Destination video (`.mp4`, `.webm`, `.mov`, or `.gif`). Replaced only after success. */
  output: string;
  /** Override output format instead of inferring from `output`'s extension. */
  format?: OutputFormat;
  /** Output width in pixels. Defaults to the logical stage width and preserves aspect ratio. */
  width?: number;
  /** `'preview'` trades compression and image fidelity for a faster render. */
  quality?: 'final' | 'preview';
  /** Preserve a transparent background (requires `.webm`, `.mov`, or `.gif`). */
  transparent?: boolean;
  /** Override FFmpeg video encoder (e.g. `h264_nvenc`, `h264_videotoolbox`, `libx265`). */
  codec?: string;
  /** Override quality factor forwarded as `-crf`. */
  crf?: number;
  /** Override encoder speed preset forwarded as `-preset`. */
  preset?: string;
  /** Extra FFmpeg output flags appended after the codec options. */
  videoArgs?: readonly string[];
  /** `true` embeds selectable subtitles + writes SRT/VTT; `'files'` writes only SRT/VTT;
   * `'burn'` hardcodes captions into the video + writes SRT/VTT; `false` skips subtitles. */
  subtitles?: boolean | 'files' | 'burn';
  /** Embed FFmpeg chapter metadata (MP4/MOV/WebM). Chapters are always returned on the result. */
  chapters?: boolean;
  /** Soundtrack to add, padded or cut to the length of the video. Not supported for GIF. */
  audio?: string;
  /** Separate browser processes used to render multi-scene decks in parallel. */
  concurrency?: number;
  /** Directory used to cache encoded per-scene segments across runs (SHA-256 keyed). */
  cacheDir?: string;
  /** Cancel an in-progress export cleanly without removing already-cached segments. */
  signal?: AbortSignal;
  /** Called with the number of frames captured so far. */
  onProgress?: (frames: number) => void;
}

type CaptureParams =
  | { readonly format: 'png'; readonly optimizeForSpeed: true; readonly omitBackground?: boolean }
  | { readonly format: 'jpeg'; readonly quality: number };

const QUALITY = {
  final: {
    fps: 60,
    capture: { format: 'png', optimizeForSpeed: true } as CaptureParams,
    x264: ['-crf', '16'],
    fast: false,
  },
  preview: {
    fps: 24,
    capture: { format: 'jpeg', quality: 92 } as CaptureParams,
    x264: ['-preset', 'ultrafast', '-crf', '22'],
    fast: true,
  },
} as const;

function checkTiming({
  fps,
  hold,
  scene,
  scenes,
}: {
  fps: number;
  hold?: number;
  scene?: string;
  scenes?: readonly string[];
}) {
  if (!Number.isSafeInteger(fps) || fps < 1 || fps > 240)
    throw new Error('Use an integer fps between 1 and 240');
  if (hold !== undefined && (!Number.isFinite(hold) || hold < 0))
    throw new Error('Use nonnegative seconds for hold');
  if (scene !== undefined && scenes !== undefined)
    throw new Error('Pass either scene or scenes, not both');
  if (scenes !== undefined && scenes.length === 0)
    throw new Error('Provide at least one scene ID in scenes');
}

function resolveSceneIds(
  available: readonly string[],
  scene?: string,
  scenes?: readonly string[],
): string[] {
  if (scene !== undefined) {
    if (!available.includes(scene)) throw new Error(`Unknown scene ${scene}`);
    return [scene];
  }
  if (scenes !== undefined) {
    for (const id of scenes) {
      if (!available.includes(id)) throw new Error(`Unknown scene ${id}`);
    }
    return [...scenes];
  }
  return [...available];
}

function outputDimensions(
  size: StageSize,
  width?: number,
  format: OutputFormat = 'mp4',
): StageSize {
  const w = width ?? size.width;
  const h = (w * size.height) / size.width;
  const even = format === 'mp4' || format === 'webm' || format === 'mov';
  if (![w, h].every((n) => Number.isSafeInteger(n) && n > 0 && (!even || n % 2 === 0)))
    throw new Error(
      `Output needs even dimensions. Choose a width compatible with ${size.width} × ${size.height}.`,
    );
  return { width: w, height: h };
}

async function createCapturer(page: Page, params: CaptureParams, transparent: boolean) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  if (transparent) {
    await page.addStyleTag({
      content:
        'html,body,.explanim,.stage-mount,.stage,.scene-transition{background:transparent!important;}',
    });
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 0, g: 0, b: 0, a: 0 },
    });
  }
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

function buildChapters(
  stops: readonly DeckStop[],
  catalog: readonly SceneCatalogEntry[],
): Chapter[] {
  const byId = new Map(catalog.map((entry) => [entry.id, entry]));
  const chapters: Chapter[] = [];
  for (const stop of stops) {
    const last = chapters.at(-1);
    if (last && last.scene === stop.scene) {
      chapters[chapters.length - 1] = { ...last, endSec: stop.endSec };
    } else {
      if (last && stop.startSec > last.endSec) {
        chapters[chapters.length - 1] = { ...last, endSec: stop.startSec };
      }
      const entry = byId.get(stop.scene);
      const label = entry?.chapter
        ? `${entry.chapter}: ${entry.title}`
        : (entry?.title ?? stop.scene);
      chapters.push({
        scene: stop.scene,
        title: label,
        startSec: chapters.length === 0 ? 0 : stop.startSec,
        endSec: stop.endSec,
      });
    }
  }
  return chapters;
}

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('Render aborted', { cause: signal.reason });
}

function captureStream(
  deck: OpenDeck,
  capture: () => Promise<Buffer>,
  options: {
    scene?: string;
    leadIn?: boolean;
    priorScene?: string;
    fps: number;
    hold?: number;
    transitions: boolean;
    subtitles: boolean | 'files' | 'burn';
    allowEmpty?: boolean;
    signal?: AbortSignal;
    onChunk: (copies: number) => void;
  },
): { frames: AsyncGenerator<Buffer, void>; result: StreamResult } {
  const result: StreamResult = { frames: 0, changes: [], stops: [] };
  async function* images() {
    let last: Buffer | undefined;
    for await (const event of deck.play({
      scene: options.scene,
      leadIn: options.leadIn,
      priorScene: options.priorScene,
      fps: options.fps,
      hold: options.hold,
      transitions: options.transitions,
    })) {
      checkAborted(options.signal);
      if ('cue' in event && options.subtitles) result.changes.push(event.cue);
      else if ('stop' in event) result.stops.push(event.stop);
      else if ('copies' in event) {
        if (!event.unchanged || !last) last = await capture();
        for (let i = 0; i < event.copies; i++) yield last;
        result.frames += event.copies;
        options.onChunk(event.copies);
      }
    }
    if (!result.frames && !options.allowEmpty)
      throw new Error('The deck has no frames. Set a hold or add motion.');
  }
  return { frames: images(), result };
}

/** Run from Node. The presentation entry and slide definitions stay in the browser. */
export async function renderVideo({
  output,
  format: requestedFormat,
  scene,
  scenes,
  url,
  root,
  width,
  quality = 'final',
  transparent = false,
  codec,
  crf,
  preset: encoderPreset,
  videoArgs,
  fps = QUALITY[quality]?.fps,
  hold,
  transitions = true,
  subtitles = true,
  chapters: embedChapters = false,
  audio,
  concurrency,
  cacheDir,
  signal,
  onProgress,
}: VideoOptions) {
  const preset = QUALITY[quality];
  if (!preset) throw new Error(`Unknown quality "${quality}". Use final or preview.`);
  const format = requestedFormat ?? formatFromPath(output);
  if (transparent && format === 'mp4')
    throw new Error('MP4 does not support alpha transparency. Use .webm, .mov, or .gif.');
  if (audio !== undefined && format === 'gif')
    throw new Error('GIF output does not support audio.');
  if (subtitles === 'burn' && hasVideoFilterFlag(videoArgs)) {
    throw new Error(
      'Cannot combine subtitles: "burn" with a custom video filter flag in videoArgs. Remove -vf/-filter:v or use subtitles: "files".',
    );
  }
  if (audio !== undefined && !existsSync(audio)) throw new Error(`Audio not found: ${audio}`);
  if (concurrency !== undefined && (!Number.isSafeInteger(concurrency) || concurrency < 1))
    throw new Error('Use a positive integer for concurrency');
  checkAborted(signal);
  checkTiming({ fps, hold, scene, scenes });

  const file = resolve(output);
  const captureParams: CaptureParams =
    transparent || format === 'gif'
      ? { format: 'png', optimizeForSpeed: true, ...(transparent ? { omitBackground: true } : {}) }
      : preset.capture;
  const requestedWorkers =
    concurrency ?? Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2)));

  return withServer({ url, root }, (address) =>
    openDeck(
      address,
      async (firstDeck) => {
        checkAborted(signal);
        const { width: w, height: h } = outputDimensions(firstDeck.size, width, format);
        await firstDeck.page.setViewportSize({ width: w, height: h });
        if (!firstDeck.scenes.length) throw new Error('Empty deck');
        const sceneIds = resolveSceneIds(firstDeck.scenes, scene, scenes);
        const useSegments =
          Boolean(cacheDir) ||
          scenes !== undefined ||
          (scene === undefined && Math.min(requestedWorkers, sceneIds.length) > 1);
        const workerCount = useSegments ? Math.min(requestedWorkers, sceneIds.length) : 1;

        const baseEncoding: Encoding = {
          fps,
          format,
          audio,
          transparent,
          codec,
          crf,
          preset: encoderPreset,
          videoArgs,
          x264: preset.x264,
          fast: preset.fast,
          image: captureParams.format,
          signal,
        };
        let completed = 0;
        const onChunk = (copies: number) => {
          completed += copies;
          onProgress?.(completed);
        };

        const subtitleTrackFor = (changes: readonly SubtitleChange[], totalFrames: number) => {
          const track = subtitleFiles(changes, totalFrames, fps);
          return (
            track && {
              ...track,
              embed: subtitles === true,
              burn: subtitles === 'burn',
            }
          );
        };

        if (!useSegments) {
          const capture = await createCapturer(firstDeck.page, captureParams, transparent);
          const { frames, result } = captureStream(firstDeck, capture, {
            scene,
            fps,
            hold,
            transitions,
            subtitles,
            signal,
            onChunk,
          });
          let chapters: Chapter[] = [];
          const files = await encode(file, baseEncoding, frames, () => {
            chapters = buildChapters(result.stops, firstDeck.catalog);
            return {
              seconds: result.frames / fps,
              track: subtitleTrackFor(result.changes, result.frames),
              chapters: embedChapters ? chapters : undefined,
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
            chapters,
            cached: 0,
          };
        }

        const dir = dirname(file);
        await mkdir(dir, { recursive: true });
        const cacheRoot = cacheDir ? resolve(cacheDir) : undefined;
        if (cacheRoot) await mkdir(cacheRoot, { recursive: true });
        const temp = await mkdtemp(join(dir, '.explanim-'));
        const ext = segmentExtension(format);
        const timescale = format === 'mp4' || format === 'mov' ? fps * 1000 : undefined;
        const threads = Math.max(2, Math.floor(availableParallelism() / workerCount));
        const segmentEncoding: Encoding = {
          ...baseEncoding,
          audio: undefined,
          threads,
          timescale,
        };
        const configKey = JSON.stringify({
          v: 2,
          format,
          width: w,
          height: h,
          fps,
          quality,
          transparent,
          codec: codec ?? null,
          crf: crf ?? null,
          preset: encoderPreset ?? null,
          videoArgs: videoArgs ?? null,
          hold: hold ?? null,
          transitions,
          captureParams,
          subtitles: Boolean(subtitles),
        });
        const segments: (string | null)[] = sceneIds.map((_, i) =>
          join(temp, `seg-${String(i).padStart(4, '0')}.${ext}`),
        );
        async function* prepend(first: Buffer, rest: AsyncGenerator<Buffer, void>) {
          yield first;
          yield* rest;
        }
        const results: StreamResult[] = new Array(sceneIds.length);
        let cached = 0;
        let nextIndex = 0;
        let failed = false;

        const runWorker = async (deck: OpenDeck) => {
          const capture = await createCapturer(deck.page, captureParams, transparent);
          while (!failed && !signal?.aborted) {
            const index = nextIndex++;
            if (index >= sceneIds.length) return;
            const sceneId = sceneIds[index];
            const priorScene = index > 0 ? sceneIds[index - 1] : undefined;
            const leadIn = index > 0 && transitions;

            let cacheKey: string | undefined;
            if (cacheRoot) {
              const digest = await deck.digest({
                scene: sceneId,
                leadIn,
                priorScene,
                fps,
                hold,
                transitions,
              });
              checkAborted(signal);
              if (digest !== null) {
                cacheKey = createHash('sha256')
                  .update(configKey)
                  .update('\0')
                  .update(sceneId)
                  .update('\0')
                  .update(priorScene ?? '')
                  .update('\0')
                  .update(digest)
                  .digest('hex')
                  .slice(0, 32);
                const cachedSeg = join(cacheRoot, `${cacheKey}.${ext}`);
                const cachedMeta = join(cacheRoot, `${cacheKey}.json`);
                if (existsSync(cachedMeta)) {
                  try {
                    const meta = JSON.parse(await readFile(cachedMeta, 'utf8')) as StreamResult;
                    if (Number.isSafeInteger(meta.frames) && meta.frames === 0) {
                      segments[index] = null;
                      results[index] = meta;
                      cached++;
                      continue;
                    }
                    if (
                      Number.isSafeInteger(meta.frames) &&
                      meta.frames > 0 &&
                      existsSync(cachedSeg)
                    ) {
                      segments[index] = cachedSeg;
                      results[index] = meta;
                      cached++;
                      onChunk(meta.frames);
                      continue;
                    }
                  } catch {
                    /* re-render corrupted cache entry */
                  }
                }
              }
            }

            const { frames, result } = captureStream(deck, capture, {
              scene: sceneId,
              leadIn,
              priorScene,
              fps,
              hold,
              transitions,
              subtitles,
              allowEmpty: true,
              signal,
              onChunk,
            });
            const first = await frames.next();
            if (first.done) {
              segments[index] = null;
            } else {
              await encodeSegment(segments[index]!, segmentEncoding, prepend(first.value, frames));
            }
            results[index] = result;

            if (cacheRoot && cacheKey) {
              const stamp = `${process.pid}-${index}-${Date.now()}`;
              const tmpMeta = join(cacheRoot, `${cacheKey}.json.tmp-${stamp}`);
              if (segments[index]) {
                const tmpSeg = join(cacheRoot, `${cacheKey}.${ext}.tmp-${stamp}`);
                await copyFile(segments[index]!, tmpSeg);
                await rename(tmpSeg, join(cacheRoot, `${cacheKey}.${ext}`));
              }
              await writeFile(tmpMeta, JSON.stringify(result));
              await rename(tmpMeta, join(cacheRoot, `${cacheKey}.json`));
            }
          }
        };

        try {
          await Promise.all(
            Array.from({ length: workerCount }, (_, worker) =>
              (worker === 0
                ? runWorker(firstDeck)
                : openDeck(address, runWorker, { width: w, height: h }, signal)
              ).catch((error) => {
                failed = true;
                throw error;
              }),
            ),
          );
          checkAborted(signal);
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
          if (!totalFrames) throw new Error('The deck has no frames. Set a hold or add motion.');
          const nonEmpty = segments.filter((seg): seg is string => seg !== null);
          const chapters = buildChapters(stops, firstDeck.catalog);
          const files = await concatSegments(file, temp, nonEmpty, {
            encoding: { ...baseEncoding, timescale },
            audio,
            seconds: totalFrames / fps,
            track: subtitleTrackFor(changes, totalFrames),
            chapters: embedChapters ? chapters : undefined,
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
            chapters,
            cached,
          };
        } finally {
          await rm(temp, { recursive: true, force: true });
        }
      },
      undefined,
      signal,
    ),
  );
}

/** Time every stop exactly as the renderer would, without capturing or encoding a frame. */
export async function measureVideoTiming({
  url,
  root,
  scene,
  scenes,
  fps = QUALITY.final.fps,
  hold,
  transitions = true,
}: TimingOptions = {}) {
  checkTiming({ fps, hold, scene, scenes });
  return withDeck({ url, root }, async ({ page, size, scenes: available, catalog, play }) => {
    await page.setViewportSize(size);
    const ids = resolveSceneIds(available, scene, scenes);
    const stops: DeckStop[] = [];
    let frames = 0;
    if (scenes === undefined) {
      for await (const event of play({ scene, fps, hold, transitions })) {
        if ('stop' in event) stops.push(event.stop);
        else if ('copies' in event) frames += event.copies;
      }
    } else {
      for (let i = 0; i < ids.length; i++) {
        const offsetSec = frames / fps;
        for await (const event of play({
          scene: ids[i],
          leadIn: i > 0 && transitions,
          priorScene: i > 0 ? ids[i - 1] : undefined,
          fps,
          hold,
          transitions,
        })) {
          if ('stop' in event) {
            stops.push({
              ...event.stop,
              startSec: event.stop.startSec + offsetSec,
              endSec: event.stop.endSec + offsetSec,
            });
          } else if ('copies' in event) frames += event.copies;
        }
      }
    }
    return {
      fps,
      frames,
      duration: frames / fps,
      stops,
      chapters: buildChapters(stops, catalog),
    };
  });
}
