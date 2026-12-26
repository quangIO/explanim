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
import { localizeIds, visualClone } from '../visualSnapshot.js';
import { matchPaint, screenPaint } from './screenPaint.js';
import { SVG_NS, type AnchorSnapshot, type Box } from './snapshot.js';

interface Pair<T = AnchorSnapshot> {
  readonly from: T;
  readonly to: T;
}
type Boxes = Pair<{ readonly box: Box }>;
interface Point {
  x: number;
  y: number;
}
/** How much the outgoing scene grows, and the one point on screen that stays where it is. */
interface Aim extends Point {
  scale: number;
}
interface Flight {
  aim: Aim;
  frame: Pair;
  /** Dots and labels that both scenes show, each followed on its own. */
  marks: readonly Pair[];
}

const middle = ({ left, top, width, height }: Box): Point => ({
  x: left + width / 2,
  y: top + height / 2,
});
const extent = ({ width, height }: Box) => Math.max(width, height);
const holds = ({ left, top, width, height }: Box, { x, y }: Point) =>
  x >= left && x <= left + width && y >= top && y <= top + height;
/** Whether a mark goes through the window, or stays outside it like a legend. */
const passes = (frame: Boxes, { from, to }: Boxes) =>
  holds(frame.from.box, middle(from.box)) && holds(frame.to.box, middle(to.box));

/** Bring the outgoing frame onto the incoming one with a single scale, so nothing is stretched. */
export function aimCamera(frame: Boxes, marks: readonly Boxes[] = []): Aim | undefined {
  const [a, b] = [frame.from.box, frame.to.box];
  const ratios = { x: b.width / a.width, y: b.height / a.height };
  const [low, high] = [Math.min(ratios.x, ratios.y), Math.max(ratios.x, ratios.y)];
  // On the way in the frame covers its new place. The way out is exactly the reverse.
  const scale = low * high >= 1 ? high : low;
  if (!Number.isFinite(scale) || Math.abs(Math.log(scale)) < 0.1) return;
  // Edges meet along the side that sets the scale. Across it, hold on to what is carried inside.
  const held = marks.filter((mark) => passes(frame, mark));
  const still = (axis: 'x' | 'y') => {
    const pairs = ratios[axis] === scale || !held.length ? [frame] : held;
    const shift = pairs.reduce(
      (sum, { from, to }) => sum + middle(to.box)[axis] - scale * middle(from.box)[axis],
      0,
    );
    return shift / pairs.length / (1 - scale);
  };
  return { scale, x: still('x'), y: still('y') };
}

/** A frame marked on both sides turns the whole handoff into one camera move. */
export function planZoom(pairs: readonly Pair[]): Flight | undefined {
  const frame = pairs.find(
    ({ from, to }) => from.zoom && to.zoom && from.rectangle && to.rectangle,
  );
  // Lines and panels stay in their drawings.
  const marks = pairs.filter((pair) =>
    [pair.from, pair.to].every((end) => !(end.rectangle ?? end.morph ?? end.connector)),
  );
  const aim = frame && aimCamera(frame, marks);
  return aim && { aim, frame, marks };
}

/** One copy will do when both scenes draw the same ink. */
const sameInk = ({ from, to }: Pair) =>
  from.opacity === to.opacity &&
  (from.textOnly && to.textOnly
    ? from.text === to.text && from.textPaint === to.textPaint
    : from.graphicPaint !== undefined && from.graphicPaint === to.graphicPaint);

