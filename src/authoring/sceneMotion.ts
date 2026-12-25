import type { SceneCtx } from '../core/types.js';
import { createModelMotion } from '../motion/model.js';
import { createPathMotion, type PathMotionOptions } from '../motion/path.js';
import type { MoveOptions } from '../motion/track.js';
import { copyText, type TextCopyOptions } from '../motion/copyText.js';
import { reveal, type RevealOptions } from '../motion/reveal.js';

export interface Disposable {
  destroy(): void;
}
export type OwnResource = <T extends Disposable>(resource: T) => T;

/** Slide-bound commands schedule once and return no thenable tween. The slide owns destruction. */
export function createSceneMotion(ctx: SceneCtx, own: OwnResource) {
  const clock = { timeline: ctx.tl, reduced: ctx.reduced };
  let together: number | undefined;
  const timing = (options?: MoveOptions) =>
    together === undefined || options?.at !== undefined ? options : { ...options, at: together };
  return {
    /** All bound commands in the callback start together unless given an explicit position. */
    parallel(compose: () => void | gsap.core.Animation) {
      const previous = together;
      together ??= ctx.tl.duration();
      try {
        compose();
      } finally {
        together = previous;
      }
    },
    model<State extends Record<string, number>>(
      initial: State,
      render: (state: Readonly<State>) => void,
    ) {
      const model = own(createModelMotion({ ...clock, initial, render }));
      return {
        to(next: Partial<State>, options?: MoveOptions) {
          model.to(next, timing(options));
        },
      };
    },
    path(options: Omit<PathMotionOptions, 'timeline' | 'reduced'>) {
      const path = own(createPathMotion({ ...options, ...clock }));
      return {
        length: path.length,
        set: path.set,
        to(progress: number, options?: MoveOptions) {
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
          at: options.at ?? together,
        }),
      );
      return { element, ink };
    },
    reveal(element: HTMLElement | SVGElement, options: Omit<RevealOptions, 'reduced'> = {}) {
      reveal(ctx.tl, element, { ...options, at: options.at ?? together, reduced: ctx.reduced });
    },
  };
}
export type SceneMotion = ReturnType<typeof createSceneMotion>;
