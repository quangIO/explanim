#!/usr/bin/env node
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
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { auditDeck, formatAudit } from './audit.js';
import {
  captureHandoffs,
  formatChapters,
  measureVideoTiming,
  renderPdf,
  renderPreviews,
  renderVideo,
  type OutputFormat,
} from './render.js';

const HELP = `Usage: explanim <command> [options]

Commands:
  init [dir]     Scaffold a starter presentation project
  render         Export a presentation to .mp4, .webm, .mov, or .gif
  pdf            Export a vector PDF using the print layout
  timing         Print stop timings and chapters as JSON without capturing
  audit          Lint layout, contrast, handoffs, and motion
  preview        Render PNG previews for every stop and an index.html gallery
  handoffs       Capture short frame clips across scene transitions
  help           Show this message

Run "explanim <command> --help" for command options.
`;

async function packageVersion(): Promise<string> {
  try {
    const raw = await readFile(new URL('../../package.json', import.meta.url), 'utf8');
    return (JSON.parse(raw) as { version?: string }).version ?? '0.1.0';
  } catch {
    return '0.1.0';
  }
}

function intOpt(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed))
    throw new Error(`--${name} must be an integer, got "${value}"`);
  return parsed;
}

function numOpt(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`--${name} must be a number, got "${value}"`);
  return parsed;
}

