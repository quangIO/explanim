import { describe, it, expect } from 'vitest';
import { createFramePacer } from '../src/core/framePacer.js';

describe('decorative frame pacing', () => {
  for (const displayHz of [60, 120, 144])
    it(`keeps 30 fps on a ${displayHz} Hz display`, () => {
      const pacer = createFramePacer(30),
        times: number[] = [];
      for (let i = 0; i <= displayHz * 10; i++) {
        const now = Math.round((i * 10000) / displayHz) / 10;
        if (pacer.tick(now) !== undefined) times.push(now);
      }
      expect(times.length).toBe(301);
      expect(Math.max(...times.slice(1).map((t, i) => t - times[i]))).toBeLessThanOrEqual(
        1000 / 30 + 1000 / displayHz + 0.2,
      );
    });
  for (const displayHz of [60, 120, 144])
    it(`keeps 60 fps on a ${displayHz} Hz display`, () => {
      const pacer = createFramePacer(60),
        times: number[] = [];
      for (let i = 0; i <= displayHz * 10; i++) {
        const now = Math.round((i * 10000) / displayHz) / 10;
        if (pacer.tick(now) !== undefined) times.push(now);
      }
      expect(times.length).toBe(601);
    });
  it('skips missed frames and resets after suspension', () => {
    const pacer = createFramePacer(30);
    expect(pacer.tick(0)).toBe(0);
    expect(pacer.tick(16.7)).toBeUndefined();
    expect(pacer.tick(2000)).toBe(0.05);
    expect(pacer.tick(2001)).toBeUndefined();
    pacer.reset();
    expect(pacer.tick(9000)).toBe(0);
    expect(pacer.tick(9016.7)).toBeUndefined();
  });
});
