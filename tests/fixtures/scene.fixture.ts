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

import { gsap } from 'gsap';
import { MorphSVGPlugin } from 'gsap/MorphSVGPlugin';
import '../../src/theme/index.css';
import { Stage } from '../../src/core/index.js';
import {
  bareScene,
  captureScene,
  cinemaScene,
  Deck,
  playSceneTransition,
  type SceneBuilder,
  type SceneMoves,
  type SceneTransition,
  type StorySlide,
  type Tone,
} from '../../src/index.js';

const mount = document.createElement('div');
Object.assign(mount.style, { position: 'relative', width: '1280px', height: '720px' });
document.body.append(mount);

const round = (value: number) => +value.toFixed(1);
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
/** Opacity through every ancestor, zero when hidden. */
function alpha(element: Element): number {
  let value = getComputedStyle(element).visibility === 'visible' ? 1 : 0;
  for (let node: Element | null = element; node; node = node.parentElement)
    value *= Number(getComputedStyle(node).opacity);
  return value;
}

/** Build a scene on a paused clock and read it, optionally at one of its stops. */
async function open<Beat extends string, T>(
  scene: StorySlide<Beat>,
  read: (at: (stop: Beat | 'start') => void) => T,
): Promise<T> {
  const stage = new Stage(mount);
  const tl = gsap.timeline({ paused: true });
  await scene.build({ tl, stage: stage.ctx(), reduced: false });
  const result = read((stop) => tl.time(tl.labels[`step${scene.beatNames.indexOf(stop)}`], false));
  tl.kill();
  scene.teardown?.();
  stage.destroy();
  return result;
}
/** Read a still scene straight from its builder. */
async function still<T>(read: (s: SceneBuilder) => T): Promise<T> {
  let result!: T;
  const scene = bareScene('still', { title: 'Still' }, (s) => void (result = read(s)));
  await open(scene, () => {});
  return result;
}

async function visibility() {
  let label!: Element;
  let faint!: Element;
  const starts: number[] = [];
  const scene = bareScene(
    'visibility',
    { title: 'Visibility', beats: { off: {}, on: {}, timed: {} } },
    (s) => {
      const first = s.text('Here from the start', { x: 400, y: 300 });
      const later = s.text('Arrives later, faintly', { x: 400, y: 360, opacity: 0.4 });
      const model = s.state({ value: 0 }, () => {});
      [label, faint] = [first.element, later.element];
      return {
        off: () => s.hide(first),
        on: () => s.show([first, later]),
        timed() {
          const { tl } = s.ctx;
          const count = tl.getChildren().length;
          const at = tl.duration() + 1;
          s.fade(first, 0.5, { at, delay: 0.5, duration: 0.2 });
          model.to({ value: 1 }, { at, delay: 0.5, duration: 0.2 });
          s.stagger(0.25, [first, later], (item) => s.fade(item, 1, { at: undefined }));
          for (const child of tl.getChildren().slice(count))
            starts.push(round(child.startTime() - at));
        },
      };
    },
  );
  const seen = await open(scene, (at) =>
    (['start', 'off', 'on'] as const).map((stop) => {
      at(stop);
      return [alpha(label), alpha(faint)].map(round);
    }),
  );
  return { seen, starts };
}

const placement = () =>
  still((s) => {
    const at = (target: Parameters<SceneBuilder['bounds']>[0]) => {
      const { x, y, w, h } = s.bounds(target);
      return [x, y, w, h].map(round);
    };
    const moved = s.rect({ x: 0, y: 0, w: 40, h: 20 }).at(300, 200);
    const plain = s.rect({ x: 7, y: 9, w: 40, h: 20 });
    s.row([moved, plain], { x: 100, y: 100, gap: 10 });

    const doubled = s.group();
    doubled.rect({ x: 0, y: 0, w: 40, h: 20 });
    doubled.attr('transform', 'scale(2)');
    s.place(doubled, { in: { x: 600, y: 300, w: 200, h: 100 } });

    // The label joins the group it annotates, so that both fade together.
    const pair = s.group();
    pair.rect({ x: 700, y: 500, w: 200, h: 10 });
    const label = pair.text('both', { below: pair, gap: 8 });

    const inner = doubled.text('x2', { in: doubled, size: 8 });
    const table = s.table({ x: 0, y: 0, w: 300, h: 0 }, { rows: [{ cells: ['a', 'b'] }] });
    s.place(table, { in: s.stage });
    return {
      row: [at(moved), at(plain)],
      doubled: at(doubled),
      label: [round(s.bounds(label).cx), round(s.bounds(label).top)],
      inner: [s.bounds(inner).cx, s.bounds(inner).cy].map(round),
      table: [s.bounds(table).cx, s.bounds(table).cy].map(round),
    };
  });

