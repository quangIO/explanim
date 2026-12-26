import { gsap } from 'gsap';
import { Stage } from '../core/stage.js';
import { resolveStageSize, type StageSize } from '../core/size.js';
import type { Scene, Subtitles } from '../core/types.js';
import type { ContinuityDecision, TransitionReport } from '../core/diagnostics.js';
import { captureScene, type SceneSnapshot } from '../core/transition/snapshot.js';
import { playSceneTransition } from '../core/transition/play.js';
import { loadStageFonts } from './fonts.js';

export interface RenderTiming {
  scene?: string;
  fps: number;
  hold?: number;
  transitions: boolean;
}

interface BeatRef {
  scene: string;
  beat: string;
}

/** Repeat this frame a fixed number of times or until the current cues have been read.
 * The other events mark where handoffs, beats and presenter stops fall between frames. */
export type RenderEvent =
  | number
  | 'auto'
  | { subtitles: Subtitles }
  | { transition: TransitionReport }
  | { begin: BeatRef }
  | { stop: BeatRef & { motionSec: number } };

export interface Renderer {
  size: StageSize;
  frames(timing: RenderTiming): AsyncGenerator<RenderEvent, void>;
}

export type RenderWindow = Window & { __explanimRender?: Renderer };

function* sample(
  seconds: number,
  hold: number | undefined,
  fps: number,
  paint: (progress: number) => void,
) {
  const count = Math.round(seconds * fps);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid video interval');
  // Count back from the label so the router's subframe gaps do not stretch a move.
  for (let remaining = count - 1; remaining > 0; remaining--) {
    paint(1 - remaining / (seconds * fps));
    yield 1;
  }
  // Paint first so even a callback-only beat can supply the text for its own pause.
  paint(1);
  if (hold === undefined) {
    yield 'auto';
  } else {
    const still = Math.round(hold * fps);
    if (!Number.isSafeInteger(still) || still < 0) throw new Error('Invalid video hold');
    if (count || still) yield (count ? 1 : 0) + still;
  }
}

async function ready(root: HTMLElement) {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(images.map((image) => image.decode()));
  // Force layout so newly inserted text starts loading its fonts before we measure a handoff.
  root.getBoundingClientRect();
  await document.fonts.ready;
}

/** Only loaded for ?view=render. Each scene builds once, then advances strictly forward. */
export function mountRenderer(
  host: HTMLElement,
  scenes: readonly Scene[],
  size?: Partial<StageSize>,
) {
  const dimensions = resolveStageSize(size);
  const root = host.querySelector<HTMLElement>('.stage-mount') ?? host;

  async function* frames({
    scene: id,
    fps,
    hold,
    transitions,
  }: RenderTiming): AsyncGenerator<RenderEvent, void> {
    const selected = id === undefined ? scenes : scenes.filter((scene) => scene.id === id);
    if (!selected.length) throw new Error(id === undefined ? 'Empty deck' : `Unknown scene ${id}`);
    if (new Set(selected.map((scene) => scene.id)).size !== selected.length)
      throw new Error('Video scene identities must be unique');
    const media = selected.find((scene) => scene.video);
    if (media)
      throw new Error(`Cannot animate embedded media in ${media.id}. Use a timeline scene.`);
    const scale = Math.min(innerWidth / dimensions.width, innerHeight / dimensions.height);
    root.style.setProperty('--fit', String(scale));
    await loadStageFonts(root);
    let previous: { id: string; board: SceneSnapshot } | undefined;
    for (const [index, definition] of selected.entries()) {
      const scene = definition.instantiate?.() ?? definition;
      const stage = new Stage(root, false, dimensions);
      const tl = gsap.timeline({ paused: true });
      // Follow actual beat callbacks, including beats inside a grouped presenter stop.
      let pending: Subtitles | undefined = false;
      const onSubtitles = (value: Subtitles) => {
        pending = value;
      };
      try {
        await scene.build({
          tl,
          stage: stage.ctx(),
          reduced: false,
          onSubtitles,
        });
        if (!tl.paused()) throw new Error('Leave the scene timeline paused during setup');
        await ready(root);
        if (previous) {
          yield { subtitles: false };
          const decisions: ContinuityDecision[] = [];
          const handoff = playSceneTransition(previous.board, stage.svg, stage.dom, root, 1, (d) =>
            decisions.push(d),
          );
          yield { transition: { from: previous.id, to: scene.id, decisions } };
          previous = undefined;
          try {
            yield* sample(handoff.duration, 0, fps, handoff.sample);
          } finally {
            handoff.finish();
          }
        }
        let from = 0;
        for (let i = 0; i < scene.steps; i++) {
          const to = tl.labels[`step${i}`];
          if (!Number.isFinite(to) || to < from)
            throw new Error(`Missing or out-of-order label step${i}`);
          const at = { scene: scene.id, beat: scene.beatNames?.[i] ?? `step${i}` };
          yield { begin: at };
          const images = sample(to - from, scene.holds?.[i] ?? hold, fps, (progress) => {
            tl.time(progress === 1 ? to : from + progress * (to - from), false);
          });
          for (const copies of images) {
            if (pending !== undefined) {
              yield { subtitles: pending };
              pending = undefined;
            }
            yield copies;
          }
          yield { stop: { ...at, motionSec: to - from } };
          from = to;
        }
        if (transitions && index < selected.length - 1)
          previous = { id: scene.id, board: captureScene(stage.svg, stage.dom) };
      } catch (error) {
        throw new Error(`Rendering ${scene.id} at ${tl.time()}s failed. ${error}`, {
          cause: error,
        });
      } finally {
        tl.kill();
        try {
          scene.teardown?.();
        } finally {
          stage.destroy();
        }
      }
    }
  }

  (window as RenderWindow).__explanimRender = { size: dimensions, frames };
}
