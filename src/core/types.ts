/// <reference types="gsap" preserve="true" />
// The explanim engine's core contracts. Rendering-surface- and
// project-agnostic: one clock, one Primitive contract, one Camera model.
import type { StageSize } from './size.js';
import type { SceneVideo } from './media.js';
export type { VideoSource, SceneVideo } from './media.js';

/** Shared world/camera state. fovy===0 => orthographic (the 2D case). */
export interface Camera {
  x: number;
  y: number;
  z: number; // eye (world units)
  tx: number;
  ty: number;
  tz: number; // look-at target
  fovy: number; // 0 => orthographic pan/zoom
  zoom: number;
  up: [number, number, number];
}

export const ortho2D = (): Camera => ({
  x: 0,
  y: 0,
  z: 1,
  tx: 0,
  ty: 0,
  tz: 0,
  fovy: 0,
  zoom: 1,
  up: [0, 1, 0],
});

export type Surface = 'dom' | 'svg' | 'canvas2d' | 'webgl';

/** What a primitive is handed at mount: its layer element + shared context. */
export interface MountCtx {
  readonly size: StageSize;
  svg: SVGSVGElement; // shared SVG root (vector layer)
  dom: HTMLElement; // shared DOM overlay (crisp text)
  canvas: HTMLCanvasElement; // shared WebGL/Canvas2D surface
  cam: Camera;
  reduced: boolean; // prefers-reduced-motion
  /** Subscribe to in-scene camera changes. Returns an unsubscribe callback. */
  onCamera?: (listener: (cam: Camera) => void) => () => void;
  /** Apply a partial update to the active camera and notify subscribed layers/primitives. */
  applyCamera?: (patch?: Partial<Camera>) => void;
}

/**
 * Every visual obeys this, regardless of surface. Primitives own drawing and an
 * animation vocabulary; scenes own data and the clock. A primitive never
 * creates a timeline or reads (scene, step). `to()` returns tweens the scene
 * drops onto its timeline.
 */
export interface Primitive<Cfg = unknown, State = unknown> {
  readonly surface: Surface;
  mount(ctx: MountCtx, cfg: Cfg): this;
  set(state: Partial<State>): void; // instant, no tween
  to(state: Partial<State>, opts?: gsap.TweenVars): gsap.core.Tween;
  project?(cam: Camera): void; // re-place for a camera change
  reset(): void; // back to mount state (scrub-safe)
  destroy(): void;
}

/** Plain text, sequential cues, or explicit silence for one video interval. */
export type Subtitles = string | readonly string[] | false;

/** A scene = one storyboard beat set. It composes primitives onto its timeline. */
export interface SceneCtx {
  tl: gsap.core.Timeline; // this scene's clock
  stage: MountCtx;
  reduced: boolean;
  /** Explicit scene controls use the normal replay/navigation path. */
  navigate?: (scene: number | string, beat?: number | string) => Promise<void>;
  /** Only present during video export. Call at playback time to begin a subtitle interval. */
  onSubtitles?: (value: Subtitles) => void;
}

export type SceneTransitionKind = 'auto' | 'cut' | 'fade' | 'fade-black' | 'slide' | 'wipe';
export type SceneTransitionSpec =
  | SceneTransitionKind
  | { readonly kind: SceneTransitionKind; readonly duration?: number };

export interface Scene {
  readonly id: string;
  readonly title: string;
  /** Optional chapter/section label, reused by MP4 chapter metadata when present. */
  readonly chapter?: string;
  readonly steps: number; // number of discrete step-stops
  /** Override the automatic continuity handoff when entering this scene. */
  readonly transition?: SceneTransitionSpec;
  /** On a forward handoff from this scene, arrive at timeline zero and play
   * to step0. Other navigation renders the completed first presenter stop.
   * `'*'` plays on every arrival at the first stop, including a fresh load. */
  readonly entryFrom?: string;
  /** Stable presenter-stop names, including the setup stop at index zero. */
  readonly beatNames?: readonly string[];
  /** Seconds to hold each stop in a video. Missing values use the export default. */
  readonly holds?: readonly (number | undefined)[];
  /** Presenter-only text; an array follows the individual beat stops. */
  readonly notes?: string | readonly string[];
  /** Static heading for scenes whose content lives entirely in WebGL. */
  readonly printTitle?: string;
  /** Optional recorded video. Preview and print retain the scene's poster. */
  readonly video?: SceneVideo;
  /** Supply a fresh playback instance per deck when the scene stores mutable state. */
  instantiate?(): Scene;
  build(ctx: SceneCtx): void | Promise<void>;
  teardown?(): void;
}