/** Where the shaft starts and where the head's tip ends up. */
function ends({ element }: { element: SVGGElement }) {
  const points = Array.from(element.children, (path) =>
    path
      .getAttribute('d')!
      .slice(1)
      .split('L')
      .map((point) => point.split(',').map(Number)),
  );
  return { from: points[0][0], tip: points[1][1] };
}

const arrows = () =>
  still((s) => {
    const away = ([x, y]: number[], cx: number, cy: number) => round(Math.hypot(x - cx, y - cy));
    const from = s.dot([200, 200], { r: 10, above: 'a label far wider than its dot' });
    const to = s.dot([500, 600], { r: 10, below: ['another wide label', 'and a second line'] });
    const between = s.arrow(from, to);
    const { from: start, tip } = ends(between);
    to.at(800, 200);
    between.update();
    const followed = ends(between).tip;
    between.progress(0.5);
    const half = ends(between).tip;

    const group = s.group();
    group.rect({ x: 900, y: 400, w: 100, h: 60 });
    const table = s.table(
      { x: 900, y: 550, w: 300, h: 0 },
      { rows: [{ cells: ['a'] }, { id: 'b', cells: ['b'] }] },
    );
    const row = s.bounds(table.row('b'));
    document.documentElement.style.setProperty('--stroke-strong', '8');
    const thick = s.arrow({ x: 700, y: 430 }, group, { strokeWidth: 'strong', dashed: true });
    document.documentElement.style.removeProperty('--stroke-strong');
    const cell = s.arrow({ x: 700, y: row.cy }, table.row('b'));

    // Neither pair shares a center, but each overlaps enough for a straight arrow.
    const low = s.rect({ x: 100, y: 500, w: 80, h: 60 });
    const high = s.rect({ x: 300, y: 530, w: 80, h: 100 });
    const wide = s.rect({ x: 500, y: 640, w: 300, h: 20 });
    return {
      level: ends(s.arrow(low, high)),
      sides: ends(s.arrow(high, low, { fromSide: 'left', toSide: 'right' })),
      upright: ends(s.arrow(wide, s.dot([560, 700], { r: 10 }))),
      start: away(start, 200, 200),
      tip: away(tip, 500, 600),
      followed,
      half,
      border: ends(thick).tip,
      dashes: Array.from(thick.element.children, (path) => path.getAttribute('stroke-dasharray')),
      row: round(row.left - ends(cell).tip[0]),
    };
  });

const strip = () =>
  still((s) => {
    const cells = s.strip(
      { x: 100, y: 100, w: 300, h: 40 },
      { cells: { a: {}, b: { width: 120 }, c: { grow: 2, label: 'before' } } },
    );
    const widths = () => (['a', 'b', 'c'] as const).map((key) => cells.cell(key)).map((c) => c.w);
    const before = widths();
    cells.update({ a: { width: 90 }, c: { label: 'after' } });
    let unknown = '';
    try {
      cells.update({ d: {} } as {});
    } catch (error) {
      unknown = String(error);
    }
    return {
      before,
      after: widths(),
      right: cells.cell('c').right,
      labels: Array.from(cells.element.querySelectorAll('text'), (text) => text.textContent),
      unknown,
    };
  });

