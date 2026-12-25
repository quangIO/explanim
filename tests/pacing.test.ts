import { describe, it, expect } from 'vitest';
import { gsap } from 'gsap';
import type { Scene, SceneCtx } from '../src/core/types.js';
import { withPresenterStops } from '../src/authoring/pacing.js';
import { addStep } from '../src/motion/steps.js';

describe('presenter pacing', () => {
  const visited: number[] = [];
  const scene: Scene = {
    id: 'example',
    title: 'Example',
    steps: 5,
    notes: ['a', 'b', 'c', 'd', 'e'],
    build({ tl }) {
      addStep(tl, 0, 0);
      for (let i = 1; i < 5; i++) {
        tl.call(() => {
          visited.push(i);
        });
        tl.to({ value: 0 }, { value: 1, duration: 0.1 });
        addStep(tl, i);
      }
    },
  };
  it('retains animation, callback order and endpoints when grouping stops', async () => {
    const original = gsap.timeline({ paused: true }),
      paced = gsap.timeline({ paused: true });
    const ctx = (tl: gsap.core.Timeline) => ({ tl }) as SceneCtx;
    await scene.build(ctx(original));
    const grouped = withPresenterStops(scene, [0, 2, 4]);
    await grouped.build(ctx(paced));
    expect(grouped.steps).toBe(3);
    expect(grouped.notes).toEqual(['a', 'c', 'e']);
    expect(paced.duration()).toBe(original.duration());
    [0, 2, 4].forEach((beat, i) =>
      expect(paced.labels[`step${i}`]).toBe(original.labels[`step${beat}`]),
    );
    for (let i = 0; i < 5; i++) expect(paced.labels[`beat${i}`]).toBe(original.labels[`step${i}`]);
    expect(paced.labels.step3).toBeUndefined();
    visited.length = 0;
    paced.time(paced.labels.step1, false);
    expect(visited).toEqual([1, 2]);
    paced.time(paced.labels.step2, false);
    expect(visited).toEqual([1, 2, 3, 4]);
    original.kill();
    paced.kill();
  });
  it('rejects missing endpoints, repeated stops and out-of-order stops', () => {
    for (const stops of [
      [1, 4],
      [0, 2],
      [0, 2, 2, 4],
      [0, 3, 2, 4],
      [0, 5, 4],
    ])
      expect(() => withPresenterStops(scene, stops)).toThrow();
  });
});
