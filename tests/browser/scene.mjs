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
import { runFixture } from './harness.mjs';

await runFixture('scene', async (page) => {
  await page.waitForFunction(() => window.sceneFixture);
  const run = (name) => page.evaluate((name) => window.sceneFixture[name](), name);

  const { seen, starts } = await run('visibility');
  assert.deepEqual(
    seen,
    [
      [1, 0],
      [0, 0],
      [1, 0.4],
    ],
    'Only a first appearance hides a label, and it returns to the opacity it was drawn with',
  );
  assert.deepEqual(starts.slice(0, 2), [0.5, 0.5], 'Delay counts from `at` for every command');
  assert.ok(starts[3] > starts[2] + 0.2, 'Staggered items start one after the other');

  const placed = await run('placement');
  assert.deepEqual(placed.row, [
    [100, 100, 40, 20],
    [150, 100, 40, 20],
  ]);
  assert.deepEqual(placed.doubled, [660, 330, 80, 40], 'Placing keeps an existing scale');
  assert.deepEqual(placed.label, [800, 518], 'A label does not count toward its own anchor');
  assert.deepEqual(placed.inner, [700, 350]);
  assert.deepEqual(placed.table, [640, 360]);

  const arrows = await run('arrows');
  assert.equal(arrows.start, 10, 'An arrow leaves a dot at its rim');
  assert.equal(arrows.tip, 10.8, 'The tip stops half a stroke short of the rim');
  assert.deepEqual(arrows.followed, [789.25, 200]);
  assert.deepEqual(arrows.half, [499.25, 200], 'The head travels with the tip');
  assert.deepEqual(arrows.border, [896, 430], 'The tip clears a border at any stroke width');
  assert.deepEqual(arrows.dashes, ['5 4', null], 'A dashed arrow keeps a solid head');
  assert.equal(arrows.row, 0.8, 'An HTML row is met like any SVG shape');
  assert.deepEqual(arrows.level, { from: [180, 545], tip: [299.25, 545] });
  assert.deepEqual(arrows.sides, { from: [300, 545], tip: [180.75, 545] });
  assert.deepEqual(arrows.upright, { from: [560, 660], tip: [560, 689.25] });

  assert.deepEqual(await run('strip'), {
    before: [60, 120, 120],
    after: [90, 120, 120],
    right: 430,
    labels: ['', '', 'after'],
    unknown: 'Error: Unknown strip cell: d',
  });
  assert.deepEqual(await run('tokens'), ['1.5px', '4px']);
  assert.deepEqual(await run('plugin'), [100, 300]);
  assert.deepEqual(await run('frames'), [
    [['story-heading', 'Frame']],
    [['story-subtitle', 'Only this']],
    [
      ['story-chapter', 'One'],
      ['story-heading', 'Frame'],
      ['story-subtitle', ''],
    ],
  ]);

  const arrival = { entered: true, opacity: 1 };
  assert.deepEqual(await run('arrivals'), {
    load: arrival,
    advance: arrival,
    back: arrival,
    jump: { entered: false, opacity: 0.5 },
    reduced: { entered: false, opacity: 1 },
  });
  const { least } = await run('handoff');
  assert.ok(least > 0.3, `The stage faded to ${least} between scenes`);
  assert.deepEqual(
    await run('steady'),
    {
      least: { shared: 1, heading: 1, line: 1, panel: 1 },
      copies: 1,
      panelBehind: true,
      labelInFront: true,
      dotBehind: true,
    },
    'What both scenes show never dims, is drawn once, and keeps its place in the pile',
  );
  const { order, fill, fillOpacity } = await run('carried');
  const [panel, axis, dots, words] = order;
  assert.ok(panel < axis && axis < dots, 'A carried line stays behind the dots on it');
  assert.ok(panel < words, 'A carried panel does not cover what either scene draws on it');
  assert.ok((await run('captions')) < 0.02, 'Two captions are never legible at once');
  assert.notEqual(fill, 'none', 'A fill that only one scene has does not vanish at once');
  assert.ok(fillOpacity > 0.1 && fillOpacity < 0.3, `It fades instead, here to ${fillOpacity}`);
  const { into, back } = await run('zoom');
  assert.equal(into.duration, 1.8);
  assert.deepEqual(into.opening, [560, 100, 160, 520]);
  assert.deepEqual(back.opening, [0, 200, 1280, 320], 'Each way starts from the scene on screen');
  assert.deepEqual(into.frame, [413.7, 310.8, 452.5, 113.1], 'Halfway to 8 times is √8 times');
  assert.deepEqual(into.line, [3620.4, 'non-scaling-stroke'], 'Lines grow longer, not thicker');
  assert.deepEqual(into.place, [916.8, 333.1, 12, 12], 'A dot moves with its map, at its own size');
  assert.deepEqual(into.dots, [[640, 339.1]], 'A shared dot is drawn once, level with its map');
  assert.equal(into.words, 0, 'Words are gone before they get large');
  assert.deepEqual(into.still, into.start, 'Fixed parts and marks outside the window stay put');
  assert.equal(into.still.notes.length, 1);
  assert.deepEqual({ ...back, opening: into.opening }, into, 'Both ways pass the same middle');
});
