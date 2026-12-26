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

import assert from 'node:assert/strict';
import { auditDeck, formatAudit } from '../../dist/relay/audit.js';
import { serveFixture } from './harness.mjs';

const server = await serveFixture('audit');
try {
  const url = `${server.resolvedUrls.local[0]}fixture`;
  const { stops, handoffs } = await auditDeck({ url });
  const found = Object.fromEntries(
    stops.map(({ scene, beat, issues }) => [`${scene}/${beat}`, issues.map(({ rule }) => rule)]),
  );
  for (const rule of [
    'text-overlap',
    'struck-text',
    'overflow',
    'contrast',
    'faint-mark',
    'box-clip',
    'border-stretch',
    'border-clearance',
    'double-border',
    'misaligned',
    'divider',
    'font-size',
    'raw-math',
    'dot-separator',
    'em-dash',
    'wall-of-text',
    'reading-pace',
  ])
    assert.deepEqual(found[`${rule}/start`], [rule]);
  assert.deepEqual(found['leaning-line/start'], ['misaligned']);
  assert.deepEqual(found['dim-cover/start'], ['struck-text']);
  assert.deepEqual(found['still-motion/next'], ['still-motion']);
  assert.deepEqual(found['busy-motion/next'], ['busy-motion']);
  assert.deepEqual([found['clean/start'], found['clean/swap']], [[], []]);
  assert.deepEqual(
    handoffs.map(({ message }) => message),
    [
      'from to continuity: "copy" found no "typo" to continue',
      'from to continuity: "dot" is retained but its paint changed',
    ],
  );

  const one = await auditDeck({ url, scene: 'overflow' });
  assert.deepEqual(formatAudit(one).split('\n').slice(0, 3), [
    'overflow/start',
    '  error  overflow          "Runs off the edge" leaves the stage',
    '1 stops: 1 errors, 0 warnings',
  ]);
  console.log('Passed audit');
} finally {
  await server.close();
}
