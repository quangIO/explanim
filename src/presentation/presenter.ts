import type { Scene } from '../core/types.js';
import type { DeckPosition } from '../core/deck.js';
import { resolveStageSize, setStageSize, type StageSize } from '../core/size.js';
import { navigationAction } from '../core/navigation.js';
import { createAnnotationSurface } from './annotations.js';
import { annotationShortcut } from './annotationState.js';
import { createVideoControls } from './video/controls.js';
import { validVideoState, videoToggleAction, type VideoState } from './video/state.js';
import { createPresenterWorkspace, clockElapsed, clockText } from './presenterWorkspace.js';
import { createPresenterNavigator } from './presenterNavigator.js';

export const MESSAGE = 'explanim:presentation';
export function presentationURL(mode: string, position?: DeckPosition): string {
  const url = new URL(location.href);
  url.searchParams.set('view', mode);
  if (position) url.hash = `s${position.scene}.${position.step}`;
  return url.href;
}
export function presenterNotes(scene: Scene, step: number): string {
  return typeof scene.notes === 'string' ? scene.notes : (scene.notes?.[step] ?? '');
}
export function showPresenter(
  mount: HTMLElement,
  scenes: readonly Scene[],
  title: string,
  dimensions?: Partial<StageSize>,
) {
  const size = resolveStageSize(dimensions);
  setStageSize(mount, size);
  document.body.classList.add('presentation-speaker');
  document.title = `${title} — Presenter`;
  mount.innerHTML = /* HTML */ `
    <div class="speaker-top">
      <h1></h1>
      <span class="speaker-connection" role="status">Connecting to audience window…</span>
      <time>00:00</time>
      <button data-action="timer">Start timer</button>
      <button data-action="reset">Reset</button>
      <label class="speaker-budget">
        Talk length
        <input
          data-speaker-budget
          type="number"
          min="0"
          max="480"
          step="1"
          aria-label="Talk length in minutes"
        />
        <span>min</span>
      </label>
    </div>
    <div class="speaker-commandbar">
      <button data-action="find">
        Find slide
        <kbd>/</kbd>
      </button>
      <button data-action="return" disabled>Return to talk</button>
      <button data-action="curtain">
        Black screen
        <kbd>.</kbd>
      </button>
      <span class="speaker-on-air" role="status">Audience screen on</span>
    </div>
    <section class="speaker-video" hidden>
      <h2>Audience video</h2>
      <div data-speaker-video-controls></div>
    </section>
    <div class="speaker-previews">
      <section>
        <h2>Current</h2>
        <iframe title="Current slide preview" tabindex="-1"></iframe>
        <p class="speaker-position"></p>
      </section>
      <section>
        <h2>Next beat</h2>
        <iframe title="Next beat preview" tabindex="-1"></iframe>
        <p class="speaker-next"></p>
      </section>
    </div>
    <section class="speaker-notes">
      <h2>Speaker notes</h2>
      <p></p>
      <label>
        Private notes for this slide
        <textarea placeholder="Saved on this computer" maxlength="20000"></textarea>
      </label>
    </section>
    <nav class="speaker-controls">
      <button data-action="prevScene">Previous slide</button>
      <button data-action="prev">Previous beat</button>
      <button data-action="next">Next beat</button>
      <button data-action="nextScene">Next slide</button>
      <button data-action="focus">Focus audience</button>
    </nav>
  `;
  mount.querySelector('h1')!.textContent = title;
  const [current, next] = [...mount.querySelectorAll('iframe')];
  const currentFrame = document.createElement('div');
  currentFrame.className = 'speaker-current-frame';
  current.replaceWith(currentFrame);
  currentFrame.append(current);
  const toolbarMount = document.createElement('div');
  toolbarMount.className = 'speaker-teaching-tools';
  currentFrame.after(toolbarMount);
  const connection = mount.querySelector('.speaker-connection')!;
  const notes = mount.querySelector('.speaker-notes p')!;
  const privateNotes = mount.querySelector('textarea')!;
  const initial = /#s(\d+)(?:\.(\d+))?/.exec(location.hash);
  const scene = Math.min(scenes.length - 1, Number(initial?.[1] ?? 0));
  let at: DeckPosition = {
      scene,
      step: Math.min(scenes[scene].steps - 1, Number(initial?.[2] ?? 0)),
    },
    nextAt = at;
  let connected = false,
    lastState = 0;
  let curtained = false;
  let returning = false;
  let videoState: VideoState | undefined;
  const workspace = createPresenterWorkspace(
    `explanim:presenter:v1:${location.pathname}:${title}`,
    scenes,
  );
  privateNotes.value = workspace.note(scenes[at.scene].id);
  privateNotes.oninput = () => workspace.setNote(scenes[at.scene].id, privateNotes.value);
  const returnButton = mount.querySelector<HTMLButtonElement>('[data-action="return"]')!;
  const curtainButton = mount.querySelector<HTMLButtonElement>('[data-action="curtain"]')!;
  const videoSection = mount.querySelector<HTMLElement>('.speaker-video')!;
  const updateReturn = () => {
    const pos = workspace.returnTo();
    returnButton.disabled = !pos;
    returnButton.textContent = pos
      ? `Return to ${scenes.findIndex((s) => s.id === pos.sceneId) + 1}`
      : 'Return to talk';
  };
  updateReturn();
  const send = (command: string, payload: Record<string, unknown> = {}) => {
    if (!window.opener || window.opener.closed) {
      connection.textContent = 'Audience window closed. Reopen presenter mode from the deck.';
      return false;
    }
    window.opener.postMessage({ type: MESSAGE, command, ...payload }, location.origin);
    return true;
  };
  const videoControls = createVideoControls(
    mount.querySelector<HTMLElement>('[data-speaker-video-controls]')!,
    (action) => send('video', { scene: at.scene, action }),
  );
  const finder = createPresenterNavigator(mount, scenes, (scene) => {
    if (scene === at.scene) return;
    workspace.remember({ sceneId: scenes[at.scene].id, step: at.step });
    updateReturn();
    send('goTo', { scene, step: 0 });
  });
  const renderClock = () => {
    const clock = workspace.clock(),
      elapsed = clockElapsed(clock);
    const remaining = clock.budget * 60000 - elapsed;
    const display = mount.querySelector('time')!;
    display.textContent = clockText(clock.budget ? remaining : elapsed);
    display.dataset.warning = String(!!clock.budget && remaining <= 120000);
    display.title = clock.budget ? `${clockText(elapsed)} elapsed` : 'Elapsed time';
    mount.querySelector<HTMLButtonElement>('[data-action="timer"]')!.textContent =
      clock.startedAt === null ? (elapsed ? 'Resume timer' : 'Start timer') : 'Pause timer';
  };
  const budget = mount.querySelector<HTMLInputElement>('[data-speaker-budget]')!;
  budget.value = String(workspace.clock().budget || '');
  budget.onchange = () => {
    workspace.setBudget(Number(budget.value));
    budget.value = String(workspace.clock().budget || '');
    renderClock();
  };
  renderClock();
  const annotations = createAnnotationSurface(currentFrame, {
    size,
    toolbarMount,
    onInput: (action) => send('annotation', { action }),
  });
  const preview = (iframe: HTMLIFrameElement, position: DeckPosition) =>
    iframe.contentWindow?.postMessage(
      { type: MESSAGE, command: 'preview', ...position },
      location.origin,
    );
  const liveURL = new URL(presentationURL('preview', at));
  liveURL.searchParams.set('motion', 'live');
  current.src = liveURL.href;
  next.src = presentationURL('preview', at);
  current.onload = () => preview(current, at);
  next.onload = () => preview(next, nextAt);
  addEventListener('message', (event) => {
    if (
      event.origin !== location.origin ||
      event.source !== window.opener ||
      event.data?.type !== MESSAGE
    )
      return;
    const data = event.data;
    if (data.command === 'annotation') {
      annotations.apply(data.action);
      return;
    }
    if (data.command !== 'state') return;
    if (typeof data.curtained === 'boolean') {
      curtained = data.curtained;
      curtainButton.textContent = curtained ? 'Restore screen' : 'Black screen';
      curtainButton.setAttribute('aria-pressed', String(curtained));
      mount.querySelector<HTMLElement>('.speaker-on-air')!.textContent = curtained
        ? 'Audience screen is black'
        : 'Audience screen on';
      mount.querySelector<HTMLElement>('.speaker-on-air')!.dataset.curtained = String(curtained);
    }
    if (
      !Number.isInteger(data.scene) ||
      !Number.isInteger(data.step) ||
      !scenes[data.scene] ||
      data.step < 0 ||
      data.step >= scenes[data.scene].steps
    )
      return;
    annotations.replace(data.annotations);
    const changedScene = at.scene !== data.scene;
    at = { scene: data.scene, step: data.step };
    const returnTo = workspace.returnTo();
    if (returning && returnTo?.sceneId === scenes[at.scene].id && returnTo.step === at.step) {
      returning = false;
      workspace.clearReturn();
      updateReturn();
    }
    lastState = Date.now();
    connected = true;
    connection.textContent = 'Connected to audience';
    videoState =
      validVideoState(data.video) && data.video.scene === scenes[at.scene].id
        ? data.video
        : undefined;
    videoSection.hidden = !videoState;
    toolbarMount.hidden = !!videoState;
    videoControls.render(videoState, connected);
    if (changedScene) privateNotes.value = workspace.note(scenes[at.scene].id);
    nextAt =
      at.step + 1 < scenes[at.scene].steps
        ? { scene: at.scene, step: at.step + 1 }
        : at.scene + 1 < scenes.length
          ? { scene: at.scene + 1, step: 0 }
          : at;
    preview(current, at);
    preview(next, nextAt);
    mount.querySelector('.speaker-position')!.textContent =
      `${at.scene + 1} / ${scenes.length} · Beat ${at.step + 1} / ${scenes[at.scene].steps} · ${scenes[at.scene].title}`;
    mount.querySelector('.speaker-next')!.textContent =
      nextAt === at ? 'End of deck' : `${scenes[nextAt.scene].title} · Beat ${nextAt.step + 1}`;
    notes.textContent =
      presenterNotes(scenes[at.scene], at.step) ||
      data.caption ||
      'No authored notes for this beat.';
  });
  const interval = setInterval(() => {
    renderClock();
    if (!window.opener || window.opener.closed) {
      connection.textContent = 'Audience window unavailable';
      connected = false;
      videoControls.render(videoState, false);
    } else if (!connected || Date.now() - lastState > 3000) send('state');
  }, 500);
  mount.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(
    (button) =>
      (button.onclick = () => {
        const action = button.dataset.action!;
        if (action === 'timer') {
          workspace.toggleClock();
          renderClock();
        } else if (action === 'reset') {
          workspace.resetClock();
          renderClock();
        } else if (action === 'find') finder.open(at.scene);
        else if (action === 'return') {
          const pos = workspace.returnTo();
          if (pos)
            returning = send('goTo', {
              scene: scenes.findIndex((s) => s.id === pos.sceneId),
              step: pos.step,
            });
        } else if (action === 'curtain') send('curtain', { visible: !curtained });
        else send(action);
      }),
  );
  addEventListener('keydown', (event) => {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      (event.target as Element)?.closest?.(
        'input,textarea,select,[contenteditable="true"],dialog[open]',
      )
    )
      return;
    if (event.key === ' ' && (event.target as Element)?.closest?.('button,a[href]')) return;
    if (!event.repeat && event.key === '/') {
      event.preventDefault();
      finder.open(at.scene);
      return;
    }
    if (!event.repeat && event.key === '.') {
      event.preventDefault();
      send('curtain', { visible: !curtained });
      return;
    }
    if (!event.repeat && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      if (videoState)
        send('video', {
          scene: at.scene,
          action: event.shiftKey ? { type: 'restart' } : videoToggleAction(videoState),
        });
      return;
    }
    const annotation = !event.repeat && annotationShortcut(event, annotations.state);
    if (annotation) {
      event.preventDefault();
      send('annotation', { action: annotation });
      return;
    }
    const action = navigationAction(event);
    if (action) {
      event.preventDefault();
      send(action);
    }
  });
  addEventListener(
    'pagehide',
    () => {
      clearInterval(interval);
      videoControls.destroy();
      finder.destroy();
      annotations.destroy();
    },
    { once: true },
  );
  send('state');
}