const mix = (from: number, to: number, t: number) => from + (to - from) * t;
/** A soft step from 0 to 1 while `value` crosses the range. */
const ramp = (value: number, from: number, to: number) => {
  const t = gsap.utils.clamp(0, 1, (value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

const assign = (element: Element, attributes: object) => {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
};

const FIXED = '[data-fixed]';
/** Move whatever stays in frame out of a drawing and into a copy that the camera leaves alone. */
function liftFixed(drawing: Element): Element {
  const still = visualClone(drawing);
  localizeIds(still);
  const prune = (parent: Element) => {
    for (const child of [...parent.children]) {
      if (child.matches(FIXED) || child.localName === 'defs') continue;
      if (child.querySelector(FIXED)) prune(child);
      else child.remove();
    }
  };
  prune(still.firstElementChild!);
  for (const element of drawing.querySelectorAll(FIXED)) element.remove();
  return still;
}

/** Lines keep their weight however close the camera gets. */
function holdStrokes(view: SVGSVGElement): void {
  const shapes = 'line,path,rect,circle,ellipse,polyline,polygon';
  for (const shape of view.querySelectorAll<SVGGraphicsElement>(shapes)) {
    const matrix = shape.getCTM();
    // Typeset math is drawn in units of its own.
    if (!matrix || shape.ownerSVGElement !== view) continue;
    const paint = screenPaint(shape, view, matrix);
    Object.assign(shape.style, {
      vectorEffect: 'non-scaling-stroke',
      strokeWidth: `${paint['stroke-width']}px`,
      strokeDasharray: paint['stroke-dasharray'],
    });
  }
}

/** Fly one camera from the wide scene into the close one. The wide drawing parts around the frame
 * while the close one grows inside it, in register all the way. Coming out plays this backward. */
export function playZoom({
  timeline,
  duration,
  aim,
  frame,
  marks,
  stage,
  outgoing,
  incoming,
  portal,
}: Flight & {
  timeline: gsap.core.Timeline;
  duration: number;
  stage: SVGSVGElement;
  outgoing: HTMLElement;
  incoming: HTMLElement;
  portal: HTMLElement;
}): void {
  const inward = aim.scale > 1;
  const scale = inward ? aim.scale : 1 / aim.scale;
  const inOrder = <T>(from: T, to: T): [T, T] => (inward ? [from, to] : [to, from]);
  const scenes = inOrder(outgoing, incoming);
  const [wide, close] = scenes.map((scene) => {
    const drawing = scene.firstElementChild as HTMLElement;
    scene.prepend(liftFixed(drawing));
    return drawing;
  });
  const views = [wide, close].map((drawing) => drawing.firstElementChild as SVGSVGElement);
  const boxes = inOrder(frame.from.box, frame.to.box);
  const paint = gsap.utils.interpolate(
    ...matchPaint(...inOrder(frame.from.rectangle!, frame.to.rectangle!)),
  );
  const carried = marks.map((mark) => ({
    ends: inOrder(mark.from, mark.to),
    inside: passes(frame, mark),
    same: sameInk(mark),
  }));

  // Each drawing keeps the fill of its frame, below its own ink. The stroke is a single outline
  // above both, and whatever is carried comes on top.
  const [panel] = inOrder(frame.from.key, frame.to.key).map((key, i) => {
    const rect = `rect[data-continuity="${CSS.escape(key)}"]`;
    const panel = views[i].querySelector<SVGRectElement>(rect)!;
    panel.style.stroke = 'none';
    return panel;
  });
  const home = panel.getBBox();
  const canvas = document.createElementNS(SVG_NS, 'svg');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;';
  const outline = document.createElementNS(SVG_NS, 'rect');
  outline.dataset.continuityGeometry = frame.to.key;
  canvas.append(outline);
  portal.prepend(wide, close, canvas, ...carried.flatMap(({ ends }) => ends.map((e) => e.element)));

  const [view] = views;
  holdStrokes(view);
  const points = Array.from(
    view.querySelectorAll<SVGCircleElement>('[data-point]'),
    (point) => [point, point.r.baseVal.value] as const,
  );
  const labels = Array.from(
    view.querySelectorAll<SVGElement>('text,[data-diagram-math],[data-arrow]'),
    (label) => [label, Number(getComputedStyle(label).opacity)] as const,
  );

  const screen = stage.getBoundingClientRect();
  const { width, height } = stage.viewBox.baseVal;
  const fit = screen.width / width;
  const still = { x: (aim.x - screen.left) / fit, y: (aim.y - screen.top) / fit };
  const ease = gsap.parseEase('sine.inOut');
  let lastWords = -1;
  const setView = (target: SVGSVGElement, factor: number) => {
    const part = 1 / factor;
    const rect = [still.x * (1 - part), still.y * (1 - part), width * part, height * part];
    target.setAttribute('viewBox', rect.join(' '));
  };
  const outer = 100_000;

  const draw = (t: number) => {
    const depth = ease(t);
    // Equal times double the picture equally often, so the flight has one steady speed.
    const scales = [scale ** depth, scale ** (depth - 1)];
    const seen = (p: Point, i: number): Point => ({
      x: aim.x + (p.x - aim.x) * scales[i],
      y: aim.y + (p.y - aim.y) * scales[i],
    });
    const swap = ramp(t, 0.45, 0.65);
    const wideOpacity = 1 - ramp(t, 0.7, 1);

    // Avoid invalidating and rasterizing whichever layer is completely invisible on this frame.
    if (wideOpacity > 0) {
      setView(views[0], scales[0]);
      for (const [point, r] of points) point.setAttribute('r', String(r / scales[0]));
    }
    if (swap > 0) setView(views[1], scales[1]);

    // Words and arrows leave first. Then the frame trims itself to the shape of its new place, and
    // inside it one scene gives way to the other.
    const words = 1 - ramp(t, 0, 0.2);
    if (words !== lastWords) {
      for (const [label, opacity] of labels) label.style.opacity = String(opacity * words);
      lastWords = words;
    }
    scenes[0].style.opacity = String(words);
    scenes[1].style.opacity = String(ramp(t, 0.75, 1));

    const trim = ramp(t, 0.08, 0.5);
    const [a, b] = boxes.map((box, i) => ({
      ...seen({ x: box.left, y: box.top }, i),
      width: box.width * scales[i],
      height: box.height * scales[i],
    }));
    const box = {
      x: mix(a.x, b.x, trim),
      y: mix(a.y, b.y, trim),
      width: mix(a.width, b.width, trim),
      height: mix(a.height, b.height, trim),
    };
    const dress = paint(ramp(t, 0.6, 1));
    assign(outline, { ...dress, ...box, fill: 'none' });
    if (wideOpacity > 0) {
      const unit = home.width / a.width;
      assign(panel, {
        x: home.x + (box.x - a.x) * unit,
        y: home.y + (box.y - a.y) * unit,
        width: box.width * unit,
        height: box.height * unit,
        rx: Number(dress.rx) * unit,
        ry: Number(dress.ry) * unit,
      });
    }

    // Only allocate a composited alpha mask during the brief (0, 1) interior crossfade; use no
    // mask before it opens and a geometric even-odd clip cutout once fully transparent.
    if (wideOpacity <= 0) {
      wide.style.visibility = 'hidden';
      wide.style.mask = '';
      wide.style.clipPath = '';
    } else if (swap <= 0) {
      wide.style.visibility = '';
      wide.style.mask = '';
      wide.style.clipPath = '';
    } else if (swap >= 1) {
      const l = box.x - screen.left;
      const top = box.y - screen.top;
      const r = l + box.width;
      const bottom = top + box.height;
      wide.style.visibility = '';
      wide.style.mask = '';
      wide.style.clipPath =
        `polygon(evenodd, -${outer}px -${outer}px, ${outer}px -${outer}px, ` +
        `${outer}px ${outer}px, -${outer}px ${outer}px, -${outer}px -${outer}px, ` +
        `${l}px ${top}px, ${r}px ${top}px, ${r}px ${bottom}px, ${l}px ${bottom}px, ${l}px ${top}px)`;
    } else {
      wide.style.visibility = '';
      wide.style.clipPath = '';
      wide.style.mask =
        `linear-gradient(rgb(0 0 0 / ${swap}) 0 0) ${box.x - screen.left}px ${box.y - screen.top}px / ` +
        `${box.width}px ${box.height}px no-repeat, linear-gradient(#000 0 0)`;
      wide.style.maskComposite = 'exclude';
      wide.style.maskClip = 'no-clip';
    }
    wide.style.opacity = String(wideOpacity);
    close.style.visibility = swap > 0 ? '' : 'hidden';
    close.style.opacity = String(swap);

    // A mark inside keeps its size in the wide scene and grows with the close one. Any other goes
    // straight to its new place.
    for (const { ends, inside, same } of carried) {
      const [p, q] = ends.map(({ box }, i) => (inside ? seen(middle(box), i) : middle(box)));
      const size = mix(extent(ends[0].box), extent(ends[1].box) * (inside ? scales[1] : 1), swap);
      ends.forEach(({ element, box }, i) => {
        const x = mix(p.x, q.x, depth) - middle(box).x;
        const y = mix(p.y, q.y, depth) - middle(box).y;
        element.style.transformOrigin = '50% 50%';
        element.style.transform = `translate(${x}px, ${y}px) scale(${size / extent(box)})`;
        element.style.opacity = String(same ? 1 - i : i ? swap : 1 - swap);
      });
    }
  };

  const flight = { t: 0 };
  const update = () => draw(inward ? flight.t : 1 - flight.t);
  update();
  timeline.to(flight, { t: 1, duration, ease: 'none', onUpdate: update });
}
