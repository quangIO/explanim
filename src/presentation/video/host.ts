import { createVideoController, type VideoDefinition } from './controller.js';
import { createVideoPlayer } from './player.js';
import { videoStatusText, videoURL, type VideoAction, type VideoState } from './state.js';
import './video.css';

/** The audience owns the player. Other windows send small playback commands. */
export function createVideoHost(
  stage: HTMLElement,
  changed: (state?: VideoState) => void,
  localControl: () => void,
) {
  const layer = document.createElement('div');
  layer.className = 'layer presentation-video-layer';
  layer.hidden = true;
  layer.innerHTML = /* HTML */ `
    <div class="presentation-video-player"></div>
    <div class="presentation-video-fallback">
      <img alt="" />
      <div>
        <h1></h1>
        <p role="status"></p>
        <button data-video-play>Play video</button>
        <a data-video-link target="_blank" rel="noopener noreferrer">Open video</a>
      </div>
    </div>
  `;
  stage.append(layer);
  const mount = layer.querySelector<HTMLElement>('.presentation-video-player')!;
  const fallback = layer.querySelector<HTMLElement>('.presentation-video-fallback')!;
  const image = fallback.querySelector('img')!;
  const heading = fallback.querySelector('h1')!;
  const status = fallback.querySelector('p')!;
  const play = fallback.querySelector('button')!;
  const link = fallback.querySelector('a')!;
  let active: VideoDefinition | undefined;
  let hasPlayed = false;
  const controller = createVideoController(
    (definition, events, signal) => createVideoPlayer(mount, definition, events, signal),
    (state) => {
      layer.hidden = !state;
      layer.dataset.status = state?.status ?? 'inactive';
      if (state) {
        if (state.status === 'playing') hasPlayed = true;
        heading.textContent = state.title;
        status.textContent = videoStatusText(
          !hasPlayed && state.status === 'paused' ? 'ready' : state.status,
        );
        play.textContent = state.status === 'ended' ? 'Play again' : 'Play video';
        link.href = videoURL(state.source, state.startSeconds);
        link.textContent = state.source.type === 'youtube' ? 'Watch on YouTube' : 'Open video';
        // Keep the authored cover visible until the first actual frame plays.
        fallback.hidden = hasPlayed && ['playing', 'paused', 'buffering'].includes(state.status);
      }
      mount.inert = !state || !fallback.hidden;
      changed(state);
    },
  );
  play.onclick = () => {
    localControl();
    controller.dispatch({ type: controller.snapshot()?.status === 'ended' ? 'restart' : 'play' });
  };
  return {
    select(definition?: VideoDefinition) {
      if (definition?.scene !== active?.scene) {
        active = definition;
        hasPlayed = false;
        image.hidden = !definition?.video.poster;
        if (definition?.video.poster) image.src = definition.video.poster;
        else image.removeAttribute('src');
      }
      controller.select(definition);
    },
    snapshot: controller.snapshot,
    dispatch: (action: VideoAction) => controller.dispatch(action),
    destroy() {
      controller.destroy();
      layer.remove();
    },
  };
}
