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

import { existsSync } from 'node:fs';
import { chromium, type JSHandle, type Page } from 'playwright';
import type { TransitionReport } from '../core/diagnostics.js';
import type { StageSize } from '../core/size.js';
import type {
  Renderer,
  RenderTiming,
  RenderWindow,
  SceneCatalogEntry,
} from '../presentation/render.js';
import { automaticCopies, subtitleChange, type SubtitleChange } from './subtitles.js';

export type { SceneCatalogEntry };

export interface DeckSource {
  /** A running presentation, or omit to start a local Vite project on loopback. */
  url?: string;
  /** Vite project directory when `url` is omitted. Defaults to the working directory. */
  root?: string;
}

/** When a presenter stop begins, how long it moves, and when the next one starts. */
export interface DeckStop {
  scene: string;
  beat: string;
  startSec: number;
  motionSec: number;
  endSec: number;
}

/** The page shows a frame for `copies` output frames, or something happened between frames. */
export type PlayEvent =
  | { copies: number; unchanged?: true }
  | { cue: SubtitleChange }
  | { transition: TransitionReport }
  | { stop: DeckStop };

export interface OpenDeck {
  page: Page;
  size: StageSize;
  scenes: readonly string[];
  catalog: readonly SceneCatalogEntry[];
  /** Advance the deck one frame at a time. The page holds still between events. */
  play(timing: RenderTiming): AsyncGenerator<PlayEvent, void>;
  /** Compute a SHA-256 content digest for `timing` without capturing screenshots. */
  digest(timing: RenderTiming): Promise<string | null>;
}

async function localServer(root?: string) {
  const { createServer } = await import('vite');
  return createServer({
    root,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false, watch: null },
  });
}

/** Launch headless Chromium using `CHROME_BIN`, Playwright's bundled browser, or system Chrome. */
export function launchBrowser() {
  if (process.env.CHROME_BIN) return chromium.launch({ executablePath: process.env.CHROME_BIN });
  return chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
}

async function open(page: Page, url: URL): Promise<OpenDeck> {
  let pageError: Error | undefined;
  page.on('pageerror', (error) => {
    pageError ??= error;
  });
  url.searchParams.set('view', 'render');
  await page.goto(url.href);
  const renderer: JSHandle<Renderer> = await page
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

  async function* play(timing: RenderTiming): AsyncGenerator<PlayEvent, void> {
    const stream = await renderer.evaluateHandle((r, options) => r.frames(options), timing);
    let frame = 0;
    let begin = 0;
    let cue = subtitleChange(0, false);
    try {
      for (;;) {
        const { done, value } = await stream.evaluate((source) => source.next());
        if (pageError) throw pageError;
        if (done) return;
        if (typeof value !== 'object') {
          const copies = value === 'auto' ? automaticCopies(cue, frame, timing.fps) : value;
          frame += copies;
          yield { copies };
        } else if ('repeat' in value) {
          const copies =
            value.repeat === 'auto' ? automaticCopies(cue, frame, timing.fps) : value.repeat;
          frame += copies;
          yield { copies, unchanged: true };
        } else if ('subtitles' in value) {
          cue = subtitleChange(frame, value.subtitles);
          yield { cue };
        } else if ('begin' in value) {
          begin = frame;
        } else if ('stop' in value) {
          const { scene, beat, motionSec } = value.stop;
          yield {
            stop: {
              scene,
              beat,
              startSec: begin / timing.fps,
              motionSec,
              endSec: frame / timing.fps,
            },
          };
        } else {
          yield { transition: value.transition };
        }
      }
    } finally {
      await stream.evaluate((source) => source.return()).catch(() => {});
    }
  }

  async function digest(timing: RenderTiming): Promise<string | null> {
    const hash = await renderer.evaluate((r, options) => r.digest(options), timing);
    if (pageError) throw pageError;
    return hash;
  }

  const meta = await renderer.evaluate((r) => ({
    size: r.size,
    scenes: r.scenes,
    catalog: r.catalog,
  }));
  return { page, ...meta, play, digest };
}

/** Ensure a presentation URL is serving (starting a single shared loopback Vite server if needed). */
export async function withServer<T>(
  { url, root }: DeckSource,
  work: (address: string) => Promise<T>,
): Promise<T> {
  const server = url ? undefined : await localServer(root);
  try {
    await server?.listen();
    const address = url ?? server?.resolvedUrls?.local[0];
    if (!address) throw new Error('No local Vite address available');
    return await work(address);
  } finally {
    await server?.close();
  }
}

/** Open the export view in its own headless Chrome process, then release it. */
export async function openDeck<T>(
  address: string,
  work: (deck: OpenDeck) => Promise<T>,
  viewport?: StageSize,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw new Error('Render aborted', { cause: signal.reason });
  const browser = await launchBrowser();
  const onAbort = () => {
    void browser.close().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference', viewport });
    return await work(await open(page, new URL(address)));
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await browser.close().catch(() => {});
  }
}

/** Open the export view in headless Chrome, then release the browser and any server it needed. */
export function withDeck<T>(source: DeckSource, work: (deck: OpenDeck) => Promise<T>): Promise<T> {
  return withServer(source, (address) => openDeck(address, work));
}
