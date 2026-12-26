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

// Runs inside the audited page. Zero runtime imports: relay/audit.ts injects this module into any
// deck, development or production, so nothing here reaches a presentation bundle.
import type { TransitionReport } from '../core/diagnostics.js';

/** An error is something the viewer cannot read. A warning is a matter of style. */
const SEVERITY = {
  'text-overlap': 'error',
  'struck-text': 'error',
  overflow: 'error',
  contrast: 'error',
  'box-clip': 'error',
  'border-stretch': 'error',
  continuity: 'error',
  'border-clearance': 'warn',
  'double-border': 'warn',
  misaligned: 'warn',
  divider: 'warn',
  'font-size': 'warn',
  'faint-mark': 'warn',
  'raw-math': 'warn',
  'dot-separator': 'warn',
  'em-dash': 'warn',
  'wall-of-text': 'warn',
  'reading-pace': 'warn',
  'still-motion': 'warn',
  'busy-motion': 'warn',
} as const;

const MIN_FONT_SIZE = 12;
const MAX_CAPTION_WORDS = 22;
const MAX_STAGE_WORDS = 60;
const MAX_CHARS_PER_SECOND = 22;
/** WCAG's enhanced contrast for text, and its lower bar for large type. */
const TEXT_CONTRAST = 7;
const LARGE_TEXT_CONTRAST = 4.5;
const LARGE_TEXT = 24;
/** Below this contrast a line or a dot is hard to see at all. */
const MARK_CONTRAST = 1.5;
/** WCAG contrast below which a line sits behind text like a grid instead of striking it. */
const VISIBLE_CONTRAST = 2;

