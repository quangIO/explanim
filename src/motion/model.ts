import { gsap } from 'gsap';
import { createTrack, type MoveOptions } from './track.js';

export type ModelMoveOptions = MoveOptions;

/** Each move animates normalized progress to keep tiny numeric endpoints exact.
 * Render receives independent snapshots, including when replaying a timeline.
 */
export function createModelMotion<State extends Record<string, number>>({
  timeline,
  initial,
  render,
  reduced = false,
}: {
  timeline: gsap.core.Timeline;
  initial: State;
  render: (state: Readonly<State>) => void;
  reduced?: boolean;
}) {
  const track = createTrack(timeline, reduced);
  let planned = { ...initial };
  const keysOf = (patch: Partial<State>) => {
    const keys = Object.keys(patch) as (keyof State)[];
    for (const key of keys) {
      if (!Object.hasOwn(planned, key) || !Number.isFinite(patch[key]))
        throw new Error(`Invalid model value: ${String(key)}`);
    }
    return keys;
  };
  keysOf(planned);
  render({ ...planned });
  return {
    to(next: Partial<State>, { duration = 1.2, ease = 'sine.inOut', at }: ModelMoveOptions = {}) {
      const keys = keysOf(next);
      const from = planned,
        to = { ...from, ...next },
        progress = { value: 0 };
      const update = () => {
        if (track.disposed) return;
        const t = progress.value;
        const state = { ...from };
        for (const key of keys) {
          state[key] = (
            t === 0 ? from[key] : t === 1 ? to[key] : from[key] + (to[key] - from[key]) * t
          ) as State[keyof State];
        }
        render(state);
      };
      const tween = track.append({ duration, ease, at }, (duration, ease) =>
        gsap.fromTo(
          progress,
          { value: 0 },
          {
            value: 1,
            duration,
            ease,
            immediateRender: false,
            onUpdate: update,
          },
        ),
      );
      planned = to;
      return tween;
    },
    destroy: track.destroy,
  };
}
