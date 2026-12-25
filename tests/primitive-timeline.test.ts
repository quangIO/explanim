import { describe, it, expect, vi } from 'vitest';
import { gsap } from 'gsap';
import { BasePrimitive } from '../src/core/primitive.js';
import type { MountCtx } from '../src/core/types.js';

class Probe extends BasePrimitive<object, { value: number }> {
  readonly surface = 'svg' as const;
  protected initial() {
    return { value: 0 };
  }
  protected build() {}
  protected render() {}
  read() {
    return this.state.value;
  }
}

describe('scene-owned primitive timing', () => {
  it('cleans up an incomplete mount', () => {
    class Broken extends Probe {
      removed = 0;
      protected override build() {
        throw new Error('mount failed');
      }
      override destroy() {
        super.destroy();
        this.removed++;
      }
    }
    const probe = new Broken();
    expect(() => probe.mount({ reduced: false } as MountCtx, {})).toThrow('mount failed');
    expect(probe.removed).toBe(1);
    expect(() => probe.set({ value: 1 })).toThrow('not mounted');
  });
  it('preserves caller callbacks and kills all owned tweens on teardown', () => {
    const probe = new Probe().mount({ reduced: false } as MountCtx, {});
    const observed: number[] = [];
    const scope = {};
    const complete = vi.fn(function (this: object, suffix: string) {
      expect(this).toBe(scope);
      expect(suffix).toBe('done');
      observed.push(probe.read());
    });
    const tween = probe.to(
      { value: 9 },
      {
        duration: 1,
        callbackScope: scope,
        onComplete: complete,
        onCompleteParams: ['done'],
        onUpdate: () => observed.push(probe.read()),
      },
    );
    const timeline = gsap.timeline({ paused: true }).add(tween);
    timeline.time(1, false);
    expect(complete).toHaveBeenCalledOnce();
    expect(observed.at(-1)).toBe(9);
    probe.destroy();
    expect(timeline.getChildren()).not.toContain(tween);
    expect(() => probe.to({ value: 1 })).toThrow('not mounted');
    timeline.kill();
  });
  it('does not render a reduced-motion future beat while building the scene', () => {
    const probe = new Probe().mount({ reduced: true } as MountCtx, {});
    const tween = probe.to({ value: 9 }, { duration: 5, immediateRender: true });
    expect(tween.duration()).toBe(0);
    expect(probe.read()).toBe(0);
    const timeline = gsap.timeline({ paused: true });
    timeline.to({}, { duration: 0.01 }).add(tween);
    expect(probe.read()).toBe(0);
    timeline.time(timeline.duration(), false);
    expect(probe.read()).toBe(9);
    timeline.kill();
  });
});
