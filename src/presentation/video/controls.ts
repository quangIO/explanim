import {
  videoIsPlaying,
  videoStatusText,
  videoToggleAction,
  videoURL,
  type VideoAction,
  type VideoState,
} from './state.js';
import './video.css';

/** Explicit playback commands keep presenter and phone behavior identical. */
export function createVideoControls(mount: HTMLElement, send: (action: VideoAction) => unknown) {
  const root = document.createElement('div');
  root.className = 'presentation-video-controls';
  root.hidden = true;
  root.innerHTML = /* HTML */ `
    <p data-video-status role="status"></p>
    <div class="presentation-video-actions">
      <button data-video-command="toggle">Play</button>
      <button data-video-command="restart">Restart</button>
      <button data-video-command="mute">Unmute</button>
      <a data-video-link target="_blank" rel="noopener noreferrer">Open video</a>
    </div>
  `;
  mount.append(root);
  const status = root.querySelector<HTMLElement>('[data-video-status]')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-video-command="toggle"]')!;
  const restart = root.querySelector<HTMLButtonElement>('[data-video-command="restart"]')!;
  const mute = root.querySelector<HTMLButtonElement>('[data-video-command="mute"]')!;
  const link = root.querySelector<HTMLAnchorElement>('[data-video-link]')!;
  let state: VideoState | undefined;
  toggle.onclick = () => state && send(videoToggleAction(state));
  restart.onclick = () => state && send({ type: 'restart' });
  mute.onclick = () => state && send({ type: 'mute', muted: !state.muted });
  return {
    render(next?: VideoState, connected = true) {
      state = next;
      root.hidden = !next;
      for (const button of [toggle, restart, mute]) button.disabled = !next || !connected;
      if (!next) return;
      root.dataset.status = next.status;
      status.textContent = videoStatusText(next.status);
      toggle.textContent = videoIsPlaying(next)
        ? 'Pause'
        : next.status === 'ended'
          ? 'Replay'
          : 'Play';
      mute.textContent = next.muted ? 'Unmute' : 'Mute';
      mute.setAttribute('aria-pressed', String(!next.muted));
      link.href = videoURL(next.source, next.startSeconds);
      link.textContent = next.source.type === 'youtube' ? 'Open YouTube' : 'Open video';
    },
    destroy: () => root.remove(),
  };
}