const RAW_MATH = /[Δδ±→←≤≥×÷≈≠∑∫√∞]|(?:^|[\s(])\w+\s*=\s*[+−-]?\w/;
const DOT_SEPARATOR = /\s[·•]\s/;
const DEFINITIONS = 'defs,clipPath,mask,marker,pattern,symbol';
const MATH = '[data-diagram-math],mjx-container';

export type AuditRule = keyof typeof SEVERITY;
export interface AuditBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface AuditIssue {
  rule: AuditRule;
  severity: 'error' | 'warn';
  message: string;
  box?: AuditBox;
  otherBox?: AuditBox;
}
export interface FrameAudit {
  issues: AuditIssue[];
  /** Share of the stage covered by text and marks, 0..1. */
  density: number;
  words: number;
}
export interface InspectOptions {
  /** How long this stop stays on screen, to check the caption can be read. */
  seconds?: number;
  /** Mid-move, only flag labels that collide while both are solid. */
  moving?: boolean;
}

export const issue = (
  rule: AuditRule,
  message: string,
  box?: AuditBox,
  otherBox?: AuditBox,
): AuditIssue => ({ rule, severity: SEVERITY[rule], message, box, otherBox });

// --- Geometry ---------------------------------------------------------------

const right = (b: AuditBox) => b.x + b.w;
const bottom = (b: AuditBox) => b.y + b.h;
const grow = (b: AuditBox, by: number): AuditBox => ({
  x: b.x - by,
  y: b.y - by,
  w: b.w + by * 2,
  h: b.h + by * 2,
});

export function intersects(a: AuditBox, b: AuditBox): boolean {
  return a.x < right(b) && right(a) > b.x && a.y < bottom(b) && bottom(a) > b.y;
}

const contains = (a: AuditBox, b: AuditBox) =>
  a.x <= b.x && a.y <= b.y && right(a) >= right(b) && bottom(a) >= bottom(b);

/** Area covered by at least one box, clipped to `bounds`. */
export function unionArea(boxes: readonly AuditBox[], bounds: AuditBox): number {
  const clipped = boxes.flatMap((b) => {
    const x = Math.max(b.x, bounds.x);
    const y = Math.max(b.y, bounds.y);
    const w = Math.min(right(b), right(bounds)) - x;
    const h = Math.min(bottom(b), bottom(bounds)) - y;
    return w > 0 && h > 0 ? [{ x, y, w, h }] : [];
  });
  const xs = [...new Set(clipped.flatMap((b) => [b.x, right(b)]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 1; i < xs.length; i++) {
    const column = clipped
      .filter((b) => b.x <= xs[i - 1] && right(b) >= xs[i])
      .sort((a, b) => a.y - b.y);
    let covered = 0;
    let end = -Infinity;
    for (const b of column) {
      covered += Math.max(0, bottom(b) - Math.max(end, b.y));
      end = Math.max(end, bottom(b));
    }
    area += covered * (xs[i] - xs[i - 1]);
  }
  return area;
}

// --- What the viewer sees ---------------------------------------------------

interface Label {
  el: Element;
  text: string;
  /** Painted glyphs, tighter than the font's line box. */
  box: AuditBox;
  alpha: number;
  /** Font size in stage units; undefined for typeset math. */
  size?: number;
  /** Baseline of a level SVG label. */
  base?: number;
  halo: boolean;
  caption: boolean;
  order: number;
}
interface Shape {
  el: SVGGeometryElement;
  box: AuditBox;
  /** Contrast of the stroke and fill against the stage; 1 when not painted. */
  stroke: number;
  fill: number;
  fillAlpha: number;
  strokeWidth: number;
  order: number;
}

let scratch: CanvasRenderingContext2D | undefined;
function canvas() {
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  return scratch;
}

const pixels = new Map<string, Uint8ClampedArray>();
function rgba(color: string): Uint8ClampedArray {
  let pixel = pixels.get(color);
  if (!pixel) {
    const context = canvas();
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    pixels.set(color, (pixel = context.getImageData(0, 0, 1, 1).data));
  }
  return pixel;
}

function luminance(channels: readonly number[]): number {
  const [r, g, b] = channels.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const over = (color: ArrayLike<number>, alpha: number, ground: readonly number[]) =>
  ground.map((under, i) => color[i] * alpha + under * (1 - alpha));

function contrast(color: string, alpha: number, ground: readonly number[]): number {
  if (color === 'none') return 1;
  const paint = rgba(color);
  const [seen, behind] = [over(paint, (paint[3] / 255) * alpha, ground), ground].map(luminance);
  return (Math.max(seen, behind) + 0.05) / (Math.min(seen, behind) + 0.05);
}

/** Opacity through every ancestor. Zero when hidden. */
function visibility(element: Element, css: CSSStyleDeclaration): number {
  if (css.visibility !== 'visible') return 0;
  let alpha = 1;
  for (let node: Element | null = element; node && alpha > 0.02; node = node.parentElement) {
    const style = node === element ? css : getComputedStyle(node);
    if (style.display === 'none') return 0;
    alpha *= Number(style.opacity);
    if (node.classList.contains('layer-svg') || node.classList.contains('layer-dom')) break;
  }
  return alpha > 0.02 ? alpha : 0;
}

const countWords = (text: string) => text.split(/\s+/).filter((word) => /\p{L}/u.test(word)).length;

function readStage(svg: SVGSVGElement, dom: HTMLElement) {
  const { width: w, height: h } = svg.viewBox.baseVal;
  const origin = svg.getBoundingClientRect();
  const scale = origin.width / w || 1;
  const ground = Array.from(
    rgba(getComputedStyle(dom.closest('.explanim') ?? document.body).backgroundColor),
  ).slice(0, 3);
  const toBox = (r: { left: number; top: number; width: number; height: number }): AuditBox => ({
    x: (r.left - origin.left) / scale,
    y: (r.top - origin.top) / scale,
    w: r.width / scale,
    h: r.height / scale,
  });
  const order = new Map(Array.from(svg.querySelectorAll('*'), (el, i) => [el as Element, i]));
  const drawn = (el: Element) => !el.closest(DEFINITIONS);

  const shapes: Shape[] = [];
  for (const el of svg.querySelectorAll<SVGGeometryElement>(
    'rect,circle,ellipse,line,polyline,polygon,path',
  )) {
    if (!drawn(el) || el.closest(MATH)) continue;
    const css = getComputedStyle(el);
    const alpha = visibility(el, css);
    if (!alpha) continue;
    const strokeWidth = css.stroke === 'none' ? 0 : parseFloat(css.strokeWidth);
    const fillAlpha = css.fill === 'none' ? 0 : alpha * Number(css.fillOpacity);
    const shape: Shape = {
      el,
      box: toBox(el.getBoundingClientRect()),
      stroke: strokeWidth ? contrast(css.stroke, alpha * Number(css.strokeOpacity), ground) : 1,
      fill: contrast(css.fill, fillAlpha, ground),
      fillAlpha: css.fill === 'none' ? 0 : (fillAlpha * rgba(css.fill)[3]) / 255,
      strokeWidth,
      order: order.get(el)!,
    };
    if (shape.box.w + shape.box.h > 0 && (shape.stroke > 1.02 || shape.fillAlpha > 0.02))
      shapes.push(shape);
  }

  const labels: Label[] = [];
  for (const el of svg.querySelectorAll<SVGTextElement>('text')) {
    const text = el.textContent!.trim();
    if (!text || !drawn(el) || el.closest(MATH)) continue;
    const css = getComputedStyle(el);
    const alpha = visibility(el, css);
    const matrix = el.getScreenCTM();
    if (!alpha || !matrix) continue;
    // The bounding box spans the font's line. Trim it to the glyphs actually drawn.
    const context = canvas();
    context.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const ink = context.measureText(css.textTransform === 'uppercase' ? text.toUpperCase() : text);
    const line = el.getBBox();
    const base = line.y + ink.fontBoundingBoxAscent;
    const top = base - ink.actualBoundingBoxAscent;
    const height = ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent;
    const corners = [
      [line.x, top],
      [line.x + line.width, top],
      [line.x, top + height],
      [line.x + line.width, top + height],
    ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix));
    const left = Math.min(...corners.map((p) => p.x));
    const upper = Math.min(...corners.map((p) => p.y));
    labels.push({
      el,
      text,
      box: toBox({
        left,
        top: upper,
        width: Math.max(...corners.map((p) => p.x)) - left,
        height: Math.max(...corners.map((p) => p.y)) - upper,
      }),
      alpha,
      size: (parseFloat(css.fontSize) * Math.hypot(matrix.c, matrix.d)) / scale,
      base: matrix.b ? undefined : (matrix.d * base + matrix.f - origin.top) / scale,
      halo: css.paintOrder.startsWith('stroke') && css.stroke !== 'none',
      caption: false,
      order: order.get(el)!,
    });
  }
  for (const el of svg.querySelectorAll('[data-diagram-math]')) {
    const alpha = visibility(el, getComputedStyle(el));
    const box = toBox(el.getBoundingClientRect());
    if (!alpha || !box.w || el.parentElement!.closest(MATH)) continue;
    const text = el.getAttribute('aria-label') ?? '';
    labels.push({ el, text, box, alpha, halo: false, caption: false, order: order.get(el)! });
  }

  // HTML needs no markup of its own: every block that directly holds text is one label.
  const blocks = new Set<HTMLElement>();
  const walker = document.createTreeWalker(dom, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (!walker.currentNode.textContent!.trim()) continue;
    let block = walker.currentNode.parentElement!;
    while (block !== dom && getComputedStyle(block).display.startsWith('inline'))
      block = block.parentElement!;
    blocks.add(block);
  }
  for (const el of blocks) {
    const css = getComputedStyle(el);
    const alpha = visibility(el, css);
    if (!alpha) continue;
    const range = document.createRange();
    range.selectNodeContents(el);
    const size = parseFloat(css.fontSize);
    const box = toBox(range.getBoundingClientRect());
    const slack = Math.min(size * 0.2, box.h / 4);
    labels.push({
      el,
      text: (el.dataset.plainText ?? el.innerText).trim(),
      box: { ...box, y: box.y + slack, h: box.h - slack * 2 },
      alpha,
      size,
      halo: false,
      caption: el.dataset.handoffProse === 'caption',
      order: Infinity,
    });
  }
  const words = labels.reduce((sum, { text, size }) => sum + (size ? countWords(text) : 0), 0);
  return { bounds: { x: 0, y: 0, w, h }, ground, origin, scale, toBox, shapes, labels, words };
}
type StageView = ReturnType<typeof readStage>;

// --- Rules ------------------------------------------------------------------

/** The elements an issue is about, so that either can opt out of the rule. */
type Finding = AuditIssue & { on: readonly Element[] };

const found = (
  rule: AuditRule,
  message: string,
  ...things: readonly { el: Element; box: AuditBox }[]
): Finding => ({
  ...issue(rule, message, things[0]?.box, things[1]?.box),
  on: things.map(({ el }) => el),
});
const quote = (text: string) => {
  const line = text.replace(/\s+/g, ' ');
  return `"${line.length > 36 ? line.slice(0, 35) + '…' : line}"`;
};

function* overlappingText(labels: readonly Label[]) {
  for (const [i, a] of labels.entries())
    for (const b of labels.slice(i + 1)) {
      if (!intersects(grow(a.box, -1.5), grow(b.box, -1.5))) continue;
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      yield found('text-overlap', `${quote(a.text)} overlaps ${quote(b.text)}`, a, b);
    }
}

/** Whether any point along a visible outline lands in `box`. */
function crosses({ el, strokeWidth, stroke }: Shape, box: AuditBox, view: StageView): boolean {
  const matrix = el.getScreenCTM();
  if (!matrix || stroke < VISIBLE_CONTRAST) return false;
  const target = grow(box, strokeWidth / 2);
  const length = el.getTotalLength();
  const onScreen = (length * Math.hypot(matrix.a, matrix.b)) / view.scale;
  const steps = Math.min(800, Math.ceil(onScreen / 2)) || 1;
  for (let i = 0; i <= steps; i++) {
    const p = el.getPointAtLength((length * i) / steps).matrixTransform(matrix);
    const at = view.toBox({ left: p.x, top: p.y, width: 0, height: 0 });
    if (at.x > target.x && at.x < right(target) && at.y > target.y && at.y < bottom(target))
      return true;
  }
  return false;
}

function paintsOver({ el }: Shape, box: AuditBox, view: StageView): boolean {
  const inverse = el.getScreenCTM()?.inverse();
  if (!inverse) return false;
  return [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => {
    const x = view.origin.left + (box.x + box.w * t) * view.scale;
    const y = view.origin.top + (box.y + box.h / 2) * view.scale;
    return el.isPointInFill(new DOMPoint(x, y).matrixTransform(inverse));
  });
}

/** Text that something is drawn over, or that a line runs through. */
function* struckText(view: StageView) {
  for (const label of view.labels) {
    const { box, order } = label;
    // A halo, or an opaque backdrop between the two, already separates text from a line.
    const cleared = (shape: Shape) =>
      label.halo ||
      view.shapes.some(
        (mask) =>
          mask.order > shape.order &&
          mask.order < order &&
          mask.fillAlpha > 0.85 &&
          contains(mask.box, box),
      );
    for (const shape of label.alpha < 0.3 ? [] : view.shapes) {
      if (!intersects(grow(shape.box, 1), box)) continue;
      const covers =
        shape.order > order &&
        (shape.fillAlpha > 0.5 || shape.fill >= VISIBLE_CONTRAST) &&
        paintsOver(shape, box, view);
      if (!covers && (cleared(shape) || !crosses(shape, box, view))) continue;
      const verb = covers ? 'covers' : 'runs through';
      yield found(
        'struck-text',
        `<${shape.el.localName}> ${verb} ${quote(label.text)}`,
        label,
        shape,
      );
      break;
    }
  }
}

/** Every color a label is set in, with its opacity. Formulas and captions may mix several. */
function inks(label: Element): { color: string; alpha: number }[] {
  return [label, ...label.querySelectorAll('*')].flatMap((el) => {
    const glyph = el instanceof SVGGeometryElement || el.localName === 'use';
    const text = Array.from(el.childNodes).some(
      ({ nodeType, textContent }) => nodeType === Node.TEXT_NODE && textContent!.trim(),
    );
    if ((!glyph && !text) || el.closest(DEFINITIONS)) return [];
    const css = getComputedStyle(el);
    const svg = el instanceof SVGElement;
    const color = svg ? css.fill : css.color;
    const alpha = visibility(el, css) * (svg ? Number(css.fillOpacity) : 1);
    return color === 'none' || alpha < 0.1 ? [] : [{ color, alpha }];
  });
}

/** What is behind a label: the stage, then every fill that is laid on it before the text. */
function backdrop({ el, box, halo, order }: Label, view: StageView): number[] {
  // A halo clears its own background.
  if (halo) return view.ground;
  let ground = view.ground;
  for (const shape of view.shapes) {
    const below = shape.order < order && shape.fillAlpha > 0 && intersects(shape.box, box);
    if (below && paintsOver(shape, box, view))
      ground = over(rgba(getComputedStyle(shape.el).fill), shape.fillAlpha, ground);
  }
  const plates: Uint8ClampedArray[] = [];
  for (let node: Element | null = el; node instanceof HTMLElement; node = node.parentElement) {
    if (node.classList.contains('layer-dom')) break;
    plates.unshift(rgba(getComputedStyle(node).backgroundColor));
  }
  return plates.reduce((under, plate) => over(plate, plate[3] / 255, under), ground);
}

/** Text that is hard to read against what is behind it, and marks that barely show. */
function* faint(view: StageView) {
  for (const label of view.labels) {
    const ground = backdrop(label, view);
    const least = Math.min(...inks(label.el).map((ink) => contrast(ink.color, ink.alpha, ground)));
    const need = (label.size ?? 0) < LARGE_TEXT ? TEXT_CONTRAST : LARGE_TEXT_CONTRAST;
    if (least < need)
      yield found(
        'contrast',
        `${quote(label.text)} has a contrast of ${least.toFixed(1)}, below ${need}`,
        label,
      );
  }
  for (const shape of view.shapes) {
    const { el, box, order } = shape;
    // A large pale fill is a tint. A line or a dot has to show on its own.
    const seen = Math.max(shape.stroke, Math.min(box.w, box.h) < 20 ? shape.fill : 1);
    const onPanel = view.shapes.some(
      (panel) => panel.order < order && panel.fillAlpha > 0.5 && contains(panel.box, box),
    );
    if (seen > 1.02 && seen < MARK_CONTRAST && !onPanel)
      yield found('faint-mark', `A <${el.localName}> barely shows, at ${seen.toFixed(1)}`, shape);
  }
}

/** Anything cut by the edge. Something parked entirely outside is waiting for its entrance. */
function* overflow({ bounds, labels, shapes }: StageView) {
  const stage = grow(bounds, 1.5);
  for (const item of [...labels, ...shapes]) {
    const { el, box } = item;
    if (contains(stage, box) || !intersects(bounds, box) || el.closest('[clip-path]')) continue;
    const name = 'text' in item ? quote(item.text) : `<${el.localName}>`;
    yield found('overflow', `${name} leaves the stage`, item);
  }
}

/** Honor the clearances that boxes and arrow captions already declare. */
function* declaredClearance({ labels, shapes }: StageView) {
  const drawn = new Map(shapes.map((shape) => [shape.el as Element, shape]));
  for (const label of labels) {
    const { el, text, box } = label;
    const pad = Number(el.parentElement!.getAttribute('data-layout-box')) - 1;
    const frame = pad > 0 && drawn.get(el.parentElement!.querySelector(':scope > rect')!);
    if (frame && (box.x < frame.box.x + pad || right(box) > right(frame.box) - pad))
      yield found('box-clip', `${quote(text)} does not fit its box`, label, frame);
    const clearance = Number(el.getAttribute('data-border-clearance'));
    const near =
      clearance &&
      shapes.find(
        ({ el, box: edge, stroke }) =>
          (el.localName === 'rect' || el.localName === 'line') &&
          stroke >= VISIBLE_CONTRAST &&
          intersects(grow(box, clearance - 1), edge),
      );
    if (near) yield found('border-clearance', `${quote(text)} touches a border`, label, near);
  }
}

function* borders({ shapes }: StageView) {
  for (const shape of shapes) {
    const { el, stroke } = shape;
    const matrix = stroke > 1.02 ? el.getScreenCTM() : null;
    if (!matrix || getComputedStyle(el).vectorEffect === 'non-scaling-stroke') continue;
    const ratio = Math.hypot(matrix.a, matrix.b) / Math.hypot(matrix.c, matrix.d);
    if (Math.abs(ratio - 1) > 0.03)
      yield found('border-stretch', `<${el.localName}> stretches its own stroke`, shape);
  }
  // Coincident edges draw one line. A near miss reads as a doubled or thickened one.
  const frames = shapes.filter((s) => s.el.localName === 'rect' && s.stroke >= VISIBLE_CONTRAST);
  const nearMiss = (gap: number) => Math.abs(gap) > 0.4 && Math.abs(gap) <= 3;
  for (const [i, one] of frames.entries())
    for (const other of frames.slice(i + 1)) {
      const [a, b] = [one.box, other.box];
      const sideBySide = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > 6;
      const stacked = Math.min(right(a), right(b)) - Math.max(a.x, b.x) > 6;
      if (
        (sideBySide && (nearMiss(right(a) - b.x) || nearMiss(right(b) - a.x))) ||
        (stacked && (nearMiss(bottom(a) - b.y) || nearMiss(bottom(b) - a.y)))
      )
        yield found('double-border', 'Two borders sit almost on top of each other', one, other);
    }
}

/** Almost straight reads as a mistake: a line that leans a little, or neighbors that nearly share
 * a baseline. */
function* misaligned({ labels, shapes, scale }: StageView) {
  for (const shape of shapes) {
    const { el, box, stroke } = shape;
    const rise = Math.min(box.w, box.h);
    const run = Math.max(box.w, box.h);
    if (stroke < VISIBLE_CONTRAST || run < 40 || rise < 0.75 || rise > run / 10) continue;
    // A curve or a staircase is longer than the straight line between its ends.
    const { a, b } = el.getScreenCTM()!;
    if ((el.getTotalLength() * Math.hypot(a, b)) / scale > Math.hypot(rise, run) + 0.5) continue;
    const lean = ((Math.atan(rise / run) * 180) / Math.PI).toFixed(1);
    yield found('misaligned', `A line leans ${lean} degrees. Make it level or upright.`, shape);
  }
  const row = labels
    .filter(({ base, alpha }) => base !== undefined && alpha >= 0.3)
    .sort((one, other) => one.box.x - other.box.x);
  for (const [i, one] of row.entries()) {
    const next = row
      .slice(i + 1)
      .find(({ box, base }) => box.x > right(one.box) && Math.abs(base! - one.base!) < 4);
    if (!next || next.box.x - right(one.box) > 120) continue;
    // Text of another size may share the middle of its capitals instead.
    const drop = next.base! - one.base!;
    const middle = drop - (next.size! - one.size!) * 0.35;
    if (Math.min(Math.abs(drop), Math.abs(middle)) > 0.75)
      yield found(
        'misaligned',
        `${quote(one.text)} and ${quote(next.text)} miss one baseline by ${Math.abs(drop).toFixed(1)}`,
        one,
        next,
      );
  }
}

/** A bare rule under a heading. An axis or track has ticks, dots or other marks on it. */
function* dividers(dom: HTMLElement, { labels, shapes, toBox }: StageView) {
  for (const el of dom.querySelectorAll('hr'))
    if (visibility(el, getComputedStyle(el)))
      yield found('divider', 'A rule separates content', {
        el,
        box: toBox(el.getBoundingClientRect()),
      });
  for (const label of labels) {
    if (!(label.el instanceof HTMLElement)) continue;
    const css = getComputedStyle(label.el);
    const [top, below, side] = [css.borderTopWidth, css.borderBottomWidth, css.borderLeftWidth].map(
      parseFloat,
    );
    if (css.textDecorationLine.includes('underline') || (!side && top + below > 0))
      yield found('divider', `${quote(label.text)} is underlined`, label);
  }
  for (const rule of shapes) {
    const { box } = rule;
    if (box.h > 3 || box.w < 40) continue;
    const heading = labels.find((label) => {
      const gap = box.y - bottom(label.box);
      const covers = box.x <= label.box.x + 4 && right(box) >= right(label.box) - 4;
      return gap > 0 && gap < 28 && covers;
    });
    if (heading && !shapes.some((s) => s !== rule && intersects(grow(box, 3), s.box)))
      yield found('divider', `A rule underlines ${quote(heading.text)}`, rule, heading);
  }
}

function* typography({ labels, words }: StageView, seconds?: number) {
  for (const label of labels) {
    const { el, text, size, caption } = label;
    if (size === undefined) continue;
    if (size < MIN_FONT_SIZE - 0.1)
      yield found('font-size', `${quote(text)} is ${size.toFixed(1)} units tall`, label);
    if (DOT_SEPARATOR.test(text))
      yield found('dot-separator', `${quote(text)} is joined with dots. Use spacing.`, label);
    if (text.includes('\u2014'))
      yield found('em-dash', `${quote(text)} has a dash. Use a comma or two sentences.`, label);
    // Typeset math inside HTML is fine; only the prose around it counts.
    const prose = Array.from(el.childNodes, (node) =>
      node instanceof Element && node.matches(`.typeset-math,${MATH}`) ? '' : node.textContent,
    ).join('');
    if (RAW_MATH.test(prose))
      yield found('raw-math', `${quote(text)} spells out math. Use explanim/math.`, label);
    if (!caption) continue;
    const length = countWords(text);
    if (length > MAX_CAPTION_WORDS)
      yield found('wall-of-text', `The caption has ${length} words`, label);
    const pace = seconds ? Math.round(text.length / seconds) : 0;
    if (pace > MAX_CHARS_PER_SECOND)
      yield found('reading-pace', `The caption asks for ${pace} characters per second`, label);
  }
  if (words > MAX_STAGE_WORDS)
    yield found('wall-of-text', `The stage shows ${words} words at once`);
}

/** Lint the painted stage. Element geometry and computed paint are the only inputs, so the
 * result does not depend on which builder drew them. An element opts out of rules by name, as in
 * `data-audit-ignore="raw-math divider"`. */
export function inspectStage(
  svg: SVGSVGElement,
  dom: HTMLElement,
  { seconds, moving = false }: InspectOptions = {},
): FrameAudit {
  const view = readStage(svg, dom);
  const { labels, shapes, bounds, words } = view;
  // Crossfades share space on purpose; two solid labels never should.
  const solid = labels.filter(({ alpha }) => alpha >= (moving ? 0.6 : 0.1));
  const findings = [...overlappingText(solid)];
  if (!moving)
    findings.push(
      ...struckText(view),
      ...faint(view),
      ...overflow(view),
      ...declaredClearance(view),
      ...borders(view),
      ...misaligned(view),
      ...dividers(dom, view),
      ...typography(view, seconds),
    );
  const issues = findings
    .filter(({ rule, on }) => !on.some((el) => el.closest(`[data-audit-ignore~="${rule}"]`)))
    .map(({ on: _, ...rest }) => rest);
  const marks = shapes.filter(
    ({ box, fill, stroke }) =>
      Math.max(fill, stroke) >= VISIBLE_CONTRAST && (fill > 1.2 || Math.min(box.w, box.h) < 48),
  );
  const ink = [...labels, ...marks].map(({ box }) => ({
    ...box,
    w: Math.max(1, box.w),
    h: Math.max(1, box.h),
  }));
  return { issues, density: unionArea(ink, bounds) / (bounds.w * bounds.h), words };
}

let previous: Uint8ClampedArray | undefined;
/** Forget the previous frame so the next sample establishes a fresh motion baseline. */
export function resetChange(): void {
  previous = undefined;
}
/** Share of the stage repainted since the last screenshot, 0..1. */
export async function changeSince(png: string): Promise<number> {
  const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const { width, height } = image;
  const context = new OffscreenCanvas(width, height).getContext('2d')!;
  context.drawImage(image, 0, 0);
  const next = context.getImageData(0, 0, width, height).data;
  let changed = 0;
  if (previous?.length === next.length)
    for (let i = 0; i < next.length; i += 4)
      if (
        Math.abs(next[i] - previous[i]) > 14 ||
        Math.abs(next[i + 1] - previous[i + 1]) > 14 ||
        Math.abs(next[i + 2] - previous[i + 2]) > 14
      )
        changed++;
  previous = next;
  return changed / (width * height);
}

/** Handoffs that broke a promise made with `carry`. */
export function inspectHandoff({ from, to, decisions }: TransitionReport): AuditIssue[] {
  return decisions.flatMap(({ key, source, mode, reason }) => {
    if (reason === 'Retained SVG paint changed')
      return [issue('continuity', `${from} to ${to}: "${key}" is retained but its paint changed`)];
    if (mode === 'unmatched' && source !== key)
      return [issue('continuity', `${from} to ${to}: "${key}" found no "${source}" to continue`)];
    return [];
  });
}
