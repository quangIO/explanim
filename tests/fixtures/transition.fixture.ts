import { gsap } from 'gsap';
import { svgEl } from '../../src/core/dom.js';
import { carry, captureScene, playSceneTransition } from '../../src/motion/index.js';

import { svgPaintSignature } from '../../src/core/transition/svgPaint.js';
import { visualClone, localizeIds } from '../../src/core/visualSnapshot.js';

/** Matching SVG paint stays opaque without a per-scene retain assertion. */
export async function checkAutomaticSvgRetention() {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:20px;top:20px;width:700px;height:240px';
  const svg = svgEl('svg', { width: 700, height: 240, viewBox: '0 0 700 240' });
  const dom = document.createElement('div');
  dom.style.cssText = 'width:700px;height:240px';
  host.append(svg, dom);
  document.body.append(host);
  const draw = (next: boolean) => {
    const root = carry(
      svgEl('g', { transform: `translate(${next ? 330 : 20} 50)` }),
      'automatic-svg',
    );
    const id = next ? 'auto-clip-next' : 'auto-clip-previous';
    const defs = svgEl('defs');
    const clip = svgEl('clipPath', { id, clipPathUnits: 'userSpaceOnUse' });
    const bounds = svgEl('rect', { width: 180, height: 80 });
    clip.append(bounds);
    defs.append(clip);
    root.append(defs);
    const inside = svgEl('g', { 'clip-path': `url(#${id})`, opacity: next ? 0 : 1 });
    // A revealed group and an initially visible group paint identically.
    if (next) inside.style.opacity = '1';
    const shape = svgEl('circle', { cx: 60, cy: 40, r: 20, fill: 'blue', 'data-auto-shape': '' });
    if (next) {
      shape.setAttribute('fill', 'red');
      shape.style.fill = 'blue';
    }
    inside.append(shape);
    root.append(inside);
    root.append(svgEl('rect', { width: 180, height: 80, fill: 'none', stroke: 'black' }));
    if (next) {
      const hidden = svgEl('g', { opacity: 0 });
      const label = svgEl('text', { x: 0, y: 20 });
      label.textContent = 'future';
      hidden.append(label);
      root.append(hidden);
    }
    svg.append(root);
    return { root, bounds, shape };
  };
  const original = draw(false),
    paint = svgPaintSignature(original.root);
  const snapshot = captureScene(svg, dom);
  svg.replaceChildren();
  const next = draw(true),
    same = svgPaintSignature(next.root);
  next.bounds.setAttribute('width', '130');
  const changedClip = svgPaintSignature(next.root);
  next.bounds.setAttribute('width', '180');
  next.shape.style.fill = 'red';
  const changedColor = svgPaintSignature(next.root);
  next.shape.style.fill = 'blue';
  const outer = svgEl('g', { 'clip-path': 'url(#auto-clip-next)' });
  svg.append(outer);
  outer.append(next.root);
  const outerClipRejected = svgPaintSignature(next.root) === undefined;
  svg.append(next.root);
  outer.remove();
  let minimum = 1,
    samples = 0;
  const sample = () => {
    const alpha = [...document.querySelectorAll('[data-auto-shape]')].map((shape) => {
      let value = 1;
      for (let node: Element | null = shape; node; node = node.parentElement) {
        const css = getComputedStyle(node);
        if (css.display === 'none' || css.visibility === 'hidden') return 0;
        value *= Number(css.opacity);
      }
      return value;
    });
    minimum = Math.min(minimum, Math.max(0, ...alpha));
    samples++;
  };
  const transition = playSceneTransition(snapshot, svg, dom, host);
  const automatic = !!document.querySelector(
    '[data-continuity-copy="automatic-svg"][data-continuity-paint="identical"]',
  );
  gsap.ticker.add(sample);
  sample();
  await transition.finished;
  sample();
  gsap.ticker.remove(sample);

  // Same outer box and label do not establish identical internal geometry.
  carry(next.root, 'automatic-svg', { retain: true });
  const assertedSnapshot = captureScene(svg, dom);
  next.shape.setAttribute('cx', '90');
  const decisions: { mode: string; reason: string }[] = [];
  const changed = playSceneTransition(assertedSnapshot, svg, dom, host, 1, (d) =>
    decisions.push(d),
  );
  const rejected = !!document.querySelector(
    '[data-continuity-copy="automatic-svg"][data-continuity-rejected="changed-svg-paint"]',
  );
  await changed.finished;
  host.remove();
  return {
    available: paint !== undefined,
    same: paint === same,
    changedClip: paint !== changedClip,
    changedColor: paint !== changedColor,
    outerClipRejected,
    automatic,
    minimum,
    samples,
    rejected,
    rejectedDecision: decisions.some(
      (d) => d.mode === 'crossfade' && d.reason === 'Retained SVG paint changed',
    ),
  };
}

