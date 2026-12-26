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

import { matchPaint, screenPaint, type ScreenPaint } from './screenPaint.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_SAMPLES = 128;

export interface MorphSnapshot {
  /** Flat screen-space coordinates [x0, y0, x1, y1, ...]. */
  points: number[];
  /** The corners in the same form, when the line is a graph: straight pieces that never turn back. */
  graph?: number[];
  closed: boolean;
  paint: ScreenPaint;
}

function isClosedGeometry(element: SVGGeometryElement): boolean {
  const tag = element.localName;
  if (tag === 'polygon' || tag === 'circle' || tag === 'ellipse' || tag === 'rect') return true;
  if (tag === 'path') return /z\s*$/i.test(element.getAttribute('d') ?? '');
  return false;
}

function buildPath(points: readonly number[], closed: boolean): string {
  const parts: string[] = [];
  for (let i = 0; i < points.length; i += 2) {
    parts.push(`${i === 0 ? 'M' : 'L'}${points[i].toFixed(2)},${points[i + 1].toFixed(2)}`);
  }
  if (closed) parts.push('Z');
  return parts.join('');
}

/** Where a shape made of straight pieces turns, in its own units. */
function cornersOf(element: SVGGeometryElement): number[] | undefined {
  if (element instanceof SVGLineElement)
    return [element.x1, element.y1, element.x2, element.y2].map((side) => side.baseVal.value);
  const d = element.getAttribute('d') ?? '';
  if (element.localName !== 'path' || /[^MLHV\d\s,.-]/.test(d)) return;
  const corners: number[] = [];
  for (const [, command, values] of d.matchAll(/([MLHV])([^MLHV]*)/g)) {
    const numbers = values.match(/-?[\d.]+/g)?.map(Number) ?? [];
    if (command === 'H') for (const x of numbers) corners.push(x, corners.at(-1)!);
    else if (command === 'V') for (const y of numbers) corners.push(corners.at(-2)!, y);
    else corners.push(...numbers);
  }
  return corners;
}

function graphOf(element: SVGGeometryElement, matrix: DOMMatrix): number[] | undefined {
  const corners = cornersOf(element);
  if (!corners) return;
  const graph: number[] = [];
  for (let i = 0; i < corners.length; i += 2) {
    const { x, y } = new DOMPoint(corners[i], corners[i + 1]).matrixTransform(matrix);
    if (x < (graph.at(-2) ?? x) - 0.01) return;
    graph.push(x, y);
  }
  return graph.at(-2)! - graph[0] > 1 ? graph : undefined;
}

/** Points of two graphs that belong together: every corner of either one, at the same share of the
 * width in both. Steps stay upright all the way, and a mark that moves straight up stays on the
 * line. */
export function pairGraphs(from: readonly number[], to: readonly number[]): [number[], number[]] {
  const graphs = [from, to].map((graph) => {
    const [left, right] = [graph[0], graph.at(-2)!];
    const corners = Array.from({ length: graph.length / 2 }, (_, i) => ({
      at: (graph[2 * i] - left) / (right - left),
      y: graph[2 * i + 1],
    }));
    /** Heights just before and just after a place. They differ where the graph steps. */
    const heights = (at: number) => {
      const here = corners.filter((corner) => Math.abs(corner.at - at) < 1e-4);
      if (here.length) return [here[0].y, here.at(-1)!.y];
      const next = corners.findIndex((corner) => corner.at > at);
      const [a, b] = [corners[next - 1], corners[next]];
      const y = a.y + ((b.y - a.y) * (at - a.at)) / (b.at - a.at);
      return [y, y];
    };
    return { corners, heights, x: (at: number) => left + at * (right - left) };
  });
  const places = graphs.flatMap(({ corners }) => corners.map(({ at }) => at)).sort((a, b) => a - b);
  const paired: [number[], number[]] = [[], []];
  places.forEach((at, i) => {
    if (i && at - places[i - 1] < 1e-4) return;
    const sides = graphs.map(({ heights }) => heights(at));
    for (const side of sides.some(([before, after]) => before !== after) ? [0, 1] : [0])
      graphs.forEach(({ x }, k) => paired[k].push(x(at), sides[k][side]));
  });
  return paired;
}

/** Capture uniformly arc-length-sampled screen-space geometry for a carried SVG shape. */
export function captureMorph(
  element: Element,
  layer: Element,
  samples = DEFAULT_SAMPLES,
): MorphSnapshot | undefined {
  if (!(element instanceof SVGGeometryElement)) return;
  if (element.dataset.continuityMorph !== 'true') return;
  if (element.localName === 'path') {
    const d = element.getAttribute('d') ?? '';
    if ((d.match(/[Mm]/g)?.length ?? 0) > 1) return;
  }
  const length = element.getTotalLength();
  const matrix = element.getScreenCTM();
  if (!Number.isFinite(length) || length <= 0 || !matrix) return;
  const closed = isClosedGeometry(element);
  const count = Math.max(4, samples);
  const denom = closed ? count : count - 1;
  const points: number[] = new Array(count * 2);
  for (let i = 0; i < count; i++) {
    const p = element.getPointAtLength((length * i) / denom);
    const q = new DOMPoint(p.x, p.y).matrixTransform(matrix);
    points[i * 2] = q.x;
    points[i * 2 + 1] = q.y;
  }
  return {
    points,
    graph: graphOf(element, matrix),
    closed,
    paint: screenPaint(element, layer, matrix),
  };
}

export function playMorphTransition({
  timeline,
  from,
  to,
  key,
  mount,
  panels,
  still,
  delay = 0,
}: {
  timeline: gsap.core.Timeline;
  from: MorphSnapshot;
  to: MorphSnapshot;
  key: string;
  mount: HTMLElement;
  /** The layer of `mount` for filled shapes, and the one that lines run behind. */
  panels: HTMLElement;
  still: HTMLElement;
  delay?: number;
}): SVGPathElement {
  const canvas = document.createElementNS(SVG_NS, 'svg');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;';
  const path = document.createElementNS(SVG_NS, 'path');
  path.dataset.continuityGeometry = key;
  path.dataset.continuityMorphGeometry = 'true';
  const [start, end] = matchPaint(from.paint, to.paint);
  for (const [name, value] of Object.entries(start)) path.setAttribute(name, String(value));
  canvas.append(path);
  const closed = from.closed && to.closed;
  // A line runs behind the marks on it. A frame stays in front of what it holds, unless its fill
  // would cover that.
  if (!closed) mount.insertBefore(canvas, still);
  else if (from.paint.fill === 'none' && to.paint.fill === 'none') mount.append(canvas);
  else panels.append(canvas);

  const [first, last] =
    from.graph && to.graph ? pairGraphs(from.graph, to.graph) : [from.points, to.points];
  const count = Math.min(first.length, last.length);
  const current = new Array<number>(count);
  const state = { t: 0 };
  const render = () => {
    const t = state.t;
    for (let i = 0; i < count; i++) {
      current[i] = first[i] + (last[i] - first[i]) * t;
    }
    path.setAttribute('d', buildPath(current, closed));
  };
  render();
  timeline.to(state, { t: 1, duration: 0.72, ease: 'power2.inOut', onUpdate: render }, delay);
  timeline.to(path, { attr: end, duration: 0.72, ease: 'power2.inOut' }, delay);
  return path;
}
