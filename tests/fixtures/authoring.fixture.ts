import { gsap } from 'gsap';
import {
  createOverlay,
  createLabel,
  createLabeledBox,
  createArrow,
  createFieldPanel,
} from '../../src/authoring/index.js';
import { addStep } from '../../src/motion/index.js';

import { svgEl } from '../../src/core/dom.js';

export function checkAuthoring() {
  const mount = document.createElement('div');
  Object.assign(mount.style, {
    position: 'relative',
    width: '480px',
    height: '400px',
    color: '#123',
    background: '#fff',
  });
  document.body.append(mount);
  const svg = svgEl('svg', { viewBox: '0 0 480 400', width: 480, height: 400 });
  mount.append(svg);
  const literal = createOverlay({ mount, x: 12, y: 14, width: 160, text: '<b>literal</b>' });
  const rich = createOverlay({ mount, x: 200, y: 14, width: 0, html: '<b>authored</b>' });
  let ambiguousRejected = false;
  try {
    createOverlay({ mount, x: 0, y: 0, text: 'text', html: 'html' });
  } catch {
    ambiguousRejected = true;
  }
  const panel = createFieldPanel({
    mount: svg,
    bounds: { x: 20, y: 80, w: 260, h: 170 },
    title: 'Weather station',
    rows: [
      { name: 'Temperature', value: '21 °C' },
      { name: 'Humidity', value: '40%' },
    ],
    layout: {
      titleY: 28,
      dividerY: 40,
      inset: 10,
      firstRowY: 75,
      rowGap: 35,
      nameX: 14,
      valueX: 170,
    },
    style: {
      root: { 'font-family': 'serif' },
      outline: { fill: 'white', stroke: '#123' },
      name: { 'font-size': 18 },
      value: { 'font-size': 18, fill: '#087' },
    },
  });
  const target = createLabeledBox({
    mount: svg,
    bounds: { x: 320, y: 100, w: 120, h: 80 },
    outline: { fill: '#eee', stroke: '#123' },
    labels: [{ x: 60, y: 45, text: 'Reading', attributes: { 'text-anchor': 'middle' } }],
  });
  const edge = createArrow({
    mount: svg,
    from: { x: 280, y: 140 },
    to: { x: 320, y: 140 },
    attributes: { stroke: '#123' },
  });
  const edgeNode = edge.element;
  const forward = edge.element.getAttribute('d');
  edge.update({ x: 320, y: 140 }, { x: 280, y: 140 });
  const reverse = edge.element.getAttribute('d');
  edge.update({ x: 3, y: 4 }, { x: 3, y: 4 });
  const collapsed = edge.element.getAttribute('d');
  const note = createLabel(svg, {
    x: 20,
    y: 290,
    text: 'literal < & >',
    attributes: { fill: '#123' },
  });
  const value = panel.rows[0].value;
  panel.element.style.opacity = '0';
  value.textContent = '22 °C';
  const geometry = {
    row: [value.getAttribute('x'), value.getAttribute('y')],
    nextRowY: panel.rows[1].value.getAttribute('y'),
    label: [target.labels[0].getAttribute('x'), target.labels[0].getAttribute('y')],
    bounds: [panel.outline.getAttribute('x'), panel.outline.getAttribute('height')],
  };
  const rendering = {
    literal: literal.textContent,
    literalChildren: literal.children.length,
    rich: rich.querySelector('b')?.textContent,
    zeroWidth: rich.style.width,
    note: note.textContent,
    ambiguousRejected,
    retained:
      value === panel.rows[0].value &&
      panel.element.style.opacity === '0' &&
      edge.element === edgeNode,
    geometry,
    forward,
    reverse,
    collapsed,
  };
  const timeline = gsap.timeline({ paused: true });
  addStep(timeline, 0, 0);
  addStep(timeline, 1);
  addStep(timeline, 2, 0.02);
  addStep(timeline, 3);
  const labels = { ...timeline.labels };
  const seekTimes = [3, 0, 2, 1, 3].map((index) => {
    timeline.seek(`step${index}`, false);
    return timeline.time();
  });
  let rejected = 0;
  for (const [index, at] of [
    [3, 0.1],
    [-1, 0],
    [4, NaN],
    [4, 0.01],
  ]) {
    try {
      addStep(timeline, index, at);
    } catch {
      rejected++;
    }
  }
  const labelsUnchanged = JSON.stringify(labels) === JSON.stringify(timeline.labels);
  timeline.kill();
  panel.destroy();
  const ownedCleanup =
    !panel.element.isConnected && target.element.isConnected && edge.element.isConnected;
  target.destroy();
  edge.destroy();
  mount.remove();
  return { ...rendering, labels, seekTimes, rejected, labelsUnchanged, ownedCleanup };
}
