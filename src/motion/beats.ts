import { addStep } from './steps.js';

/** A thin composer on the scene's existing clock. No hidden child timelines,
 * implicit fades, or changed GSAP position semantics. Entry callbacks follow
 * the deck's existing rebuild-and-replay contract for backward navigation.
 */
export function createBeats(timeline: gsap.core.Timeline) {
  return {
    add(index: number, enter: () => void, compose: (timeline: gsap.core.Timeline) => void): void {
      if (!Number.isInteger(index) || index < 0 || `step${index}` in timeline.labels)
        throw new Error('Invalid or duplicate beat');
      timeline.call(enter);
      compose(timeline);
      addStep(timeline, index);
    },
    /** Callbacks receive the same absolute start; longest action sets the end. */
    parallel(...actions: ((at: number) => void)[]): void {
      const start = timeline.duration();
      actions.forEach((action) => action(start));
    },
  };
}
