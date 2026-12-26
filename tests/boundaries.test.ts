import { readFileSync, readdirSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = resolve('src');
const modules = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((name) =>
  name.endsWith('.ts'),
);
const edges = modules.flatMap((name) => {
  const file = resolve(source, name);
  const contents = readFileSync(file, 'utf8');
  const imports = contents.matchAll(/\b(?:from\s+|import\s*(?:\(\s*)?)['"]([^'"\s]+)['"]/g);
  return Array.from(imports, ([, specifier]) => ({
    name,
    specifier,
    target: specifier.startsWith('.')
      ? relative(source, resolve(dirname(file), specifier)).split(sep)[0]
      : null,
  }));
});

describe('module boundaries', () => {
  it('resolves every public entry to the same module in development and production', () => {
    const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
    const { paths } = JSON.parse(readFileSync('tsconfig.json', 'utf8')).compilerOptions;
    const published = Object.entries<string>(manifest.exports).map(([entry, file]) => [
      entry.replace(/^\./, manifest.name),
      [file.replace('./dist/', './src/').replace(/\.js$/, '.ts')],
    ]);
    expect(paths).toEqual(Object.fromEntries(published));
  });

  it('keeps source independent of the example, tests and parent directories', () => {
    expect(
      edges.filter(
        (e) =>
          e.target === '..' || e.specifier.startsWith('/') || e.specifier.startsWith('explanim'),
      ),
    ).toEqual([]);
  });
  it('limits the core to other core modules and GSAP', () => {
    expect(
      edges.filter(
        (e) => e.name.startsWith('core' + sep) && e.target !== 'core' && e.specifier !== 'gsap',
      ),
    ).toEqual([]);
  });
  it('isolates Node dependencies and the relay from browser modules', () => {
    expect(
      edges.filter(
        (e) =>
          !e.name.startsWith('relay' + sep) &&
          (e.specifier.startsWith('node:') || e.target === 'relay'),
      ),
    ).toEqual([]);
  });

  it('keeps devtools/audit.ts free of runtime imports', () => {
    const audit = readFileSync(resolve(source, 'devtools/audit.ts'), 'utf8');
    const runtimeImports = [...audit.matchAll(/^\s*import\s+(?!type\b)/gm)];
    expect(runtimeImports).toEqual([]);
  });
});
