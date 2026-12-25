import { gsap } from 'gsap';
import { svgEl } from '../../src/core/dom.js';
import { bindTextToBox, createCenteredLabel, createCellStrip } from '../../src/authoring/index.js';
import { copyText, createRetainedSvg } from '../../src/motion/index.js';

import type { RetainedSvgNode } from '../../src/motion/index.js';

let dispose = () => {};
export const finishTextBoxes = () => dispose();

/** Independent typography consumer. The runner also measures the screenshot's
 * red pixels, rather than trusting the layout helper's own metadata. */
export async function checkTextBoxes() {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '800px',
    height: '600px',
    zIndex: '2147483647',
    background: '#fff',
    color: '#000',
  });
  document.body.append(host);
  const svg = svgEl('svg', { width: 800, height: 600, viewBox: '0 0 800 600' });
  host.append(svg);
  const nodes: Record<string, RetainedSvgNode> = {};
  const samples = [
    ['=', 'serif', 37],
    ['aa', 'sans-serif', 27],
    ['50', 'monospace', 42],
    ['gyp', 'serif', 36],
    ['QUI=', 'sans-serif', 30],
    ['T₀', 'serif', 28],
    ['ABC', 'serif', 19],
    ['_', 'monospace', 35],
    ['Åj', 'sans-serif', 41],
  ] as const;
  for (const [i, [value, font, size]] of samples.entries()) {
    nodes['box' + i] = {
      tag: 'rect',
      attributes: {
        x: 20 + (i % 3) * 260,
        y: 20 + Math.floor(i / 3) * 100,
        width: 240,
        height: 76,
        fill: '#fff',
        stroke: '#bbb',
      },
    };
    nodes['text' + i] = {
      tag: 'text',
      text: value,
      textBox: { box: 'box' + i },
      attributes: { fill: '#ff0000', 'font-family': font, 'font-size': size, 'font-weight': 400 },
    };
  }
  const diagram = createRetainedSvg({ mount: svg, nodes });
  const measuring = document.createElement('canvas').getContext('2d')!;
  const error = (text: SVGTextElement, box: { y: number; h: number }) => {
    const s = getComputedStyle(text);
    measuring.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    measuring.textBaseline = 'alphabetic';
    const m = measuring.measureText(text.textContent ?? '');
    return (
      Number(text.getAttribute('y')) +
      (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2 -
      (box.y + box.h / 2)
    );
  };
  const label = diagram.node('text0') as SVGTextElement;
  const identity = label;
  let maxMotionError = 0;
  for (let i = 0; i <= 24; i++) {
    const p = i / 24,
      y = 20 + 90 * p,
      h = 76 - 30 * p;
    diagram.update('box0', { attributes: { x: 20 + 50 * p, y, width: 240 - 40 * p, height: h } });
    diagram.update('text0', {
      text: i % 2 ? 'gyp' : '=',
      attributes: { 'font-size': 20 + 20 * p },
    });
    maxMotionError = Math.max(maxMotionError, Math.abs(error(label, { y, h })));
  }
  diagram.update('box0', { attributes: { x: 20, y: 20, width: 240, height: 76 } });
  diagram.update('text0', { text: '=', attributes: { 'font-size': 37 } });
  let invalid = 0;
  const oldY = label.getAttribute('y');
  try {
    diagram.update('text0', { attributes: { y: 999 } });
  } catch {
    invalid++;
  }
  try {
    bindTextToBox(label, { bounds: { x: 0, y: 0, w: 1, h: 1 } });
  } catch {
    invalid++;
  }
  try {
    createRetainedSvg({
      mount: svg,
      nodes: { bad: { tag: 'text', text: 'bad', textBox: { box: 'missing' } } },
    });
  } catch {
    invalid++;
  }
  const owned = identity === diagram.node('text0') && oldY === label.getAttribute('y');

  const source = createCenteredLabel(svg, {
    bounds: { x: 20, y: 320, w: 240, h: 76 },
    text: '=',
    attributes: { fill: '#ff0000', 'font-family': 'serif', 'font-size': 24 },
  });
  const target = createCenteredLabel(svg, {
    bounds: { x: 280, y: 320, w: 240, h: 76 },
    text: 'gyp',
    attributes: { fill: '#ff0000', 'font-family': 'serif', 'font-size': 43 },
  });
  const timeline = gsap.timeline({ paused: true });
  const flight = copyText({
    timeline,
    mount: svg,
    source: source.element,
    target: target.element,
    at: 0.1,
    duration: 0.5,
    hideSourceDuringFlight: true,
  });
  timeline.time(0.10001, false);
  const uncommitted = target.element.textContent === 'gyp';
  timeline.time(0.6, false);
  const point = (text: SVGTextElement) =>
    new DOMPoint(text.x.baseVal.getItem(0).value, text.y.baseVal.getItem(0).value).matrixTransform(
      text.getScreenCTM()!,
    );
  const a = point(flight.ink),
    b = point(target.element);
  const copy = {
    uncommitted,
    value: target.element.textContent,
    landingError: Math.hypot(a.x - b.x, a.y - b.y),
    centerError: Math.abs(error(target.element, { y: 320, h: 76 })),
  };
  flight.destroy();
  timeline.kill();

  const late = createCenteredLabel(svg, {
    bounds: { x: 540, y: 320, w: 240, h: 76 },
    text: 'Ågj=',
    attributes: { fill: '#ff0000', 'font-family': 'TextBoxLate, sans-serif', 'font-size': 39 },
  });
  const beforeFont = late.element.getAttribute('y');
  const face = new FontFace(
    'TextBoxLate',
    'local("Liberation Serif"), local("DejaVu Serif"), local("Times New Roman")',
  );
  document.fonts.add(face);
  await document.fonts.load('39px TextBoxLate', 'Ågj=');
  await document.fonts.ready;
  await new Promise(requestAnimationFrame);
  const lateFont = {
    status: face.status,
    changed: beforeFont !== late.element.getAttribute('y'),
    error: Math.abs(error(late.element, { y: 320, h: 76 })),
  };

  const strip = createCellStrip({
    mount: svg,
    x: 20,
    y: 440,
    items: [{ key: 'centered', value: 'gyp' }],
    cell: { width: 240, height: 76, gap: 0 },
    style: {
      outline: { fill: '#fff', stroke: '#bbb' },
      value: { fill: '#ff0000', 'font-family': 'serif', 'font-size': 34 },
    },
  });
  strip.cell('centered').update({ value: '50' });
  const explicit = createCellStrip({
    mount: svg,
    x: 280,
    y: 440,
    items: [{ key: 'baseline', value: 'legacy baseline' }],
    cell: { width: 240, height: 76, gap: 0, valueY: 21 },
    style: { value: { fill: '#888', 'font-size': 20 } },
  });
  const raster = [
    ...samples.map((_, i) => ({ key: 'case' + i, node: diagram.node('box' + i) })),
    ...[
      { key: 'copy-source', x: 20 },
      { key: 'copy-target', x: 280 },
      { key: 'late-font', x: 540 },
    ].map((c) => ({ key: c.key, node: null, bounds: { x: c.x, y: 320, width: 240, height: 76 } })),
    { key: 'strip-default', node: strip.cell('centered').outline },
  ].map((c) => ({
    key: c.key,
    bounds: c.node
      ? {
          x: c.node.getBoundingClientRect().x,
          y: c.node.getBoundingClientRect().y,
          width: c.node.getBoundingClientRect().width,
          height: c.node.getBoundingClientRect().height,
        }
      : c.bounds!,
  }));
  dispose = () => {
    diagram.destroy();
    source.destroy();
    target.destroy();
    late.destroy();
    strip.destroy();
    explicit.destroy();
    document.fonts.delete(face);
    host.remove();
    dispose = () => {};
  };
  return {
    maxMotionError,
    invalid,
    owned,
    copy,
    lateFont,
    explicitBaseline: explicit.cell('baseline').value.getAttribute('y'),
    raster,
  };
}
