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

import '../../src/theme/index.css';
import { bareScene, cinemaScene, present, type SceneBuilder } from '../../src/index.js';

const at = { x: 400, y: 300, size: 28 };

/** Each scene breaks the one rule it is named after. */
const broken: Record<string, (s: SceneBuilder) => void> = {
  'text-overlap'(s) {
    s.text('One label', at);
    s.text('Another label', { ...at, x: 440 });
  },
  'struck-text'(s) {
    s.text('Crossed out', at);
    s.line(350, 292, 700, 292, { tone: 'ink' });
  },
  overflow(s) {
    s.text('Runs off the edge', { ...at, x: 1180 });
  },
  contrast(s) {
    const plate = s.rect({ x: 380, y: 260, w: 300, h: 60 }, { fill: 'accent' });
    s.text('White on yellow', { in: plate, size: 20 });
  },
  'faint-mark'(s) {
    s.line(200, 300, 900, 300, { tone: 'rule', strokeOpacity: 0.4 });
  },
  'box-clip'(s) {
    const box = s.group();
    box.element.setAttribute('data-layout-box', '12');
    const { x, y, w, h } = s.bounds(box.text('Too long for its padding', at));
    s.sendBehind(
      box.rect({ x: x - 5, y, w: w + 10, h }, { stroke: 'ink' }),
      box.element.firstChild as Element,
    );
  },
  'border-stretch'(s) {
    s.rect({ x: 100, y: 100, w: 100, h: 60 }, { stroke: 'ink' }).attr('transform', 'scale(3 1)');
  },
  'border-clearance'(s) {
    const { right } = s.bounds(s.text('Close', at).attr('data-border-clearance', 6));
    s.line(right + 3, 250, right + 3, 350, { tone: 'ink' });
  },
  'double-border'(s) {
    s.rect({ x: 100, y: 100, w: 100, h: 60 }, { stroke: 'ink' });
    s.rect({ x: 202, y: 100, w: 100, h: 60 }, { stroke: 'ink' });
  },
  misaligned(s) {
    s.text('One label', at);
    s.text('Its neighbor', { ...at, x: 560, y: 303 });
  },
  divider(s) {
    s.text('A heading', at);
    s.line(400, 316, 800, 316, { tone: 'ink' });
  },
  'font-size'(s) {
    s.text('Fine print', { ...at, size: 9 });
  },
  'raw-math'(s) {
    s.text('Δ = 42', at);
  },
  'dot-separator'(s) {
    s.text('one · two', at);
  },
  'em-dash'(s) {
    s.text('one \u2014 two', at);
  },
};

/** Near misses that a viewer has no trouble with. */
const clean = cinemaScene(
  'clean',
  {
    title: 'Nothing wrong here',
    caption: { html: 'Shift by <span class="typeset-math">Δ = 5</span>', plain: 'Shift by 5' },
    beats: { swap: {} },
  },
  (s) => {
    const axis = s.plot(
      { x: 200, y: 150, w: 400, h: 200 },
      { x: [0, 1], xAxis: { ticks: [0, 1] } },
    );
    axis.text('A label over an axis', { x: 210, y: 336 });
    s.line(700, 200, 1100, 200, { tone: 'ink' });
    s.text('A halo clears the line', { x: 800, y: 205, halo: true });
    s.line(700, 260, 1100, 260, { tone: 'ink' });
    const plate = s.rect({ x: 780, y: 240, w: 220, h: 40 });
    s.text('So does a backdrop', { in: plate });
    const badge = s.rect({ x: 780, y: 300, w: 220, h: 40 }, { fill: 'good' });
    s.text('Dark on a bright plate', { in: badge, tone: 'bg' });
    s.rect({ x: 780, y: 360, w: 220, h: 40 }, { fill: 'cool', fillOpacity: 0.08 });
    s.strip({ x: 200, y: 420, w: 300, h: 40 }, { cells: { a: { label: 'a' }, b: { label: 'b' } } });
    s.text('Δ', { x: 900, y: 440 }).attr('data-audit-ignore', 'raw-math');
    s.text('Large', { x: 200, y: 600, size: 40 });
    s.text('and small, centered on it', { x: 320, y: 593, size: 20 });
    s.path('M640,600H760V604H900', { stroke: 'ink' });

    // One label replaces another in the same place, and a box flies in from outside.
    const before = s.text('before', { x: 700, y: 440 });
    const after = s.text('after', { x: 700, y: 440 });
    const box = s.rect({ x: 1300, y: 500, w: 80, h: 40 });
    return {
      swap: () =>
        s.parallel(() => {
          s.hide(before, { duration: 0.6 });
          s.show(after, { duration: 0.6 });
          s.tween(box, { x: -400, duration: 0.6 });
        }),
    };
  },
);

await present([
  ...Object.entries(broken).map(([rule, draw]) => bareScene(rule, { title: rule }, draw)),
  cinemaScene(
    'wall-of-text',
    { title: 'Too much', caption: 'This caption keeps going well past the point. '.repeat(4) },
    () => {},
  ),
  cinemaScene(
    'reading-pace',
    {
      title: 'Too fast',
      caption: 'Nobody can read this whole sentence in half a second.',
      hold: 0.5,
    },
    () => {},
  ),
  bareScene('leaning-line', { title: 'Leaning' }, (s) => {
    s.line(400, 300, 800, 312, { tone: 'ink' });
  }),
  bareScene('dim-cover', { title: 'Dim cover' }, (s) => {
    s.text('Covered', at);
    s.circle(415, 292, 10, { fill: 'ink', fillOpacity: 0.45 });
  }),
  bareScene('still-motion', { title: 'Asleep', beats: { next: {} } }, (s) => {
    const model = s.state({ unused: 0 }, () => {});
    return { next: () => model.to({ unused: 1 }, { duration: 1.5 }) };
  }),
  bareScene('busy-motion', { title: 'Flash', beats: { next: {} } }, (s) => {
    const wash = s.rect(s.stage, { fill: 'ink' });
    return { next: () => s.show(wash, { duration: 0.3 }) };
  }),
  bareScene('from', { title: 'From' }, (s) => {
    s.rect({ x: 300, y: 300, w: 80, h: 80 }, { fill: 'good', carry: { key: 'box', retain: true } });
    s.dot([600, 340], { carry: { key: 'dot', retain: true } });
  }),
  bareScene('continuity', { title: 'To' }, (s) => {
    s.dot([600, 340], { tone: 'good', carry: { key: 'dot', retain: true } });
    s.dot([700, 340], { carry: { key: 'copy', source: 'typo' } });
  }),
  clean,
]);
