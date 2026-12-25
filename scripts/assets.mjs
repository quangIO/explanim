import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// Preserve relative URLs for CSS imports, inspector styles and bundled fonts.
for (const name of await readdir('src', { recursive: true })) {
  if (!/\.(css|otf|txt)$/.test(name)) continue;
  const target = join('dist', name);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(join('src', name), target);
}