const tokens = () =>
  still((s) => {
    const { element } = s.line(0, 0, 100, 0, { strokeWidth: 'base' });
    const painted = () => getComputedStyle(element).strokeWidth;
    const before = painted();
    document.documentElement.style.setProperty('--stroke-base', '4');
    const after = painted();
    document.documentElement.style.removeProperty('--stroke-base');
    return [before, after];
  });

/** The recipe in the docs: any GSAP plugin runs on the scene's clock. */
async function plugin() {
  gsap.registerPlugin(MorphSVGPlugin);
  let path!: SVGPathElement;
  const scene = bareScene('plugin', { title: 'Plugin', beats: { turn: {} } }, (s) => {
    const line = s.path('M100,100L300,100');
    path = line.element;
    return { turn: () => s.tween(line, { morphSVG: 'M100,100L100,300', duration: 1 }) };
  });
  return open(scene, (at) => {
    at('turn');
    const end = path.getPointAtLength(path.getTotalLength());
    return [end.x, end.y].map(round);
  });
}

/** What a frame mounts when a scene leaves some of it out. */
async function frames() {
  const roles = (options: Partial<Parameters<typeof cinemaScene>[1]>) =>
    open(
      cinemaScene('frame', { title: 'Frame', ...options }, () => {}),
      () =>
        Array.from(
          mount.querySelectorAll('.story-chapter,.story-heading,.story-subtitle'),
          (el) => [el.className, el.textContent],
        ),
    );
  return [
    await roles({}),
    await roles({ heading: false, caption: 'Only this' }),
    await roles({ chapter: 'One', beats: { next: { caption: 'Later' } } as never }),
  ];
}

const options = {
  navigation: false,
  buttons: false,
  syncHash: false,
  globalProgress: false,
} as const;
const labelled = (id: string, moves: (s: SceneBuilder, label: Element) => SceneMoves<'next'>) =>
  cinemaScene(id, { title: id, caption: id, beats: { next: {} } }, (s) => {
    const label = s.rect({ x: 300, y: 200, w: 400, h: 200 }, { fill: 'ink' }).attr('data-box', id);
    return moves(s, label.element);
  });

/** A scene's `start` move plays on a fresh load and on every arrival, not only in the video. */
async function arrivals() {
  const make = (id: string) =>
    labelled(id, (s, label) => ({
      start: () => s.show(label, { duration: 0.25 }),
      next: () => s.fade(label, 0.5, { duration: 0.1 }),
    }));
  async function watch(deck: Deck, move: () => Promise<unknown>) {
    let entered = false;
    const done = move();
    do {
      const box = deck.surfaces.svg.querySelector('[data-box]');
      const opacity = box ? Number(getComputedStyle(box).opacity) : 0;
      if (deck.surfaces.svg.style.opacity !== '0' && opacity > 0.05 && opacity < 0.95)
        entered = true;
      await frame();
    } while (!deck.settled);
    await done;
    const box = deck.surfaces.svg.querySelector('[data-box]')!;
    return { entered, opacity: round(Number(getComputedStyle(box).opacity)) };
  }
  const deck = new Deck(mount, [make('one'), make('two')], { ...options, reduced: false });
  const load = await watch(deck, () => deck.start());
  const advance = await watch(deck, () => deck.goTo(1));
  const back = await watch(deck, () => deck.goTo(0));
  const jump = await watch(deck, () => deck.goTo(1, 1));
  deck.destroy();
  const calm = new Deck(mount, [make('one'), make('two')], { ...options, reduced: true });
  await calm.start();
  const reduced = await watch(calm, () => calm.goTo(1));
  calm.destroy();
  return { load, advance, back, jump, reduced };
}

/** Hold the handoff between two scenes still, to look at any part of it. */
async function between<Beat extends string, T>(
  scenes: readonly StorySlide<Beat>[],
  look: (transition: SceneTransition) => T,
): Promise<T> {
  const build = async (scene: StorySlide<Beat>) => {
    const stage = new Stage(mount);
    const tl = gsap.timeline({ paused: true });
    await scene.build({ tl, stage: stage.ctx(), reduced: false });
    return { stage, close: () => (tl.kill(), scene.teardown?.(), stage.destroy()) };
  };
  const first = await build(scenes[0]);
  const board = captureScene(first.stage.svg, first.stage.dom);
  first.close();
  const second = await build(scenes[1]);
  const transition = playSceneTransition(board, second.stage.svg, second.stage.dom, mount);
  const seen = look(transition);
  transition.finish();
  second.close();
  return seen;
}

