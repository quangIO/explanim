import { execSync } from 'node:child_process';
import { chmod, rm } from 'node:fs/promises';

// The package includes all of dist. Never ship files from an earlier build.
await rm(new URL('../dist/', import.meta.url), { recursive: true, force: true });
execSync('tsc -p tsconfig.build.json', { stdio: 'inherit' });
await chmod(new URL('../dist/relay/cli.js', import.meta.url), 0o755);
await import('./assets.mjs');
