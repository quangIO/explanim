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

import type { Rect } from '../core/geom.js';
import { eases } from '../motion/eases.js';
import { createCanvas, type Canvas } from './canvas.js';
import { boundsOf, elementOf, type BoxTarget, type Target } from './handle.js';
import { place, type Placement } from './layout.js';
import { logRegions, region, type Region } from './region.js';
import { safeArea, type SceneFrameTheme, type SceneText } from './sceneFrame.js';
import type { Start } from './sceneMotion.js';
import { createSlide, type SlideContext, type VideoBeatOptions } from './slide.js';
import { frameSlide, namedBeats, type SlideText, type StorySlide } from './storySlide.js';
import { createTable, type TableOptions } from './table.js';

export interface SceneBeat extends VideoBeatOptions {
  caption?: SceneText;
  notes?: string;
}
type Beats<Beat extends string> = Record<Beat, SceneBeat> & {
  start?: never;
  [index: number]: never;
};
export interface SceneOptions<Beat extends string> extends SlideText {
  /** The stops after the opening, in presentation order. The opening is already named start. */
  beats?: Beats<Beat>;
}
/** What moves on the way to each stop. `start` plays whenever the audience arrives. */
export type SceneMoves<Beat extends string> = Partial<
  Record<Beat | 'start', () => void | gsap.core.Animation>
>;

export interface Timing extends Start {
  duration?: number;
  ease?: string;
}
type Targets = Target | readonly Target[];
/** A single line, or a part that can play itself from 0 to 1. */
type Drawable =
  | SVGGeometryElement
  | { readonly element: SVGGeometryElement }
  | { progress(t: number): void };

/** Everything a scene draws, places and schedules. The drawing methods come from `Canvas`. */
export interface SceneBuilder extends Canvas {
  /** The slide underneath: raw layers, GSAP timeline, cancellation and cleanup. */
  readonly ctx: SlideContext;
  /** The whole stage, and the part of it that the frame leaves free. */
  readonly stage: Region;
  readonly safe: Region;
  /** Baseline of the frame's title line, when the frame theme supplies one. */
  readonly titleBaseline: number | undefined;
  table(bounds: Rect, options: TableOptions): ReturnType<typeof createTable>;
  /** Where a node is on the stage right now. */
  bounds(target: BoxTarget): Region;
  place(target: Target, placement: Placement): void;
  /** Paint `target` just underneath `other`. */
  sendBehind(target: Target, other: Target): void;

  /** Fade in. Anything whose first appearance is a `show` stays hidden until then. */
  show(targets: Targets, timing?: Timing): void;
  hide(targets: Targets, timing?: Timing): void;
  fade(targets: Targets, opacity: number, timing?: Timing): void;
  /** Draw a line or an arrow from its start, or play a ripple once. */
  draw(target: Drawable, timing?: Timing): void;
  /** Any other GSAP tween, on the scene's clock. */
  tween(targets: Targets, vars: gsap.TweenVars & Start): void;
  /** Named numbers that drive a drawing. `render` runs now and on every frame of a `to`. */
  state: SlideContext['motion']['model'];
  /** Start every command inside at the same time. */
  parallel: SlideContext['motion']['parallel'];
  /** Start the commands for each item a little after the previous one's. */
  stagger: SlideContext['motion']['stagger'];
}

function createBuilder(ctx: SlideContext, theme?: SceneFrameTheme): SceneBuilder {
  const { stage, tl, motion, reduced } = ctx;
  const { width: w, height: h } = stage.size;
  const log = import.meta.env.DEV ? logRegions(stage.svg) : undefined;
  const elements = (targets: Targets) =>
    (Array.isArray(targets) ? targets : [targets as Target]).map(elementOf);
  const seconds = (duration: number) => (reduced ? 0.001 : duration);

  // The opacity each element was drawn with, noted when the first command reaches it.
  const drawn = new Map<Element, number>();
  const fadeTo = (
    targets: Targets,
    opacity: (own: number) => number,
    { duration = 0.45, ease = eases.move, ...start }: Timing = {},
  ) => {
    const at = motion.start(start);
    for (const element of elements(targets)) {
      if (!drawn.has(element)) drawn.set(element, Number(element.style.opacity || 1) || 1);
      tl.to(
        element,
        { opacity: opacity(drawn.get(element)!), duration: seconds(duration), ease },
        at,
      );
    }
  };

  return {
    ...createCanvas(stage.svg, stage.svg),
    ctx,
    stage: region({ x: 0, y: 0, w, h }, log),
    safe: region(safeArea(stage.size, theme), log),
    titleBaseline: theme?.layout.titleBaseline,
    table: (bounds, options) => ctx.own(createTable(stage, bounds, options)),
    bounds: (target) => region(boundsOf(target, stage.svg)),
    place: (target, placement) => place(target, placement, stage.svg),
    sendBehind: (target, other) => elementOf(other).before(elementOf(target)),

    show(targets, timing) {
      const hidden = elements(targets).filter((element) => !drawn.has(element));
      fadeTo(targets, (own) => own, { ease: eases.enter, ...timing });
      for (const element of hidden) element.style.opacity = '0';
    },
    // The mirror image of `show`: when one label replaces another, both never read at once.
    hide: (targets, timing) => fadeTo(targets, () => 0, { ease: eases.enter, ...timing }),
    fade: (targets, opacity, timing) => fadeTo(targets, () => opacity, timing),
    draw(target, timing = {}) {
      if (!('progress' in target))
        return motion.draw(target instanceof Element ? target : target.element, timing);
      const { duration = 0.9, ease = eases.move, ...start } = timing;
      const played = { t: 0 };
      const onUpdate = () => target.progress(played.t);
      onUpdate();
      tl.to(played, { t: 1, duration: seconds(duration), ease, onUpdate }, motion.start(start));
    },
    tween(targets, { at, delay, duration = 0.5, ...vars }) {
      tl.to(
        elements(targets),
        { ...vars, duration: seconds(Number(duration)) },
        motion.start({ at, delay }),
      );
    },
    state: motion.model,
    parallel: motion.parallel,
    stagger: motion.stagger,
  };
}

/** Bind `scene` to a frame, or to nothing for an empty stage. Draw everything once in `build` and
 * return what moves toward each stop. */
export function bindScene(theme?: SceneFrameTheme) {
  return function scene<const Beat extends string = never>(
    id: string,
    { beats, ...text }: SceneOptions<Beat>,
    build: (s: SceneBuilder) => SceneMoves<NoInfer<Beat>> | void,
  ): StorySlide<Beat> {
    const stops = namedBeats<SceneBeat>(id, beats ?? {}).map(([name, beat]) => ({
      ...beat,
      id: name,
      animate: (_: SlideContext, moves: SceneMoves<Beat>) => moves[name as Beat]?.(),
    }));
    return createSlide<SceneMoves<Beat>>({
      ...frameSlide(theme, id, text, stops),
      setup: (ctx) => build(createBuilder(ctx, theme)) ?? {},
      entry: { from: '*', animate: (_, moves) => moves.start?.() },
      beats: stops,
    }) as StorySlide<Beat>;
  };
}