/** Between two scenes that share nothing, something always stays on screen. */
const handoff = () =>
  between(
    ['one', 'two'].map((id) => labelled(id, () => ({}))),
    (transition) => {
      let least = 1;
      for (let i = 0; i <= 40; i++) {
        transition.sample(i / 40);
        least = Math.min(
          least,
          Math.max(...Array.from(document.querySelectorAll('[data-box]'), (box) => alpha(box))),
        );
      }
      return { least };
    },
  );

/** What two scenes share stays lit and in one copy while the rest changes. A panel that they share
 * stays behind its changing contents, and a label in front of a changing panel. A dot that something
 * else covers in one scene does not jump in front of it. */
const steady = () => {
  const make = (id: string, y: number, fill: Tone) =>
    cinemaScene(id, { title: 'Shared heading', caption: id }, (s) => {
      s.line(200, 300, 800, 300);
      s.rect({ x: 200, y: 340, w: 300, h: 200 }, { fill: 'surface' }).attr('data-kept', '');
      s.text(id, { x: 220, y });
      s.rect({ x: 600, y: 340, w: 300, h: 200 }, { fill });
      s.text('shared', { x: 620, y: 400 });
      s.circle(1000, 400, 8, { fill: 'ink' }).attr('data-dot', '');
      if (id === 'one') s.circle(1000, 400, 8, { fill: 'good' });
    });
  return between([make('one', 400, 'cool'), make('two', 450, 'good')], (transition) => {
    const portal = document.querySelector('.scene-transition')!;
    const layers = Array.from(portal.children);
    const lit = (selector: string, text = '') =>
      Array.from(portal.querySelectorAll(selector)).filter((el) => el.textContent === text);
    const least = { shared: 1, heading: 1, line: 1, panel: 1 };
    let copies = 0;
    for (let i = 0; i <= 20; i++) {
      transition.sample(i / 20.001);
      const brightest = (elements: Element[]) => Math.max(...elements.map(alpha));
      const shared = lit('text', 'shared');
      copies = Math.max(copies, shared.filter((el) => alpha(el) > 0).length);
      least.shared = Math.min(least.shared, brightest(shared));
      least.heading = Math.min(least.heading, brightest(lit('.story-heading', 'Shared heading')));
      least.line = Math.min(least.line, brightest(lit('line')));
      least.panel = Math.min(least.panel, brightest(lit('[data-kept]')));
    }
    const layerOf = (elements: Element[]) =>
      layers.findIndex((layer) => elements.some((el) => alpha(el) > 0.9 && layer.contains(el)));
    const contexts = layers.flatMap((layer, i) =>
      layer.matches('[data-copy-context]') ? [i] : [],
    );
    return {
      least,
      copies,
      panelBehind: layerOf(lit('[data-kept]')) < Math.min(...contexts),
      labelInFront: layerOf(lit('text', 'shared')) > Math.max(...contexts),
      dotBehind: layerOf(lit('[data-dot]')) < Math.min(...contexts),
    };
  });
};

