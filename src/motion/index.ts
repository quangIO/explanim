/// <reference types="gsap" preserve="true" />
// Public, project-independent motion vocabulary. Callers own their timelines.
export { addStep } from './steps.js';
export { createBeats } from './beats.js';
export { createModelMotion } from './model.js';
export type { MoveOptions } from './track.js';
export type { ModelMoveOptions } from './model.js';
export { carry } from '../core/continuity.js';
export type { ContinuityOptions, ContinuityConnector } from '../core/continuity.js';
export { reveal } from './reveal.js';
export type { RevealOptions } from './reveal.js';
export { createRetainedSvg } from './retainedSvg.js';
export type {
  RetainedSvgNode,
  RetainedSvgOptions,
  RetainedSvgPatch,
  RetainedTextBox,
} from './retainedSvg.js';
export { createPathMotion } from './path.js';
export type { PathMotionOptions, PathMoveOptions, PathMilestone, PathFrame } from './path.js';
export { captureScene, type SceneSnapshot } from '../core/transition/snapshot.js';
export { playSceneTransition, type SceneTransition } from '../core/transition/play.js';
export { copyText } from './copyText.js';
export type { TextCopyOptions } from './copyText.js';
export { drawStroke } from './stroke.js';
export type { DrawStrokeOptions } from './stroke.js';
export { eases } from './eases.js';
