import { gsap } from 'gsap';
import { svgEl } from '../../src/core/dom.js';
import { ortho2D } from '../../src/core/types.js';
import { DEFAULT_STAGE_SIZE } from '../../src/core/size.js';
import { createSvgViewport, createSvgGrid, createCellRange } from '../../src/authoring/index.js';
import { createModelMotion } from '../../src/motion/index.js';

import { createWindowedMeasurementScene } from './windowedMeasurement.js';

export async function checkVisualPatterns(reduced: boolean) {
  const host = document.createElement('div');
  document.body.append(host);
  Object.assign(host.style, { position: 'relative', width: '1280px', height: '720px' });
  const svg = svgEl('svg', { width: 1280, height: 720 });
  host.append(svg);
  const a = createSvgViewport({
    mount: svg,
    bounds: { x: 20, y: 30, w: 300, h: 180 },
    clipInset: 2,
  });
  const b = createSvgViewport({ mount: svg, bounds: { x: 400, y: 30, w: 300, h: 180 } });
  const grid = createSvgGrid({
    mount: a.inside,
    bounds: a.bounds,
    vertical: { count: 4, origin: 20, step: 50 },
    horizontal: { count: 3, origin: 30, step: 60 },
  });
  const range = createCellRange({
    mount: svg,
    x: 20,
    y: 250,
    pitch: 36,
    height: 48,
    start: 1,
    count: 4,
  });
  const line = grid.vertical[0],
    outline = range.element,
    timeline = gsap.timeline({ paused: true });
  const motion = createModelMotion({
    timeline,
    reduced,
    initial: { start: 1, spacing: 50 },
    render: (s) => {
      range.update(s.start);
      grid.update({ vertical: { origin: 20 - s.start * 10, step: s.spacing } });
    },
  });
  motion.to({ start: 3, spacing: 80 }, { duration: 1 });
  const duration = timeline.duration();
  const states = [0, 0.5, 1, 0.25, 0, 1].map((progress) => {
    timeline.time(duration * progress, false);
    return {
      x: +outline.getAttribute('x')!,
      width: +outline.getAttribute('width')!,
      gridX: +line.getAttribute('x1')!,
      stable: grid.vertical[0] === line && range.element === outline,
    };
  });
  let invalid = 0;
  const count = svg.children.length;
  for (const fn of [
    () => createSvgViewport({ mount: svg, bounds: { x: 0, y: 0, w: 4, h: 4 }, clipInset: 2 }),
    () =>
      createSvgGrid({ mount: svg, bounds: a.bounds, vertical: { count: 2, origin: 0, step: 0 } }),
    () => createCellRange({ mount: svg, x: 0, y: 0, pitch: 0, height: 10, start: 0, count: 1 }),
    () => grid.update({ vertical: { origin: 0, step: NaN } }),
    () => range.update(0, 0),
  ])
    try {
      fn();
    } catch {
      invalid++;
    }
  const result = {
    states,
    invalid,
    atomic: svg.children.length === count,
    clipsDistinct: a.inside.getAttribute('clip-path') !== b.inside.getAttribute('clip-path'),
    borderLast: a.element.lastElementChild === a.outline,
    project: a.project(0.5, 1),
  };
  motion.destroy();
  timeline.kill();
  a.destroy();
  range.destroy();
  const isolated = b.element.isConnected && !line.isConnected && !outline.isConnected;
  b.destroy();
  const example = createWindowedMeasurementScene(),
    tl = gsap.timeline({ paused: true });
  await example.build({
    tl,
    reduced,
    stage: {
      size: DEFAULT_STAGE_SIZE,
      svg,
      dom: host,
      canvas: document.createElement('canvas'),
      cam: ortho2D(),
      reduced,
    },
  });
  const steps = Object.keys(tl.labels).length;
  tl.time(tl.duration(), false);
  const exampleResult = {
    steps,
    mathErrors: host.querySelectorAll('[data-mml-node="merror"]').length,
    visibleEquations: [...host.querySelectorAll<HTMLElement>('[data-math-role="main"]')].filter(
      (e) => +getComputedStyle(e.parentElement!).opacity > 0.99,
    ).length,
  };
  tl.kill();
  example.teardown?.();
  const clean = svg.children.length === 0 && host.children.length === 1;
  host.remove();
  return { ...result, isolated, exampleResult, clean };
}
