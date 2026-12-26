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

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { parse, relative, resolve, sep } from 'node:path';
import { withDeck, type DeckSource } from './page.js';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

/** Convert a scene or beat identifier into a single path-safe filename segment. */
export const safeSegment = (value: string): string =>
  value.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'item';

const resolveInside = (dir: string, filename: string): string => {
  const target = resolve(dir, filename);
  if (target === dir || !target.startsWith(dir.endsWith(sep) ? dir : dir + sep))
    throw new Error(`Refusing to write outside ${dir}: ${filename}`);
  return target;
};

/** Guard recursive cleanup against wiping root, the home directory, or the working directory. */
export function assertSafeOutputDir(dir: string, cwd = process.cwd(), home = homedir()): void {
  const resolved = resolve(dir);
  const resolvedCwd = resolve(cwd);
  const resolvedHome = resolve(home);
  const isRoot = resolved === parse(resolved).root;
  const isHome = resolved === resolvedHome;
  const isCwdOrAncestor = resolved === resolvedCwd || resolvedCwd.startsWith(resolved + sep);
  if (isRoot || isHome || isCwdOrAncestor)
    throw new Error(`Refusing to clear unsafe output directory: ${dir}`);
}

export interface PreviewOptions extends DeckSource {
  /** Directory that receives the PNG stills and `index.html`. */
  output: string;
  /** Optional single scene ID to capture. */
  scene?: string;
}

/** Capture one still of every stop and write an `index.html` gallery linked back to the deck. */
export async function renderPreviews({ root, url, output, scene }: PreviewOptions) {
  const dir = resolve(output);
  await mkdir(dir, { recursive: true });
  const linkBase = url ? url.replace(/#.*$/, '') : `${relative(dir, resolve(root ?? '.')) || '.'}/`;

  const figures = await withDeck({ root, url }, async ({ page, size, play }) => {
    await page.setViewportSize(size);
    const items: string[] = [];
    let scenes = 0;
    let step = 0;
    let previous: string | undefined;
    for await (const event of play({ fps: 1, transitions: false, scene })) {
      if (!('stop' in event)) continue;
      const { scene: id, beat } = event.stop;
      step = id === previous ? step + 1 : 0;
      if (!step) scenes++;
      previous = id;
      const file = `${String(scenes).padStart(2, '0')}_${safeSegment(id)}_${step}_${safeSegment(beat)}.png`;
      await page.screenshot({ path: resolveInside(dir, file) });
      const hrefFile = escapeHtml(file);
      const hrefDeck = `${escapeHtml(linkBase)}?debug=1#s${scenes - 1}.${step}`;
      items.push(`<figure>
  <a href="${hrefFile}"><img src="${hrefFile}" alt="" loading="lazy" /></a>
  <figcaption><a href="${hrefDeck}">${escapeHtml(id)}/${escapeHtml(beat)}</a></figcaption>
</figure>`);
    }
    return items;
  });

  const index = resolveInside(dir, 'index.html');
  await writeFile(
    index,
    `<!doctype html>
<meta charset="utf-8" />
<title>Every stop</title>
<style>
  body {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
    gap: 18px;
    margin: 24px;
    background: #111216;
    font: 14px system-ui, sans-serif;
  }
  figure { margin: 0; }
  img { display: block; width: 100%; }
  figcaption { padding: 8px 0; }
  figcaption a { color: #ffcb52; }
</style>
${figures.join('\n')}
`,
  );
  return { count: figures.length, index };
}

export interface HandoffOptions extends DeckSource {
  /** Directory that receives `{from}-{to}_{a,000..,z}.png` frames and `meta.json`. */
  output: string;
  fps?: number;
  width?: number;
}

export interface HandoffRecord {
  from: string;
  to: string;
  decisions: readonly (readonly [key: string, mode: string])[];
  frames: string[];
}

/** Capture the frame before, during and right after every scene transition in a deck. */
export async function captureHandoffs({
  root,
  url,
  output,
  fps = 20,
  width = 1280,
}: HandoffOptions): Promise<HandoffRecord[]> {
  const dir = resolve(output);
  assertSafeOutputDir(dir);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const records = await withDeck({ root, url }, async ({ page, size, play }) => {
    await page.setViewportSize({ width, height: Math.round((width * size.height) / size.width) });
    const list: HandoffRecord[] = [];
    let current: HandoffRecord | undefined;
    let index = 0;
    for await (const event of play({ fps, transitions: true })) {
      if ('transition' in event) {
        const { from, to, decisions } = event.transition;
        const name = `${safeSegment(from)}-${safeSegment(to)}_a.png`;
        await page.screenshot({ path: resolveInside(dir, name) });
        current = {
          from,
          to,
          decisions: decisions.map((d) => [d.key, d.mode] as const),
          frames: [name],
        };
        list.push(current);
        index = 0;
      } else if ('stop' in event) {
        current = undefined;
      } else if ('copies' in event && current) {
        const live = await page.evaluate(() => !document.querySelector('.scene-transition'));
        const name = `${safeSegment(current.from)}-${safeSegment(current.to)}_${live ? 'z' : String(index++).padStart(3, '0')}.png`;
        await page.screenshot({ path: resolveInside(dir, name) });
        current.frames.push(name);
        if (live) current = undefined;
      }
    }
    return list;
  });

  await writeFile(resolveInside(dir, 'meta.json'), JSON.stringify(records, null, 2));
  return records;
}
