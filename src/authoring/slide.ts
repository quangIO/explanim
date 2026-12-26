import { gsap } from 'gsap';
import type { Scene, SceneCtx, SceneTransitionSpec, Subtitles } from '../core/types.js';
import { addStep } from '../motion/steps.js';
import { createBeats } from '../motion/beats.js';
import { SceneError } from '../core/diagnostics.js';
import { createLifetime } from './lifetime.js';
import { createSceneMotion, type OwnResource, type SceneMotion } from './sceneMotion.js';
import { plainText, setSceneText, type SceneText } from './sceneFrame.js';

export interface SlideContext extends SceneCtx {
  readonly signal: AbortSignal;
  /** Register cleanup for this build, including cancellation during setup. */
  onCleanup(dispose: () => void): void;
  readonly own: OwnResource;
  readonly motion: SceneMotion;
}

/** Composition is synchronous. Returning a tween from an arrow function is fine. */
export type SlideAction<Model> = (ctx: SlideContext, model: Model) => void | gsap.core.Animation;

export interface VideoBeatOptions {
  /** Override the automatic reading pause in seconds. Zero continues immediately. */
  readonly hold?: number;
  /** Defaults to the visible caption. Successive cues are timed by reading length. */
  readonly subtitles?: Subtitles;
}

export interface SlideBeat<Model> extends VideoBeatOptions {
  id?: string;
  caption?: SceneText;
  notes?: string;
  enter?: SlideAction<Model>;
  animate: SlideAction<Model>;
}

interface SlideDefinition<Model> extends VideoBeatOptions {
  id: string;
  title: string;
  chapter?: string;
  transition?: SceneTransitionSpec;
  notes?: string;
  printTitle?: string;
  /** Continue the previous scene's final state into the opening stop. `from: '*'` plays on
   * every arrival. */
  entry?: { from: string; animate: SlideAction<Model> };
  setup: (ctx: SlideContext) => Model | Promise<Model>;
  dispose?: (model: Model) => void;
}

/** A visible caption needs a target. Presenter-only text belongs in notes. */
export type SlideOptions<Model> = SlideDefinition<Model> &
  (
    | {
        /** The element to write captions in. Leave it out only when no beat has one. */
        caption: (model: Model, ctx: SlideContext) => HTMLElement | undefined;
        beats: readonly SlideBeat<Model>[];
      }
    | { caption?: never; beats: readonly (SlideBeat<Model> & { caption?: never })[] }
  );

/** A paused GSAP animation is thenable. Awaiting one here deadlocks the build. */
function composeAction(id: string, beat: string, phase: string, action: () => unknown) {
  try {
    const result = action();
    if (result instanceof Promise) {
      // A JS caller can still pass an async callback. Its rejection must not escape the slide.
      void result.catch(() => {});
      throw new Error('Move asynchronous work into setup()');
    }
  } catch (error) {
    throw error instanceof SceneError ? error : new SceneError(id, beat, phase, error);
  }
}

export function createSlide<Model>(options: SlideOptions<Model>): Scene {
  const { id, title, chapter, transition, notes, printTitle, setup, caption, dispose } = options;
  if (!id.trim() || !title.trim()) throw new Error('A slide needs an identity and title');
  const entry = options.entry && { ...options.entry };
  const beats = options.beats.map((beat, i) => ({ ...beat, id: beat.id ?? `step${i + 1}` }));
  const names = Object.freeze(['start', ...beats.map((beat) => beat.id)]);
  const holds = Object.freeze([options.hold, ...beats.map((beat) => beat.hold)]);
  const subtitles = [options, ...beats].map(({ subtitles: value }, i) => {
    if (value === undefined || value === false || typeof value === 'string') return value;
    if (!Array.isArray(value) || value.some((line) => typeof line !== 'string'))
      throw new Error(
        `Invalid subtitles in ${id}/${names[i]}. Use text, an array of text or false.`,
      );
    return Object.freeze([...value]);
  });
  holds.forEach((hold, i) => {
    if (hold !== undefined && (!Number.isFinite(hold) || hold < 0))
      throw new Error(`Invalid hold in ${id}/${names[i]}. Use nonnegative seconds.`);
  });
  if (names.some((name) => !name.trim()) || new Set(names).size !== names.length)
    throw new Error(`Duplicate or empty beat identity in ${id}`);
  if (!caption && beats.some((beat) => beat.caption !== undefined))
    throw new Error(`Slide ${id} needs a caption target. Use notes for presenter-only text.`);

  const metadata = {
    id,
    title,
    chapter,
    transition,
    printTitle,
    entryFrom: entry?.from,
    steps: names.length,
    beatNames: names,
    holds,
    notes: Object.freeze([notes ?? '', ...beats.map((b) => b.notes ?? plainText(b.caption ?? ''))]),
  };

  function compose(ctx: SlideContext, model: Model) {
    const target = caption?.(model, ctx);
    const beginSubtitles = (index: number) =>
      ctx.onSubtitles?.(
        subtitles[index] ?? target?.dataset.plainText ?? target?.innerText ?? false,
      );
    beginSubtitles(0);
    const timeline = createBeats(ctx.tl);
    if (entry) composeAction(id, 'start', 'entry', () => entry.animate(ctx, model));
    addStep(ctx.tl, 0, entry ? ctx.tl.duration() : 0);
    beats.forEach((beat, index) => {
      timeline.add(
        index + 1,
        () => {
          if (ctx.signal.aborted) return;
          composeAction(id, beat.id, 'enter', () => {
            if (beat.caption !== undefined) setSceneText(target!, beat.caption);
            const result = beat.enter?.(ctx, model);
            beginSubtitles(index + 1);
            return result;
          });
        },
        () => composeAction(id, beat.id, 'compose', () => beat.animate(ctx, model)),
      );
    });
  }

  // Share the immutable storyboard across decks. Each mount owns its cancellation and teardown.
  function instantiate(): Scene {
    let active: ReturnType<typeof createLifetime> | undefined;
    const teardown = () => {
      const previous = active;
      active = undefined;
      previous?.close();
    };
    function build(scene: SceneCtx) {
      teardown();
      const lifetime = createLifetime(id);
      active = lifetime;
      const { signal, own, onCleanup } = lifetime;
      const ctx: SlideContext = {
        ...scene,
        signal,
        own,
        onCleanup,
        motion: createSceneMotion(scene, own),
      };
      // The model is disposed last, including a model returned after cancellation.
      let releaseModel: (() => void) | undefined;
      if (dispose) onCleanup(() => releaseModel?.());
      const ready = (model: Model) => {
        if (signal.aborted) {
          dispose?.(model);
          return;
        }
        if (dispose) releaseModel = () => dispose(model);
        compose(ctx, model);
      };
      const failed = (error: unknown): never => {
        if (active === lifetime) active = undefined;
        try {
          lifetime.close();
        } catch (cleanupError) {
          throw new AggregateError([error, cleanupError], `Could not build slide ${id}`);
        }
        throw error;
      };
      try {
        const result = setup(ctx);
        if (result instanceof gsap.core.Animation)
          throw new SceneError(
            id,
            'start',
            'setup',
            new Error('Return your model instead of a GSAP animation'),
          );
        if (result && typeof (result as Promise<Model>).then === 'function')
          return Promise.resolve(result).then(ready).catch(failed);
        ready(result as Model);
      } catch (error) {
        failed(error);
      }
    }
    return { ...metadata, instantiate, build, teardown };
  }
  return instantiate();
}