async function runInit(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      force: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log('Usage: explanim init [dir] [--force]\n\nScaffold a minimal Vite + Explanim deck.');
    return;
  }
  const dir = resolve(positionals[0] ?? '.');
  if (existsSync(dir)) {
    const entries = await readdir(dir);
    if (entries.length && !values.force) {
      throw new Error(
        `Directory is not empty: ${dir}. Pass --force to write starter files anyway.`,
      );
    }
  } else {
    await mkdir(dir, { recursive: true });
  }
  const name =
    basename(dir)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-') || 'explanim-deck';
  const version = await packageVersion();
  const pkg = 'explanim';
  const files: Record<string, string> = {
    'package.json':
      JSON.stringify(
        {
          name,
          private: true,
          type: 'module',
          scripts: {
            dev: 'vite',
            build: 'vite build',
            render: 'explanim render --output media/deck.mp4 --width 1920',
            audit: 'explanim audit --strict',
          },
          dependencies: {
            explanim: `^${version}`,
          },
          devDependencies: {
            playwright: '^1.63.0',
            typescript: '^5.8.0',
            vite: '^8.0.0',
          },
        },
        null,
        2,
      ) + '\n',
    'vite.config.ts': `import { defineConfig } from 'vite';
import { remoteControlPlugin } from '${pkg}/vite';

export default defineConfig({
  plugins: [remoteControlPlugin()],
});
`,
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${name}</title>
  </head>
  <body>
    <div id="app" class="explanim">
      <main class="stage-mount"></main>
    </div>
    <script type="module" src="/main.ts"></script>
  </body>
</html>
`,
    'main.ts': `import { present, scene } from '${pkg}';
import '${pkg}/theme.css';

const intro = scene(
  'intro',
  {
    chapter: 'Overview',
    title: 'Hello, Explanim',
    caption: 'Press the right arrow key to move to the next beat.',
    beats: {
      focus: { caption: 'One timeline drives both the live slide and the exported video.' },
    },
  },
  (s) => {
    const row = s.strip(s.safe.align({ w: 660, h: 76 }), {
      cells: {
        draft: { label: 'Draft' },
        check: { label: 'Audit', tone: 'accent' },
        export: { label: 'Export', tone: 'good' },
      },
    });
    return {
      focus: () => s.indicate(row),
    };
  },
);

await present([intro], { hot: import.meta.hot });
`,
  };
  for (const [rel, content] of Object.entries(files)) {
    await writeFile(join(dir, rel), content);
  }
  console.log(`Scaffolded starter deck in ${dir}`);
}

async function runRender(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      output: { type: 'string', short: 'o' },
      root: { type: 'string' },
      url: { type: 'string' },
      scene: { type: 'string' },
      scenes: { type: 'string' },
      format: { type: 'string' },
      width: { type: 'string' },
      quality: { type: 'string' },
      transparent: { type: 'boolean', default: false },
      codec: { type: 'string' },
      crf: { type: 'string' },
      preset: { type: 'string' },
      fps: { type: 'string' },
      hold: { type: 'string' },
      'no-transitions': { type: 'boolean', default: false },
      subtitles: { type: 'string' },
      chapters: { type: 'boolean', default: false },
      'chapters-out': { type: 'string' },
      audio: { type: 'string' },
      concurrency: { type: 'string', short: 'j' },
      'cache-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(
      'Usage: explanim render --output <file> [--root dir] [--url url] [--scene id | --scenes a,b]\n' +
        '  [--format mp4|webm|mov|gif] [--width px] [--quality final|preview] [--transparent]\n' +
        '  [--codec name] [--crf n] [--preset name] [--fps n] [--hold sec] [--no-transitions]\n' +
        '  [--subtitles true|files|burn|false] [--chapters] [--chapters-out file]\n' +
        '  [--audio file] [--concurrency n] [--cache-dir dir]',
    );
    return;
  }
  if (!values.output) throw new Error('Pass --output <file>');
  const subtitlesRaw = values.subtitles;
  let subtitles: boolean | 'files' | 'burn' | undefined;
  if (subtitlesRaw === 'true') subtitles = true;
  else if (subtitlesRaw === 'false') subtitles = false;
  else if (subtitlesRaw === 'files' || subtitlesRaw === 'burn') subtitles = subtitlesRaw;
  else if (subtitlesRaw !== undefined)
    throw new Error(`--subtitles must be true, false, files, or burn, got "${subtitlesRaw}"`);

  const quality = values.quality;
  if (quality !== undefined && quality !== 'final' && quality !== 'preview')
    throw new Error(`--quality must be final or preview, got "${quality}"`);
  const format = values.format as OutputFormat | undefined;
  if (format !== undefined && !['mp4', 'webm', 'mov', 'gif'].includes(format))
    throw new Error(`--format must be mp4, webm, mov, or gif, got "${format}"`);

  const controller = new AbortController();
  const stop = () => controller.abort(new Error('Interrupted'));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const video = await renderVideo({
      output: values.output,
      root: values.root,
      url: values.url,
      scene: values.scene,
      scenes:
        values.scenes !== undefined
          ? values.scenes
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined,
      format,
      width: intOpt('width', values.width),
      quality,
      transparent: values.transparent,
      codec: values.codec,
      crf: numOpt('crf', values.crf),
      preset: values.preset,
      fps: intOpt('fps', values.fps),
      hold: numOpt('hold', values.hold),
      transitions: !values['no-transitions'],
      subtitles,
      chapters: values.chapters,
      audio: values.audio,
      concurrency: intOpt('concurrency', values.concurrency),
      cacheDir: values['cache-dir'],
      signal: controller.signal,
      onProgress(frames) {
        if (process.stderr.isTTY) process.stderr.write(`\r${frames} frames`);
      },
    });
    if (process.stderr.isTTY) process.stderr.write('\n');
    if (values['chapters-out']) {
      await writeFile(resolve(values['chapters-out']), formatChapters(video.chapters) + '\n');
    }
    const cacheNote = video.cached ? `, ${video.cached} cached` : '';
    console.log(
      `${video.output}: ${video.width}x${video.height} ${video.frames} frames, ${video.duration.toFixed(2)}s${cacheNote}`,
    );
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

async function runPdf(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      output: { type: 'string', short: 'o' },
      root: { type: 'string' },
      url: { type: 'string' },
      pages: { type: 'string', default: 'final' },
      scene: { type: 'string' },
      scenes: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(
      'Usage: explanim pdf --output <file.pdf> [--root dir] [--url url] [--pages final|beats] [--scene id | --scenes a,b]',
    );
    return;
  }
  if (!values.output) throw new Error('Pass --output <file.pdf>');
  if (values.pages !== 'final' && values.pages !== 'beats')
    throw new Error(`--pages must be final or beats, got "${values.pages}"`);
  const result = await renderPdf({
    output: values.output,
    root: values.root,
    url: values.url,
    pages: values.pages,
    scene: values.scene,
    scenes:
      values.scenes !== undefined
        ? values.scenes
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
  });
  console.log(`${result.output}: ${result.pages} pages (${result.width}x${result.height})`);
}

async function runTiming(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      root: { type: 'string' },
      url: { type: 'string' },
      scene: { type: 'string' },
      scenes: { type: 'string' },
      fps: { type: 'string' },
      hold: { type: 'string' },
      'no-transitions': { type: 'boolean', default: false },
      out: { type: 'string', short: 'o' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(
      'Usage: explanim timing [--root dir] [--url url] [--scene id | --scenes a,b] [--fps n] [--hold sec] [--no-transitions] [--out file.json]',
    );
    return;
  }
  const timing = await measureVideoTiming({
    root: values.root,
    url: values.url,
    scene: values.scene,
    scenes:
      values.scenes !== undefined
        ? values.scenes
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
    fps: intOpt('fps', values.fps),
    hold: numOpt('hold', values.hold),
    transitions: !values['no-transitions'],
  });
  const json = JSON.stringify(timing, null, 2) + '\n';
  if (values.out) await writeFile(resolve(values.out), json);
  else process.stdout.write(json);
}

async function runAudit(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      root: { type: 'string' },
      url: { type: 'string' },
      scene: { type: 'string' },
      json: { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log('Usage: explanim audit [--root dir] [--url url] [--scene id] [--json] [--strict]');
    return;
  }
  const report = await auditDeck({ root: values.root, url: values.url, scene: values.scene });
  console.log(values.json ? JSON.stringify(report, null, 2) : formatAudit(report));
  const issues = [...report.stops.flatMap((stop) => stop.issues), ...report.handoffs];
  const hasError = issues.some((issue) => issue.severity === 'error');
  if (hasError || (values.strict && issues.length > 0)) process.exitCode = 1;
}

async function runPreview(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      out: { type: 'string', short: 'o' },
      root: { type: 'string' },
      url: { type: 'string' },
      scene: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log('Usage: explanim preview --out <dir> [--root dir] [--url url] [--scene id]');
    return;
  }
  if (!values.out) throw new Error('Pass --out <directory>');
  const { count, index } = await renderPreviews({
    output: values.out,
    root: values.root,
    url: values.url,
    scene: values.scene,
  });
  console.log(`Wrote ${count} previews to ${index}`);
}

async function runHandoffs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      out: { type: 'string', short: 'o' },
      root: { type: 'string' },
      url: { type: 'string' },
      fps: { type: 'string' },
      width: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(
      'Usage: explanim handoffs --out <dir> [--root dir] [--url url] [--fps n] [--width px]\n\n' +
        'Requires an empty directory or an existing Explanim handoffs directory; previously\n' +
        'tracked frame files are replaced only after a successful capture.',
    );
    return;
  }
  if (!values.out) throw new Error('Pass --out <directory>');
  const records = await captureHandoffs({
    output: values.out,
    root: values.root,
    url: values.url,
    fps: intOpt('fps', values.fps),
    width: intOpt('width', values.width),
  });
  console.log(`Captured ${records.length} handoffs to ${resolve(values.out)}`);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === 'help' || command === '-h' || command === '--help') {
    process.stdout.write(HELP);
    return;
  }
  if (command === '-v' || command === '--version') {
    console.log(await packageVersion());
    return;
  }
  switch (command) {
    case 'init':
      return runInit(rest);
    case 'render':
      return runRender(rest);
    case 'pdf':
      return runPdf(rest);
    case 'timing':
      return runTiming(rest);
    case 'audit':
      return runAudit(rest);
    case 'preview':
      return runPreview(rest);
    case 'handoffs':
      return runHandoffs(rest);
    default:
      throw new Error(`Unknown command "${command}". Run "explanim --help".`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
