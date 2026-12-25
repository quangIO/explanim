import { gsap } from 'gsap';
import { describe, expect, it, vi } from 'vitest';
import { createSlide, type SlideContext } from '../src/authoring/slide.js';
import type { SceneCtx, MountCtx } from '../src/core/types.js';
import { withPresenterStops } from '../src/authoring/pacing.js';
import { SceneError } from '../src/core/diagnostics.js';

const context = (): SceneCtx => ({
  tl: gsap.timeline({ paused: true }),
  stage: {} as MountCtx,
  reduced: false,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe('slide build ownership', () => {
  it('preserves named presenter stops and reports the failing authored beat', async () => {
    const slide = createSlide({
      id: 'named',
      title: 'Named',
      setup: () => null,
      beats: [
        {
          id: 'observe',
          animate(ctx) {
            ctx.tl.to({ n: 0 }, { n: 1, duration: 0.1 });
          },
        },
        {
          id: 'derive',
          enter() {
            throw new Error('bad evidence');
          },
          animate(ctx) {
            ctx.tl.to({ n: 0 }, { n: 1, duration: 0.1 });
          },
        },
      ],
    });
    const grouped = withPresenterStops(slide, [0, 2]);
    expect(grouped.beatNames).toEqual(['start', 'derive']);
    const ctx = context();
    await grouped.build(ctx);
    expect(() => ctx.tl.time(ctx.tl.labels.step1, false)).toThrow(SceneError);
    try {
      ctx.tl.time(0, true).time(ctx.tl.labels.step1, false);
    } catch (error) {
      expect((error as Error).message).toContain('[named / derive] enter: bad evidence');
    }
    ctx.tl.kill();
    grouped.teardown?.();
    expect(() =>
      createSlide({
        id: 'duplicate',
        title: 'Duplicate',
        setup: () => null,
        beats: [{ id: 'start', animate() {} }],
      }),
    ).toThrow('beat identity');
  });
  it('owns disposable methods without losing their receiver', () => {
    const calls: string[] = [];
    let captured!: SlideContext;
    const slide = createSlide({
      id: 'owned',
      title: 'Owned',
      setup(ctx) {
        captured = ctx;
        return ctx.own({
          name: 'resource',
          destroy() {
            calls.push(this.name);
          },
        });
      },
      beats: [],
    });
    const ctx = context();
    slide.build(ctx);
    slide.teardown?.();
    captured.own({
      destroy() {
        calls.push('late');
      },
    });
    expect(calls).toEqual(['resource', 'late']);
    ctx.tl.kill();
  });
  it('disposes cancelled async work without touching the replacement', async () => {
    const first = deferred<string>(),
      second = deferred<string>();
    const pending = [first, second];
    const contexts: SlideContext[] = [];
    const cleaned: string[] = [];
    const dispose = vi.fn();
    const animate = vi.fn();
    const slide = createSlide({
      id: 'async',
      title: 'Async',
      setup(ctx) {
        const index = contexts.push(ctx) - 1;
        ctx.onCleanup(() => cleaned.push(`${index}:a`));
        ctx.onCleanup(() => cleaned.push(`${index}:b`));
        return pending[index].promise;
      },
      beats: [{ animate }],
      dispose,
    });
    const a = context(),
      b = context();
    const buildA = slide.build(a);
    const buildB = slide.build(b);
    expect(contexts[0].signal.aborted).toBe(true);
    expect(cleaned).toEqual(['0:b', '0:a']);
    contexts[0].onCleanup(() => cleaned.push('late'));
    second.resolve('new');
    await buildB;
    first.resolve('old');
    await buildA;
    expect(animate).toHaveBeenCalledTimes(1);
    expect(dispose.mock.calls).toEqual([['old']]);
    expect(contexts[1].signal.aborted).toBe(false);
    expect(a.tl.labels).toEqual({});
    expect(b.tl.labels).toHaveProperty('step1');
    slide.teardown?.();
    slide.teardown?.();
    expect(dispose.mock.calls).toEqual([['old'], ['new']]);
    expect(cleaned).toEqual(['0:b', '0:a', 'late', '1:b', '1:a']);
    a.tl.kill();
    b.tl.kill();
  });
  it('continues cleanup after an error, including undefined models', () => {
    const cleaned: string[] = [];
    const slide = createSlide({
      id: 'cleanup',
      title: 'Cleanup',
      setup(ctx) {
        ctx.onCleanup(() => cleaned.push('first'));
        ctx.onCleanup(() => {
          throw new Error('resource failed');
        });
      },
      beats: [],
      dispose: () => cleaned.push('model'),
    });
    const ctx = context();
    slide.build(ctx);
    expect(() => slide.teardown?.()).toThrow(AggregateError);
    expect(cleaned).toEqual(['first', 'model']);
    expect(() => slide.teardown?.()).not.toThrow();
    ctx.tl.kill();
  });
  it('does not let a failed old build abort the current build', async () => {
    const first = deferred<string>();
    let count = 0;
    const dispose = vi.fn();
    const slide = createSlide({
      id: 'retry',
      title: 'Retry',
      setup: () => (count++ ? 'new' : first.promise),
      beats: [],
      dispose,
    });
    const a = context(),
      b = context();
    const failed = Promise.resolve(slide.build(a));
    slide.build(b);
    first.reject(new Error('old failure'));
    await expect(failed).rejects.toThrow('old failure');
    expect(dispose).not.toHaveBeenCalled();
    slide.teardown?.();
    expect(dispose).toHaveBeenCalledExactlyOnceWith('new');
    a.tl.kill();
    b.tl.kill();
  });
});
