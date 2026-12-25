export * from './tools.js';
export { mountDeck, mountPresentation, present } from './mount.js';
export type { MountDeckOptions, MountedDeck, PresentationOptions } from './mount.js';
export { createVideoSlide } from './video/slide.js';
export type { VideoSource, SceneVideo } from '../core/types.js';
export type { VideoState, VideoAction } from './video/state.js';