/** Isolated HTML ink keeps inline geometry without copying unrelated panels. */
export function checkSnapshotIsolation() {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:20px;top:20px;width:700px;height:300px';
  const svg = svgEl('svg', { width: 700, height: 300 }),
    dom = document.createElement('div');
  dom.style.cssText = 'position:absolute;inset:0;width:700px;height:300px';
  host.append(svg, dom);
  document.body.append(host);
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:absolute;left:80px;top:50px;width:300px;height:60px;font:20px sans-serif';
  const prefix = document.createElement('span');
  prefix.textContent = 'preceding inline text ';
  const ink = carry(document.createElement('span'), 'isolated-inline');
  ink.textContent = 'value';
  panel.append(prefix, ink);
  dom.append(panel);
  const unrelated = document.createElement('div');
  unrelated.dataset.unrelatedPanel = 'true';
  unrelated.style.cssText = 'position:absolute;top:150px';
  unrelated.innerHTML = '<span>unrelated glyphs</span>'.repeat(1000);
  dom.append(unrelated);
  const original = ink.getBoundingClientRect(),
    snapshot = captureScene(svg, dom),
    copy = snapshot.anchors.get('isolated-inline')!.element;
  document.body.append(copy);
  const landed = copy.querySelector('[data-continuity="isolated-inline"]')!.getBoundingClientRect();
  const error = Math.max(
    ...(['x', 'y', 'width', 'height'] as const).map((k) => Math.abs(original[k] - landed[k])),
  );
  const copiedUnrelated = !!copy.querySelector('[data-unrelated-panel]');
  copy.remove();
  host.remove();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  canvas.getContext('2d')!.fillStyle = 'red';
  canvas.getContext('2d')!.fillRect(0, 0, 2, 2);
  const pixel = [...visualClone(canvas).getContext('2d')!.getImageData(0, 0, 1, 1).data];
  const refs = svgEl('svg');
  refs.innerHTML =
    '<defs><clipPath id="test-clip"><rect width="10" height="10"/></clipPath></defs><rect clip-path="url(#test-clip)"/><a href="#test-clip" tabindex="0" autofocus=""/>';
  localizeIds(refs);
  const id = refs.querySelector('clipPath')!.id;
  return {
    error,
    copiedUnrelated,
    pixel,
    localized:
      id !== 'test-clip' &&
      refs.querySelector('rect[clip-path]')!.getAttribute('clip-path') === `url(#${id})` &&
      refs.querySelector('a')!.getAttribute('href') === `#${id}`,
    inert:
      refs.querySelector('a')!.getAttribute('tabindex') === '-1' &&
      !refs.querySelector('a')!.hasAttribute('autofocus'),
  };
}

/** A changed outline is not unchanged paint, even when its parent CTM agrees. */
export async function checkRetainedResize() {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:20px;top:20px;width:700px;height:240px';
  const svg = svgEl('svg', { width: 700, height: 240, viewBox: '0 0 700 240' }),
    dom = document.createElement('div');
  dom.style.cssText = 'width:700px;height:240px';
  host.append(svg, dom);
  document.body.append(host);
  const draw = (x: number, width: number) => {
    const group = carry(svgEl('g', { transform: `translate(${x} 50)` }), 'fixture-resize', {
      retain: true,
    });
    group.append(
      svgEl('rect', {
        width,
        height: 80,
        fill: 'none',
        stroke: 'black',
        'data-resize-outline': '',
      }),
    );
    svg.append(group);
  };
  draw(20, 180);
  const snapshot = captureScene(svg, dom);
  svg.replaceChildren();
  draw(330, 240);
  const widths: number[] = [];
  const sample = () => {
    let alpha = -1,
      width = 0;
    for (const rect of document.querySelectorAll('[data-resize-outline]')) {
      let value = 1;
      for (let p: Element | null = rect; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        value *= Number(s.opacity);
        if (s.visibility === 'hidden' || s.display === 'none') value = 0;
      }
      if (value > alpha) {
        alpha = value;
        width = rect.getBoundingClientRect().width;
      }
    }
    widths.push(width);
  };
  const transition = playSceneTransition(snapshot, svg, dom, host);
  gsap.ticker.add(sample);
  sample();
  await transition.finished;
  sample();
  gsap.ticker.remove(sample);
  host.remove();
  return widths;
}