/** Halfway through, a carried axis with dots on it and a panel with a label that loses its fill. */
const carried = () => {
  const make = (id: string, y: number, filled: boolean) =>
    bareScene(id, { title: id }, (s) => {
      s.line(200, y, 800, y, { carry: { key: 'axis', morph: true } });
      s.dot([400, y]);
      s.rect(
        { x: 900, y: 200, w: 100, h: 100 },
        {
          fill: filled ? 'good' : 'none',
          fillOpacity: filled ? 0.4 : 1,
          stroke: 'good',
          carry: 'panel',
        },
      );
      s.text(id, { x: 920, y: 260 });
    });
  return between([make('one', 300, true), make('two', 400, false)], (transition) => {
    transition.sample(0.5);
    const layers = Array.from(document.querySelector('.scene-transition')!.children);
    const [axis, panel] = ['axis', 'panel'].map(
      (key) => document.querySelector(`[data-continuity-geometry="${key}"]`)!,
    );
    const { fill, fillOpacity } = getComputedStyle(panel);
    const order = [panel, axis, 'circle', 'text'].map((part) =>
      layers.findIndex((layer) =>
        typeof part === 'string' ? layer.querySelector(part) : layer.contains(part),
      ),
    );
    return { order, fill, fillOpacity };
  });
};

/** Whether the caption of either scene can be read at each moment of a handoff. */
const captions = () =>
  between(
    ['one', 'two'].map((id) => cinemaScene(id, { title: id, caption: `Scene ${id}` }, () => ({}))),
    (transition) => {
      const both: number[] = [];
      for (let i = 0; i <= 20; i++) {
        transition.sample(i / 20.001);
        const shown = Array.from(
          document.querySelectorAll('.scene-transition .story-subtitle'),
          alpha,
        );
        both.push(Math.min(...shown.sort((a, b) => b - a).slice(0, 2)));
      }
      return Math.max(...both);
    },
  );

/** Halfway through a window that opens into the next scene, on the way in and on the way out. */
async function zoom() {
  const frame = { fill: 'surface', carry: { key: 'window', zoom: true } } as const;
  const shared = { r: 6, carry: { key: 'dot', retain: true } } as const;
  const note = { x: 60, y: 120, carry: 'note' } as const;
  const map = bareScene('map', { title: 'Map' }, (s) => {
    s.rect({ x: 560, y: 100, w: 160, h: 520 }, frame);
    s.line(0, 360, 1280, 360, { strokeWidth: 2 });
    s.dot([640, 360], shared);
    s.dot([740, 360], { r: 6, above: 'place' });
    s.group({ fixed: true }).text('legend', { x: 60, y: 60 });
    s.text('note', note);
  });
  const inside = bareScene('inside', { title: 'Inside' }, (s) => {
    s.rect({ x: 0, y: 200, w: 1280, h: 320 }, frame);
    s.dot([640, 280], shared);
    s.text('note', note);
  });
  const look = (transition: SceneTransition) => {
    const portal = document.querySelector('.scene-transition')!;
    const origin = mount.getBoundingClientRect();
    const bounds = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x - origin.x, y - origin.y, width, height].map(round);
    };
    const center = (element: Element) => {
      const [x, y, width, height] = bounds(element);
      return [x + width / 2, y + height / 2].map(round);
    };
    /** Centers of the copies in which something carried is drawn. */
    const drawn = (key: string) =>
      Array.from(portal.querySelectorAll(`[data-continuity="${key}"]`))
        .filter((copy) => alpha(copy))
        .map(center);
    const [place, legend] = ['place', 'legend'].map(
      (word) =>
        Array.from(portal.querySelectorAll('text')).find((text) => text.textContent === word)!,
    );
    const line = portal.querySelector('line')!;
    const outline = portal.querySelector('[data-continuity-geometry="window"]')!;
    transition.sample(0);
    const opening = bounds(outline);
    const start = { legend: bounds(legend), notes: drawn('note') };
    transition.sample(0.5);
    return {
      duration: round(transition.duration),
      opening,
      frame: bounds(outline),
      line: [bounds(line)[2], getComputedStyle(line).vectorEffect],
      place: bounds(place.parentElement!.querySelector('circle')!),
      dots: drawn('dot'),
      words: alpha(place),
      start,
      still: { legend: bounds(legend), notes: drawn('note') },
    };
  };
  return { into: await between([map, inside], look), back: await between([inside, map], look) };
}

Object.assign(window, {
  sceneFixture: {
    visibility,
    placement,
    arrows,
    strip,
    tokens,
    plugin,
    frames,
    arrivals,
    handoff,
    steady,
    carried,
    captions,
    zoom,
  },
});
