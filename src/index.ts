import { bindSlide } from './authoring/storySlide.js';
import { editorial } from './theme/index.js';

/** The default story uses the editorial frame. */
export const slide = /* @__PURE__ */ bindSlide(editorial.frame);
export { editorial };
export * from './core/index.js';
export * from './authoring/index.js';
export * from './motion/index.js';
export * from './presentation/index.js';