/** An arrow follows each box's own delay and keeps a rigid, attached head. */
export async function checkDelayedConnector() {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:20px;top:20px;width:700px;height:400px';
  const svg = svgEl('svg', { width: 700, height: 400, viewBox: '0 0 700 400' }),
    dom = document.createElement('div');
  dom.style.cssText = 'width:700px;height:400px';
  host.append(svg, dom);
  document.body.append(host);
  const draw = (next: boolean) => {
    const boxes = next
      ? [
          [100, 40, 160, 100],
          [420, 230, 190, 110],
        ]
      : [
          [30, 90, 130, 80],
          [400, 90, 150, 80],
        ];
    boxes.forEach(([x, y, width, height], i) =>
      svg.append(
        carry(
          svgEl('rect', { x, y, width, height, fill: 'white', stroke: 'black' }),
          `fixture-box-${i}`,
          { delay: i ? 0.6 : 0.4 },
        ),
      ),
    );
    const a = next
      ? { x: 180, y: 140, anchor: 'fixture-box-0' }
      : { x: 160, y: 130, anchor: 'fixture-box-0' };
    const b = next
      ? { x: 515, y: 230, anchor: 'fixture-box-1' }
      : { x: 400, y: 130, anchor: 'fixture-box-1' };
    const angle = Math.atan2(b.y - a.y, b.x - a.x),
      head = 9;
    const path = svgEl('path', {
      d: `M${a.x},${a.y} L${b.x},${b.y} M${b.x - head * Math.cos(angle - 0.5)},${b.y - head * Math.sin(angle - 0.5)} L${b.x},${b.y} L${b.x - head * Math.cos(angle + 0.5)},${b.y - head * Math.sin(angle + 0.5)}`,
      fill: 'none',
      stroke: 'black',
      'stroke-width': 2,
    });
    svg.append(carry(path, 'fixture-connector', { delay: 0.2, connector: { from: a, to: b } }));
  };
  draw(false);
  const initial = svg.querySelector('rect')!.getBoundingClientRect().x;
  const snapshot = captureScene(svg, dom);
  svg.replaceChildren();
  draw(true);
  const samples: { elapsed: number; shift: number; error: number }[] = [];
  const border = (point: string, rect: Element) => {
    const [x, y] = point.split(',').map(Number),
      b = rect.getBoundingClientRect();
    return Math.max(
      0,
      b.left - x,
      x - b.right,
      b.top - y,
      y - b.bottom,
      Math.min(
        Math.abs(x - b.left),
        Math.abs(x - b.right),
        Math.abs(y - b.top),
        Math.abs(y - b.bottom),
      ),
    );
  };
  const transition = playSceneTransition(snapshot, svg, dom, host),
    start = performance.now();
  const sample = () => {
    const portal = document.querySelector('.scene-transition'),
      a = portal?.querySelector('[data-continuity-geometry="fixture-box-0"]'),
      b = portal?.querySelector('[data-continuity-geometry="fixture-box-1"]'),
      path = portal?.querySelector<SVGPathElement>(
        '[data-continuity-geometry="fixture-connector"]',
      );
    if (a && b && path)
      samples.push({
        elapsed: (performance.now() - start) / 1000,
        shift: a.getBoundingClientRect().x - initial,
        error: Math.max(
          border(path.dataset.connectorFrom!, a),
          border(path.dataset.connectorTo!, b),
        ),
      });
  };
  gsap.ticker.add(sample);
  sample();
  await transition.finished;
  gsap.ticker.remove(sample);
  host.remove();
  return samples;
}

