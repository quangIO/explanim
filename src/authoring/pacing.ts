import type { Scene } from '../core/types.js';

/** Group authored animation beats into fewer presenter stops without changing
 * their choreography. Keep both endpoints, so entry and outgoing morphs agree.
 * Internal beat labels remain available to authoring/debugging tools.
 */
export function withPresenterStops(scene: Scene, stops: readonly number[]): Scene {
  if (
    stops[0] !== 0 ||
    stops.at(-1) !== scene.steps - 1 ||
    stops.some(
      (n, i) => !Number.isInteger(n) || n < 0 || n >= scene.steps || (i > 0 && n <= stops[i - 1]),
    )
  ) {
    throw new Error(`Invalid presenter stops for ${scene.id}`);
  }
  const selected = [...stops];
  return {
    ...scene,
    instantiate: scene.instantiate
      ? () => withPresenterStops(scene.instantiate!(), selected)
      : undefined,
    steps: selected.length,
    beatNames: scene.beatNames && selected.map((n) => scene.beatNames![n]),
    holds: scene.holds && selected.map((n) => scene.holds![n]),
    notes: Array.isArray(scene.notes) ? selected.map((n) => scene.notes![n]) : scene.notes,
    async build(ctx) {
      await scene.build(ctx);
      const times = Array.from({ length: scene.steps }, (_, i) => ctx.tl.labels[`step${i}`]);
      if (times.some((t) => !Number.isFinite(t)))
        throw new Error(`Missing authored beat in ${scene.id}`);
      times.forEach((at, i) => {
        ctx.tl.removeLabel(`step${i}`);
        ctx.tl.addLabel(`beat${i}`, at);
      });
      selected.forEach((beat, i) => ctx.tl.addLabel(`step${i}`, times[beat]));
    },
  };
}
