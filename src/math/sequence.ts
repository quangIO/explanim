import type { SlideContext } from '../authoring/slide.js';
import { createMathView, fitMathRows } from './views.js';
import type { MathViewOptions, MathRole } from './views.js';
import { createMathMotion } from './motion.js';

type MathView = ReturnType<typeof createMathView>;
export interface MathSequenceFrame extends Omit<MathViewOptions, 'mount'> {
  context?: boolean;
  /** Add retained captions before geometry is measured. Returned labels travel
   * with the existing semantic math-motion behavior. */
  decorate?: (view: MathView, index: number) => HTMLElement[] | void;
}
export interface MathSequenceOptions {
  mount: HTMLElement;
  timeline: gsap.core.Timeline;
  width: number;
  height: number;
  reduced?: boolean;
  frames: readonly MathSequenceFrame[];
  fit?: readonly { role: MathRole; frames?: readonly number[]; fitHeight?: boolean }[];
}

/** Build and measure all related equations once. Storyboards still choose
 * which statements are equivalent, which terms copy, and when each move runs. */
export async function createMathSequence(options: MathSequenceOptions) {
  if (!options.frames.length) throw new Error('A math sequence needs at least one frame');
  const views: MathView[] = [],
    labels: Array<HTMLElement[] | undefined> = [];
  try {
    options.frames.forEach((frame, index) => {
      const view = createMathView({ ...frame, mount: options.mount });
      views.push(view);
      labels.push(frame.decorate?.(view, index) || undefined);
    });
    await document.fonts.ready;
    for (const group of options.fit ?? [{ role: 'main' as const }]) {
      const selected = group.frames ?? views.map((_, i) => i);
      if (selected.some((i) => !Number.isInteger(i) || !views[i]))
        throw new Error('Invalid math fit frame');
      fitMathRows(
        selected.flatMap((i) => (views[i].rows[group.role] ? [views[i].rows[group.role]!] : [])),
        { fitHeight: group.fitHeight },
      );
    }
    const motion = createMathMotion({
      ...options,
      views: views.map((view, i) => ({
        element: view.element,
        context: options.frames[i].context,
        labels: labels[i],
      })),
    });
    return {
      move: motion.move,
      views,
      hosts: views.map((view) => view.element),
      destroy() {
        motion.destroy();
        views.forEach((view) => view.destroy());
      },
    };
  } catch (error) {
    views.forEach((view) => view.destroy());
    throw error;
  }
}

/** Use the slide's clock, stage and cleanup. Importing ordinary slides never loads TeX. */
export async function createSlideMath(
  ctx: SlideContext,
  options: Omit<MathSequenceOptions, 'timeline' | 'reduced' | 'mount' | 'width' | 'height'> &
    Partial<Pick<MathSequenceOptions, 'mount' | 'width' | 'height'>>,
) {
  return ctx.own(
    await createMathSequence({
      mount: ctx.stage.dom,
      ...ctx.stage.size,
      ...options,
      timeline: ctx.tl,
      reduced: ctx.reduced,
    }),
  );
}