/** Independent consumer of retained graphic and authored label visibility. */
export async function checkTransitionInk(retain: boolean, scale = 1) {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'absolute',
    left: '20px',
    top: '20px',
    width: '700px',
    height: '240px',
  });
  const svg = svgEl('svg', { width: 700, height: 240, viewBox: '0 0 700 240' });
  const dom = document.createElement('div');
  Object.assign(dom.style, { width: '700px', height: '240px' });
  host.append(svg, dom);
  document.body.append(host);
  const key = 'fixture-graphic';
  const draw = (x: number, width: number, zoom = 1) => {
    const g = carry(svgEl('g', { transform: `translate(${x} 60) scale(${zoom})` }), key, {
      retain,
    });
    svg.append(g);
    g.append(svgEl('rect', { width, height: 80, fill: 'none', stroke: 'black' }));
    for (const [kind, opacity, y] of [
      ['reading', 1, 22],
      ['dim', 0.3, 46],
      ['hidden', 0, 70],
    ] as const) {
      const parent = svgEl('g', { opacity });
      g.append(parent);
      const t = svgEl('text', { x: 10, y, 'data-ink-kind': kind });
      t.textContent = kind;
      parent.append(t);
    }
    const hidden = svgEl('text', { x: 10, y: 78, visibility: 'hidden', 'data-ink-kind': 'hidden' });
    hidden.textContent = 'hidden';
    g.append(hidden);
  };
  draw(30, 180);
  const snapshot = captureScene(svg, dom);
  svg.replaceChildren();
  draw(340, retain ? 180 : 240, scale);
  const from = snapshot.anchors.get(key)!,
    to = captureScene(svg, dom).anchors.get(key)!;
  const geometry = {
    from: { box: from.box, matrix: from.textMatrix },
    to: { box: to.box, matrix: to.textMatrix },
  };
  const samples: { reading: number; dim: number; hidden: number }[] = [];
  const sample = () => {
    const sums = { reading: 0, dim: 0, hidden: 0 };
    for (const t of document.querySelectorAll<SVGElement>(
      `[data-continuity="${key}"] [data-ink-kind]`,
    )) {
      let alpha = 1;
      if (getComputedStyle(t).visibility === 'hidden') alpha = 0;
      for (let p: Element | null = t; p; p = p.parentElement) {
        const css = getComputedStyle(p);
        if (css.display === 'none') {
          alpha = 0;
          break;
        }
        alpha *= Number(css.opacity);
      }
      const kind = t.dataset.inkKind as keyof typeof sums;
      sums[kind] = Math.max(sums[kind], alpha);
    }
    samples.push(sums);
  };
  const transition = playSceneTransition(snapshot, svg, dom, host);
  gsap.ticker.add(sample);
  sample();
  await transition.finished;
  sample();
  gsap.ticker.remove(sample);
  host.remove();
  const labels = [];
  for (const [from, to] of [
    [1, 0.3],
    [0.3, 1],
  ]) {
    labels.push(await checkLabelOpacity(from, to));
    if (retain) labels.push(await checkLabelOpacity(from, to, true));
    if (!retain) labels.push(await checkLabelOpacity(from, to, false, true));
  }
  return { retain, samples, labels, geometry };
}

/** Same label under a differently scaled and dimmed parent must move as one
 * glyph image, including when the next handoff relights that context. */
async function checkLabelOpacity(from: number, to: number, graphic = false, html = false) {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'absolute',
    left: '20px',
    top: '20px',
    width: '700px',
    height: '240px',
  });
  const svg = svgEl('svg', { width: 700, height: 240, viewBox: '0 0 700 240' });
  const dom = document.createElement('div');
  Object.assign(dom.style, { position: 'absolute', inset: '0', width: '700px', height: '240px' });
  host.append(svg, dom);
  document.body.append(host);
  const draw = (x: number, scale: number, opacity: number) => {
    if (html) {
      const parent = document.createElement('div');
      parent.style.cssText = `position:absolute;left:${x}px;top:80px;font:500 20px/1.1 sans-serif;opacity:${opacity}`;
      const label = document.createElement('span');
      label.dataset.labelFixture = 'true';
      label.textContent = 'Retained label';
      label.style.cssText =
        x === 30 ? 'position:absolute;display:block;width:max-content' : 'display:inline-block';
      carry(label, 'fixture-label');
      parent.append(label);
      dom.append(parent);
      return;
    }
    const parent = svgEl('g', { transform: `translate(${x} 80) scale(${scale})`, opacity });
    svg.append(parent);
    const label = svgEl('text', { x: 0, y: 0, 'data-label-fixture': 'true' });
    if (graphic) {
      carry(parent, 'fixture-label', { retain: true });
      parent.append(
        svgEl('rect', { x: -5, y: -24, width: 130, height: 32, fill: 'none', stroke: 'black' }),
      );
    } else carry(label, 'fixture-label');
    label.textContent = 'Retained label';
    parent.append(label);
  };
  draw(30, 0.9, from);
  const snapshot = captureScene(svg, dom);
  svg.replaceChildren();
  dom.replaceChildren();
  draw(340, graphic ? 0.9 : 1, to);
  const samples: { alpha: number; height: number }[] = [];
  const sample = () => {
    let alpha = 0,
      height = 0;
    for (const label of document.querySelectorAll<SVGElement>('[data-label-fixture]')) {
      let value = 1;
      for (let p: Element | null = label; p; p = p.parentElement) {
        const css = getComputedStyle(p);
        if (css.display === 'none') {
          value = 0;
          break;
        }
        value *= Number(css.opacity);
      }
      if (getComputedStyle(label).visibility === 'hidden') value = 0;
      const matrix = label instanceof SVGGraphicsElement ? label.getScreenCTM() : null;
      alpha = Math.max(alpha, value);
      if (value > 0.01)
        height = Math.max(
          height,
          matrix ? Math.hypot(matrix.c, matrix.d) : label.getBoundingClientRect().height,
        );
    }
    samples.push({ alpha, height });
  };
  const transition = playSceneTransition(snapshot, svg, dom, host);
  gsap.ticker.add(sample);
  sample();
  await transition.finished;
  sample();
  gsap.ticker.remove(sample);
  host.remove();
  return { from, to, samples };
}
