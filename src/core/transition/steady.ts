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

import { localizeIds, visualClone } from '../visualSnapshot.js';
import { effectiveOpacity } from './screenPaint.js';

const MATH = '[data-diagram-math]';
const SHAPES = 'line,path,rect,circle,ellipse,polyline,polygon';
const DEFINITIONS = 'defs,clipPath,mask,marker,pattern,symbol';
const GEOMETRY = ['d', 'points', 'x1', 'y1', 'x2', 'y2', 'r', 'rx'];

/** The smallest parts of a scene worth comparing: words, formulas and shapes. */
function parts(context: Element): HTMLElement[] {
  return Array.from(context.querySelectorAll<HTMLElement>('*')).filter((el) => {
    if (el.closest(DEFINITIONS) || el.parentElement?.closest(MATH)) return false;
    if (el instanceof SVGElement) return el.matches(`text,${MATH},${SHAPES}`);
    return Array.from(el.childNodes).some(
      ({ nodeType, textContent }) => nodeType === Node.TEXT_NODE && textContent!.trim(),
    );
  });
}

interface Part {
  el: HTMLElement;
  box: DOMRect;
  /** Two parts with one look are the same ink in the same place. */
  look: string;
  /** Whether it hides what is painted before it. */
  solid: boolean;
}

/** Everything that can be seen in a scene, from back to front. */
function read(context: Element): Part[] {
  return parts(context).flatMap((el) => {
    const box = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const opacity = effectiveOpacity(el, context);
    if (css.visibility !== 'visible' || opacity < 0.025 || box.width + box.height < 1) return [];
    const look = JSON.stringify([
      el.localName,
      [box.left, box.top, box.width, box.height].map((value) => Math.round(value * 4)),
      opacity.toFixed(2),
      el.getAttribute('aria-label') ?? el.textContent,
      // A length that is left out is zero.
      GEOMETRY.map((name) => el.getAttribute(name) || '0'),
      [css.color, css.fill, css.fillOpacity, css.fontSize, css.fontWeight],
      [css.stroke, css.strokeOpacity, css.strokeWidth, css.strokeDasharray],
    ]);
    const solid =
      el.matches(SHAPES) &&
      el.localName !== 'line' &&
      css.fill !== 'none' &&
      Number(css.fillOpacity) * opacity > 0.5;
    return [{ el, box, look, solid }];
  });
}

/** Whether something that is about to change is painted over a part, or hides the place under it. */
function neighbors(scene: readonly Part[], at: number, held: ReadonlySet<Element>) {
  const { box } = scene[at];
  const near = scene.map(
    (other) =>
      !held.has(other.el) &&
      other.box.left < box.right &&
      box.left < other.box.right &&
      other.box.top < box.bottom &&
      box.top < other.box.bottom,
  );
  return {
    over: near.some((touches, i) => touches && i > at),
    under: near.some((touches, i) => touches && i < at && scene[i].solid),
  };
}

/** Take what looks the same in both scenes out of the crossfade. It stays lit while the rest
 * changes around it. Returns two copies that hold only those parts, one for behind the two scenes
 * and one for in front of them. */
export function holdSteady(outgoing: HTMLElement, incoming: HTMLElement) {
  const [before, after] = [read(outgoing), read(incoming)];
  const waiting = new Map(before.map(({ look }, i) => [look, i]));
  const twins = after.flatMap(({ look }, to) => {
    const from = waiting.get(look);
    waiting.delete(look);
    return from === undefined ? [] : [{ from, to }];
  });
  const held = new Set(twins.flatMap(({ from, to }) => [before[from].el, after[to].el]));
  for (const { from, to } of twins) {
    const ends = [neighbors(before, from, held), neighbors(after, to, held)];
    const over = ends.some((end) => end.over);
    const under = ends.some((end) => end.under);
    // Between two things that change there is no place for it to wait. It changes along with them.
    if (over && under) continue;
    const { el } = after[to];
    const mark = el.matches(`text,${MATH},circle,ellipse`) || !(el instanceof SVGElement);
    el.dataset.steady = !over && (under || mark) ? 'front' : 'back';
    before[from].el.style.visibility = 'hidden';
  }

  const layers = (['back', 'front'] as const).map((side) => {
    const layer = visualClone(incoming) as HTMLElement;
    localizeIds(layer);
    for (const el of layer.querySelectorAll<HTMLElement>('*')) {
      const kept = el.closest<HTMLElement>('[data-steady]');
      if (kept?.dataset.steady !== side) el.style.visibility = 'hidden';
      else if (el === kept) el.style.visibility = 'visible';
    }
    delete layer.dataset.copyContext;
    return layer;
  });
  for (const el of incoming.querySelectorAll<HTMLElement>('[data-steady]'))
    el.style.visibility = 'hidden';
  return { back: layers[0], front: layers[1] };
}
