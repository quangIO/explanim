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

import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { launchBrowser, withServer, type DeckSource } from './page.js';

export interface PdfOptions extends DeckSource {
  /** Destination PDF file. Replaced atomically after a successful export. */
  output: string;
  /** Export completed slides (`'final'`, default) or every presenter beat (`'beats'`). */
  pages?: 'final' | 'beats';
  /** Include only this slide ID. */
  scene?: string;
  /** Include only these slide IDs (in deck order). */
  scenes?: readonly string[];
  signal?: AbortSignal;
}

export interface PdfResult {
  output: string;
  pages: number;
  width: number;
  height: number;
}

/** Export a deck to a vector PDF via Chromium's `?view=export` print layout. */
export async function renderPdf({
  url,
  root,
  output,
  pages = 'final',
  scene,
  scenes,
  signal,
}: PdfOptions): Promise<PdfResult> {
  if (!/\.pdf$/i.test(output)) throw new Error('Choose a .pdf output file');
  if (scene !== undefined && scenes !== undefined)
    throw new Error('Pass either scene or scenes, not both');
  if (signal?.aborted) throw new Error('PDF export aborted', { cause: signal.reason });

  const file = resolve(output);
  const filter = scene !== undefined ? [scene] : scenes;
  return withServer({ url, root }, async (address) => {
    const browser = await launchBrowser();
    const onAbort = () => {
      void browser.close().catch(() => {});
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const dir = dirname(file);
    await mkdir(dir, { recursive: true });
    const temp = await mkdtemp(join(dir, '.explanim-pdf-'));
    try {
      const page = await browser.newPage({ reducedMotion: 'reduce' });
      const target = new URL(address);
      target.searchParams.set('view', 'export');
      await page.goto(target.href);
      await page.waitForSelector('.export-toolbar select', { timeout: 15000 });
      await page.selectOption('.export-toolbar select', pages);
      await page.click('.export-toolbar [data-action="prepare"]');
      await page.waitForFunction(
        () => {
          const print = document.querySelector<HTMLButtonElement>(
            '.export-toolbar [data-action="print"]',
          );
          const status =
            document.querySelector('.export-toolbar [role="status"]')?.textContent ?? '';
          return Boolean(print && !print.disabled) || status.startsWith('Export failed:');
        },
        undefined,
        { timeout: 120_000 },
      );
      if (signal?.aborted) throw new Error('PDF export aborted', { cause: signal.reason });
      const status =
        (await page.textContent('.export-toolbar [role="status"]').catch(() => '')) ?? '';
      if (status.startsWith('Export failed:')) throw new Error(status);

      const meta = await page.evaluate((allowed) => {
        const nodes = Array.from(document.querySelectorAll<HTMLElement>('.print-page'));
        const available = new Set(nodes.map((n) => n.dataset.sceneId ?? ''));
        if (allowed) {
          for (const id of allowed) {
            if (!available.has(id)) throw new Error(`Unknown scene ${id}`);
          }
          const keep = new Set(allowed);
          for (const node of nodes) {
            if (!keep.has(node.dataset.sceneId ?? '')) node.remove();
          }
        }
        const remaining = Array.from(document.querySelectorAll<HTMLElement>('.print-page'));
        const first = remaining[0];
        const style = first ? getComputedStyle(first) : undefined;
        return {
          count: remaining.length,
          width: style ? Math.round(Number.parseFloat(style.width)) : 0,
          height: style ? Math.round(Number.parseFloat(style.height)) : 0,
        };
      }, filter ?? null);
      if (!meta.count) throw new Error('No PDF pages to export');

      const tempPdf = join(temp, 'out.pdf');
      await page.pdf({
        path: tempPdf,
        preferCSSPageSize: true,
        printBackground: true,
        margin: { top: '0', right: '0', bottom: '0', left: '0' },
      });
      await rename(tempPdf, file);
      return { output: file, pages: meta.count, width: meta.width, height: meta.height };
    } finally {
      signal?.removeEventListener('abort', onAbort);
      await browser.close().catch(() => {});
      await rm(temp, { recursive: true, force: true });
    }
  });
}
