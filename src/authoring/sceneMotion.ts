import type { SceneCtx } from '../core/types.js';
import { createModelMotion } from '../motion/model.js';
import { createPathMotion, type PathMotionOptions } from '../motion/path.js';
import type { MoveOptions } from '../motion/track.js';
import { copyText, type TextCopyOptions } from '../motion/copyText.js';
import { reveal, type RevealOptions } from '../motion/reveal.js';
import { drawStroke, type DrawStrokeOptions } from '../motion/stroke.js';

export interface Disposable {
  destroy(): void;
}
export type OwnResource = <T extends Disposable>(resource: T) => T;

/** When a bound command starts. */
export interface Start {
  at?: gsap.Position;
  /** Seconds to wait after that point. Dropped with reduced motion. */
  delay?: number;
}

/** Slide-bound commands schedule once and return no thenable tween. The slide owns destruction. */
export function createSceneMotion(ctx: SceneCtx, own: OwnResource) {
  const clock = { timeline: ctx.tl, reduced: ctx.reduced };
  let together: number | undefined;
  /** An explicit position, else the enclosing group's start, else the end of the timeline. */
  const start = ({ at = together, delay = 0 }: Start = {}): gsap.Position | undefined => {
    if (!delay || ctx.reduced) return at;
    if (typeof at === 'string')
      throw new Error(`Put the delay in the position itself, as in "${at}+=${delay}"`);
    return (at ?? ctx.tl.duration()) + delay;
  };
  const timing = <T extends Start>({ delay, ...options }: T = {} as T) => ({
    ...options,
    at: start({ at: options.at, delay }),
  });
  const group = (at: number, compose: () => void | gsap.core.Animation) => {
    const previous = together;
    together = at;
    try {
      compose();
    } finally {
      together = previous;
    }
  };
  return {
    start,
    /** All bound commands in the callback start together unless given an explicit position. */
    parallel(compose: () => void | gsap.core.Animation) {
      group(together ?? ctx.tl.duration(), compose);
    },
    /** Like `parallel`, with each item starting `step` seconds after the one before it. */
    stagger<T>(step: number, items: readonly T[], compose: (item: T, index: number) => void) {
      const first = together ?? ctx.tl.duration();
      items.forEach((item, i) =>
        group(first + (ctx.reduced ? 0 : i * step), () => compose(item, i)),
      );
    },
    model<State extends Record<string, number>>(
      initial: State,
      render: (state: Readonly<State>) => void,
    ) {
      const model = own(createModelMotion({ ...clock, initial, render }));
      return {
        to(next: Partial<State>, options?: MoveOptions & Start) {
          model.to(next, timing(options));
        },
      };
    },
    path(options: Omit<PathMotionOptions, 'timeline' | 'reduced'>) {
      const path = own(createPathMotion({ ...options, ...clock }));
      return {
        length: path.length,
        set: path.set,
        to(progress: number, options?: MoveOptions & Start) {
          path.to(progress, timing(options));
        },
      };
    },
    copyText(
      options: Omit<TextCopyOptions, 'timeline' | 'reduced' | 'mount'> & {
        mount?: SVGGraphicsElement;
      },
    ) {
      const { element, ink } = own(
        copyText({
          ...options,
          ...clock,
          mount: options.mount ?? ctx.stage.svg,
          at: start(options),
        }),
      );
      return { element, ink };
    },
    reveal(element: HTMLElement | SVGElement, options?: Omit<RevealOptions, 'reduced'> & Start) {
      reveal(ctx.tl, element, { ...timing(options), reduced: ctx.reduced });
    },
    /** Draw an outline from its start. */
    draw(element: SVGGeometryElement, options?: Omit<DrawStrokeOptions, 'reduced'> & Start) {
      drawStroke(ctx.tl, element, { ...timing(options), reduced: ctx.reduced });
    },
  };
}
export type SceneMotion = ReturnType<typeof createSceneMotion>;
