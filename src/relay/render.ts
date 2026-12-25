import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright';
import type { RenderWindow, RenderTiming } from '../presentation/render.js';
import { encode } from './encode.js';
import {
  automaticCopies,
  subtitleChange,
  subtitleFiles,
  type SubtitleChange,
} from './subtitles.js';

export interface VideoOptions {
  /** Destination MP4. An existing file is replaced only after a successful encode. */
  output: string;
  /** A running presentation, or omit to start the current Vite project on loopback. */
  url?: string;
  /** Only render this slide ID. Omit to render the whole deck. */
  scene?: string;
  /** Output width in pixels. Defaults to the logical stage width and preserves aspect ratio. */
  width?: number;
  /** Integer frames per second, default 60. */
  fps?: number;
  /** Fix the pause in seconds for stops without their own hold. Omit for reading time. */
  hold?: number;
  /** Use the deck's animated handoffs. Set false for hard cuts. */
  transitions?: boolean;
  /** True adds a selectable track and both files. Use 'files' for SRT and VTT alone. */
  subtitles?: boolean | 'files';
}

async function localServer() {
  const { createServer } = await import('vite');
  return createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false, watch: null },
  });
}

function launchBrowser() {
  if (process.env.CHROME_BIN) return chromium.launch({ executablePath: process.env.CHROME_BIN });
  return chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
}

async function capture(
  page: Page,
  url: URL,
  output: string,
  width: number | undefined,
  timing: RenderTiming,
  subtitles: boolean | 'files',
) {
  let pageError: Error | undefined;
  page.on('pageerror', (error) => {
    pageError ??= error;
  });
  url.searchParams.set('view', 'render');
  await page.goto(url.href);
  const renderer = await page
    .waitForFunction(() => (window as RenderWindow).__explanimRender!, undefined, {
      timeout: 15000,
    })
    .catch((error) => {
      throw (
        pageError ??
        new Error(`No presentation found at ${url}. Use present() or mountPresentation().`, {
          cause: error,
        })
      );
    });
  const size = await renderer.evaluate((r) => r.size);
  const w = width ?? size.width;
  const h = (w * size.height) / size.width;
  if (![w, h].every((n) => Number.isSafeInteger(n) && n > 0 && n % 2 === 0))
    throw new Error(
      `MP4 needs even dimensions. Choose a width compatible with ${size.width} × ${size.height}.`,
    );
  await page.setViewportSize({ width: w, height: h });
  const stream = await renderer.evaluateHandle((r, options) => r.frames(options), timing);
  let frames = 0;
  let active = subtitleChange(0, false);
  const changes: SubtitleChange[] = [];
  async function* images() {
    for (;;) {
      const next = await stream.evaluate((source) => source.next());
      if (pageError) throw pageError;
      if (next.done) break;
      if (typeof next.value === 'object') {
        active = subtitleChange(frames, next.value.subtitles);
        if (subtitles) changes.push(active);
        continue;
      }
      const copies =
        next.value === 'auto' ? automaticCopies(active, frames, timing.fps) : next.value;
      const image = await page.screenshot({ type: 'png' });
      for (let i = 0; i < copies; i++) {
        frames++;
        yield image;
      }
    }
    if (!frames) throw new Error('The deck has no frames. Set a hold or add motion.');
  }
  try {
    const files = await encode(output, timing.fps, images(), () => {
      const tracks = subtitleFiles(changes, frames, timing.fps);
      return tracks && { ...tracks, embed: subtitles === true };
    });
    return {
      output,
      width: w,
      height: h,
      fps: timing.fps,
      frames,
      duration: frames / timing.fps,
      subtitles: files,
    };
  } finally {
    await stream.evaluate((source) => source.return()).catch(() => {});
  }
}

/** Run from Node. The presentation entry and slide definitions stay in the browser. */
export async function renderVideo({
  output,
  url,
  scene,
  width,
  fps = 60,
  hold,
  transitions = true,
  subtitles = true,
}: VideoOptions) {
  if (!/\.mp4$/i.test(output)) throw new Error('Choose an .mp4 output file');
  if (!Number.isSafeInteger(fps) || fps < 1 || fps > 240)
    throw new Error('Use an integer frame rate between 1 and 240');
  if (hold !== undefined && (!Number.isFinite(hold) || hold < 0))
    throw new Error('Use nonnegative seconds for hold');
  const server = url ? undefined : await localServer();
  try {
    await server?.listen();
    const address = url ?? server?.resolvedUrls?.local[0];
    if (!address) throw new Error('No local Vite address available');
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage({ reducedMotion: 'no-preference' });
      const timing = { scene, fps, hold, transitions };
      return await capture(page, new URL(address), resolve(output), width, timing, subtitles);
    } finally {
      await browser.close();
    }
  } finally {
    await server?.close();
  }
}
