import { gsap } from 'gsap';

interface Timing {
  duration: number;
  ease: string;
  at?: gsap.Position;
}
export type MoveOptions = Partial<Timing>;

/** Only a single writer can drive a model or a path at any instant. */
export function createTrack(timeline: gsap.core.Timeline, reduced: boolean) {
  const tweens: gsap.core.Tween[] = [];
  let end = 0;
  let disposed = false;
  return {
    get disposed() {
      return disposed;
    },
    append(
      { duration, ease, at }: Timing,
      create: (duration: number, ease: string) => gsap.core.Tween,
    ) {
      if (disposed) throw new Error('Motion has been destroyed');
      if (!(duration > 0) || !Number.isFinite(duration))
        throw new Error('Motion duration must be positive and finite');
      if (!gsap.parseEase(ease)) throw new Error(`Unknown easing: ${ease}`);
      if (typeof at === 'number' && (!Number.isFinite(at) || at < 0))
        throw new Error('Motion start time must be finite and nonnegative');
      const tween = create(reduced ? 0.001 : duration, ease);
      try {
        timeline.add(tween, at);
        if (tween.startTime() < end - 1e-9)
          throw new Error('Moves on one track must not overlap or run out of order');
      } catch (error) {
        tween.kill();
        throw error;
      }
      tweens.push(tween);
      end = tween.endTime();
      return tween;
    },
    destroy() {
      disposed = true;
      for (const tween of tweens) tween.kill();
      tweens.length = 0;
    },
  };
}
