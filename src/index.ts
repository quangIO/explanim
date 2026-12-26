import { bindScene } from './authoring/scene.js';
import { bindSlide } from './authoring/storySlide.js';
import { cinema, editorial, portrait, square } from './theme/index.js';

/** The default story uses the editorial frame. */
export const slide = /* @__PURE__ */ bindSlide(editorial.frame);
/** Draw a scene once, then name what moves toward each stop. Uses the editorial frame. */
export const scene = /* @__PURE__ */ bindScene(editorial.frame);
/** The same builder with a small heading and the caption along the bottom, as in a video. */
export const cinemaScene = /* @__PURE__ */ bindScene(cinema.frame);
/** The same builder with nothing around the diagram. */
export const bareScene = /* @__PURE__ */ bindScene();
/** The same builder sized for vertical 9:16 stages (`STAGE_PRESETS.portrait`). */
export const portraitScene = /* @__PURE__ */ bindScene(portrait.frame);
/** The same builder sized for square 1:1 stages (`STAGE_PRESETS.square`). */
export const squareScene = /* @__PURE__ */ bindScene(square.frame);
export { cinema, editorial, portrait, square };
export * from './core/index.js';
export * from './authoring/index.js';
export * from './motion/index.js';
export * from './presentation/index.js';
