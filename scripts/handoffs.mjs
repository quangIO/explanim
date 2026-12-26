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

import { parseArgs } from 'node:util';
import { captureHandoffs } from '../dist/relay/render.js';

const { values } = parseArgs({
  options: {
    root: { type: 'string' },
    url: { type: 'string' },
    out: { type: 'string' },
    fps: { type: 'string' },
    width: { type: 'string' },
  },
});
if (!values.out) throw new Error('Pass --out <directory>');
const records = await captureHandoffs({
  root: values.root,
  url: values.url,
  output: values.out,
  fps: values.fps ? Number(values.fps) : undefined,
  width: values.width ? Number(values.width) : undefined,
});
for (const { from, to, decisions } of records)
  console.log(`${from}-${to}`, JSON.stringify(decisions));
const total = records.reduce((sum, r) => sum + r.frames.length, 0);
console.log(`${total} frames across ${records.length} handoffs`);
