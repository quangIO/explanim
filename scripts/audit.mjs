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
import { auditDeck, formatAudit } from '../dist/relay/audit.js';

const { values } = parseArgs({
  options: {
    root: { type: 'string' },
    url: { type: 'string' },
    scene: { type: 'string' },
    json: { type: 'boolean' },
    strict: { type: 'boolean' },
  },
});
const report = await auditDeck(values);
console.log(values.json ? JSON.stringify(report, null, 2) : formatAudit(report));

const issues = [...report.stops.flatMap((stop) => stop.issues), ...report.handoffs];
if (issues.some(({ severity }) => values.strict || severity === 'error')) process.exitCode = 1;
