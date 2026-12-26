import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, createServer, preview } from 'vite';
import { chromium } from 'playwright';

const local = { host: '127.0.0.1', port: 0 };

export async function withPage(server, run) {
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
    const errors = [];
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await run(page, server.resolvedUrls.local[0]);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

/** Serve one fixture from source, for checks that need more than its production bundle. */
export async function serveFixture(name) {
  const page = `<body><div id="app" class="explanim"></div>
<script type="module" src="/tests/fixtures/${name}.fixture.ts"></script>`;
  const server = await createServer({
    configFile: false,
    logLevel: 'error',
    server: local,
    plugins: [
      {
        name: 'fixture-page',
        configureServer(vite) {
          vite.middlewares.use('/fixture', (_req, res) => {
            res.setHeader('content-type', 'text/html');
            res.end(page);
          });
        },
      },
    ],
  });
  await server.listen();
  return server;
}

/** Fixtures share an isolated server, a real browser and production bundle checks. */
export async function runFixture(name, run) {
  const output = await mkdtemp(path.join(tmpdir(), 'explanim-'));
  const entry = `tests/fixtures/${name}.fixture.ts`;
  const config = { configFile: false, logLevel: 'error' };
  try {
    const bundle = await build({
      ...config,
      build: {
        outDir: output,
        lib: { entry: path.resolve(entry), formats: ['es'], fileName: () => 'fixture.js' },
      },
    });
    const files = [bundle].flat().flatMap((item) => item.output);
    const modules = files.flatMap((item) => Object.keys(item.modules ?? {}));
    const excluded = /\/src\/(devtools|relay|integrations)\/|\/node_modules\/(three|maplibre-gl)\//;
    assert.deepEqual(
      modules.filter((id) => excluded.test(id)),
      [],
    );
    if (name !== 'motion')
      assert.deepEqual(
        modules.filter((id) => id.includes('/@mathjax/')),
        [],
      );

    if (name === 'devtools') {
      process.env.NODE_ENV = 'development';
      await withPage(await serveFixture(name), async (page, url) => {
        await page.goto(url + 'fixture');
        await run(page);
      });
    } else {
      const styles = files
        .filter((item) => item.fileName.endsWith('.css'))
        .map((item) => `<link rel="stylesheet" href="/${item.fileName}">`)
        .join('');
      await writeFile(
        path.join(output, 'index.html'),
        `${styles}<body><script type="module" src="/fixture.js"></script>`,
      );
      const server = await preview({ ...config, build: { outDir: output }, preview: local });
      await withPage(server, async (page, url) => {
        await page.goto(url);
        await run(page);
      });
    }
    console.log(`Passed ${name}`);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}

export function previewExample() {
  return preview({ preview: local, logLevel: 'error' });
}
