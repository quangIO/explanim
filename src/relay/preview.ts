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
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, parse, relative, resolve, sep } from 'node:path';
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

/** Guard cleanup against wiping root, the home directory, or the working directory. */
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

/** Build a debug link pointing at `sceneIndex` / `step` without duplicating `?` or `debug=`. */
export function buildPreviewLink(linkBase: string, sceneIndex: number, step: number): string {
  const hashless = linkBase.replace(/#.*$/, '');
  const hasDebug = /(?:^|[?&])debug(?:=|&|$)/.test(
    hashless.includes('?') ? hashless.split('?', 2)[1] : '',
  );
  const withDebug = hasDebug ? hashless : `${hashless}${hashless.includes('?') ? '&' : '?'}debug=1`;
  return `${withDebug}#s${sceneIndex}.${step}`;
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

  const figures = await withDeck({ root, url }, async ({ page, size, scenes, play }) => {
    await page.setViewportSize(size);
    const catalogIndex = new Map(scenes.map((id, i) => [id, i]));
    const items: string[] = [];
    let step = 0;
    let previous: string | undefined;
    for await (const event of play({ fps: 1, transitions: false, scene })) {
      if (!('stop' in event)) continue;
      const { scene: id, beat } = event.stop;
      step = id === previous ? step + 1 : 0;
      previous = id;
      const idx = catalogIndex.get(id) ?? 0;
      const file = `${String(idx + 1).padStart(2, '0')}_${safeSegment(id)}_${step}_${safeSegment(beat)}.png`;
      await page.screenshot({ path: resolveInside(dir, file) });
      const hrefFile = escapeHtml(file);
      const hrefDeck = escapeHtml(buildPreviewLink(linkBase, idx, step));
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
  /** Empty directory (or a prior Explanim handoffs directory) receiving PNG frames and `meta.json`. */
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

interface HandoffManifest {
  explanim: 'handoffs';
  version: 1;
  records: HandoffRecord[];
}

const isSingleFilename = (name: unknown): name is string =>
  typeof name === 'string' &&
  name.length > 0 &&
  name !== '.' &&
  name !== '..' &&
  basename(name) === name &&
  !name.includes('/') &&
  !name.includes('\\');

async function readPriorHandoffFiles(dir: string): Promise<Set<string>> {
  if (!existsSync(dir)) return new Set();
  const entries = await readdir(dir);
  if (!entries.length) return new Set();
  const metaPath = resolveInside(dir, 'meta.json');
  if (!existsSync(metaPath)) {
    throw new Error(
      `Refusing to write handoffs into nonempty directory ${dir} without an Explanim manifest. Choose an empty directory.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(metaPath, 'utf8'));
  } catch {
    throw new Error(
      `Refusing to write handoffs into nonempty directory ${dir} with an unreadable meta.json. Choose an empty directory.`,
    );
  }
  const manifest = parsed as Partial<HandoffManifest> | null;
  if (
    !manifest ||
    manifest.explanim !== 'handoffs' ||
    manifest.version !== 1 ||
    !Array.isArray(manifest.records)
  ) {
    throw new Error(
      `Refusing to write handoffs into nonempty directory ${dir}: meta.json is not an Explanim handoffs manifest. Choose an empty directory.`,
    );
  }
  const tracked = new Set<string>(['meta.json']);
  for (const rec of manifest.records) {
    if (!rec || !Array.isArray(rec.frames)) continue;
    for (const frame of rec.frames) {
      if (isSingleFilename(frame)) tracked.add(frame);
    }
  }
  return tracked;
}

/** Capture the frame before, during and right after every scene transition in a deck.
 * Stages frames in a temporary folder and replaces only previously tracked manifest files
 * after a successful capture; refuses nonempty directories without an Explanim manifest. */
export async function captureHandoffs({
  root,
  url,
  output,
  fps = 20,
  width = 1280,
}: HandoffOptions): Promise<HandoffRecord[]> {
  const dir = resolve(output);
  assertSafeOutputDir(dir);
  const priorFiles = await readPriorHandoffFiles(dir);
  const parent = dirname(dir);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, '.explanim-handoffs-'));

  try {
    const records = await withDeck({ root, url }, async ({ page, size, play }) => {
      await page.setViewportSize({ width, height: Math.round((width * size.height) / size.width) });
      const list: HandoffRecord[] = [];
      let current: { record: HandoffRecord; stem: string } | undefined;
      let ordinal = 0;
      let index = 0;
      for await (const event of play({ fps, transitions: true })) {
        if ('transition' in event) {
          const { from, to, decisions } = event.transition;
          ordinal++;
          const stem = `${String(ordinal).padStart(2, '0')}_${safeSegment(from)}__to__${safeSegment(to)}`;
          const name = `${stem}_a.png`;
          await page.screenshot({ path: resolveInside(staging, name) });
          const record: HandoffRecord = {
            from,
            to,
            decisions: decisions.map((d) => [d.key, d.mode] as const),
            frames: [name],
          };
          current = { record, stem };
          list.push(record);
          index = 0;
        } else if ('stop' in event) {
          current = undefined;
        } else if ('copies' in event && current) {
          const live = await page.evaluate(() => !document.querySelector('.scene-transition'));
          const name = `${current.stem}_${live ? 'z' : String(index++).padStart(3, '0')}.png`;
          await page.screenshot({ path: resolveInside(staging, name) });
          current.record.frames.push(name);
          if (live) current = undefined;
        }
      }
      return list;
    });

    const manifest: HandoffManifest = { explanim: 'handoffs', version: 1, records };
    await writeFile(resolveInside(staging, 'meta.json'), JSON.stringify(manifest, null, 2));

    const nextFiles = new Set<string>(['meta.json']);
    for (const record of records) {
      for (const frame of record.frames) nextFiles.add(frame);
    }

    await mkdir(dir, { recursive: true });
    for (const stale of priorFiles) {
      if (!nextFiles.has(stale)) await rm(resolveInside(dir, stale), { force: true });
    }
    for (const file of nextFiles) {
      await rename(resolveInside(staging, file), resolveInside(dir, file));
    }
    return records;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
