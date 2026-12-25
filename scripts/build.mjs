import { execSync } from 'node:child_process';
import { rm } from 'node:fs/promises';

// The package includes all of dist. Never ship files from an earlier build.
await rm(new URL('../dist/', import.meta.url), { recursive: true, force: true });
execSync('tsc -p tsconfig.build.json', { stdio: 'inherit' });
await import('./assets.mjs');
