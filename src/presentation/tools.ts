import type { Deck, DeckOptions } from '../core/deck.js';
import type { Scene } from '../core/types.js';
import type { StageSize } from '../core/size.js';
import { navigationAction } from '../core/navigation.js';
import { showPresenter, MESSAGE, presentationURL } from './presenter.js';
import { showPrintExport } from './print.js';
import { createAnnotationSurface } from './annotations.js';
import { annotationShortcut, type AnnotationAction } from './annotationState.js';
import {
  validVideoAction,
  videoToggleAction,
  type VideoAction,
  type VideoState,
} from './video/state.js';
import './stage.css';
import './presentation.css';
export { fitStage } from './layout.js';
export { capturePrintPage } from './print.js';
export { createAnnotationSurface } from './annotations.js';
export { annotationShortcut, type AnnotationAction } from './annotationState.js';

export const presentationView = () => new URL(location.href).searchParams.get('view');
/** Current preview plays authored motion; the look-ahead remains an instant still. */
export function previewDeckOptions(): DeckOptions {
  return {
    reduced: new URL(location.href).searchParams.get('motion') === 'live' ? undefined : true,
    navigation: false,
    buttons: false,
  };
}

/** Route auxiliary windows before constructing the audience deck. */
export async function startPresentationMode(
  mount: HTMLElement,
  scenes: readonly Scene[],
  title: string,
  options: { size?: Partial<StageSize> } = {},
): Promise<boolean> {
  if (presentationView() === 'presenter') {
    showPresenter(mount, scenes, title, options.size);
    return true;
  }
  if (presentationView() === 'export') {
    await showPrintExport(mount, scenes, title, options.size);
    return true;
  }
  if (presentationView() === 'remote') {
    const { showRemote } = await import('./remote/index.js');
    showRemote(mount, title);
    return true;
  }
  return false;
}

/** Tools own keyboard shortcuts and inter-window transport, never scene logic. */
export function installPresentationTools(
  deck: Deck,
  mount: HTMLElement,
  scenes?: readonly Scene[],
) {
  const events = new AbortController(),
    signal = events.signal;
  if (presentationView() === 'preview') {
    document.body.classList.add('presentation-preview');
    addEventListener(
      'message',
      (event) => {
        if (
          event.origin !== location.origin ||
          event.source !== parent ||
          event.data?.type !== MESSAGE ||
          event.data.command !== 'preview'
        )
          return;
        if (Number.isInteger(event.data.scene) && Number.isInteger(event.data.step))
          void deck.goTo(event.data.scene, event.data.step);
      },
      { signal },
    );
    return () => events.abort();
  }
  let speaker: Window | null = null;
  let remote: ReturnType<(typeof import('./remote/index.js'))['installRemoteHost']> | undefined;
  let remoteLoading: Promise<void> | undefined;
  let video: ReturnType<(typeof import('./video/host.js'))['createVideoHost']> | undefined;
  let videoLoading: Promise<NonNullable<typeof video>> | undefined;
  let videoVisible = false;
  let curtained = false;
  const curtain = document.createElement('div');
  curtain.className = 'presentation-curtain';
  curtain.hidden = true;
  curtain.setAttribute('aria-hidden', 'true');
  mount.append(curtain);
  const setCurtain = (visible: boolean) => {
    if (curtained === visible) return true;
    curtained = visible;
    curtain.hidden = !visible;
    document.body.classList.toggle('presentation-curtained', visible);
    if (visible) {
      annotate({ type: 'off' });
      video?.dispatch({ type: 'pause' });
    }
    dispatchEvent(new CustomEvent('presentation:curtain', { detail: { visible } }));
    publish();
    remote?.refreshState();
    return true;
  };
  const videoChanged = (state?: VideoState) => {
    const visible = !!state;
    if (videoVisible !== visible) {
      annotate({ type: 'clear' });
      annotate({ type: 'off' });
      videoVisible = visible;
      dispatchEvent(new CustomEvent('presentation:video', { detail: { visible } }));
    }
    if (!signal.aborted) {
      publish();
      remote?.refreshState();
    }
  };
  const ensureVideo = (): Promise<NonNullable<typeof video>> => {
    if (!videoLoading)
      videoLoading = import('./video/host.js')
        .then(({ createVideoHost }) => {
          if (signal.aborted) throw new Error('The presentation has closed.');
          video = createVideoHost(deck.surfaces.dom.parentElement!, videoChanged, () =>
            remote?.localControl(),
          );
          return video;
        })
        .catch((error) => {
          videoLoading = undefined;
          throw error;
        });
    return videoLoading;
  };
  const controlVideo = (action: VideoAction, scene = deck.position.scene) => {
    if (scene !== deck.position.scene || !scenes?.[scene]?.video) return;
    void ensureVideo()
      .then((host) => {
        if (scene === deck.position.scene && host.snapshot()?.scene === scenes[scene].id)
          host.dispatch(action);
      })
      .catch((error) => report((error as Error).message));
  };
  const annotations = createAnnotationSurface(deck.surfaces.dom.parentElement!, {
    size: deck.size,
    onInput: annotate,
  });
  annotations.apply({ type: 'scene', scene: deck.position.scene });
  function annotate(action: AnnotationAction, nonce?: string): boolean {
    if (!annotations.apply(action)) return false;
    if (speaker && !speaker.closed)
      speaker.postMessage({ type: MESSAGE, command: 'annotation', action }, location.origin);
    remote?.annotation(action, nonce);
    return true;
  }
  const status = document.createElement('div');
  status.className = 'presentation-status';
  status.setAttribute('role', 'status');
  status.hidden = true;
  mount.append(status);
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  const report = (message: string) => {
    status.textContent = message;
    status.hidden = false;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.hidden = true), 6500);
  };
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await mount.requestFullscreen();
    } catch {
      report('Fullscreen was unavailable. Use the browser fullscreen control.');
    }
  };
  const publish = () => {
    // Publish at the start of motion, not after it has finished. Duplicate
    // heartbeat states are harmless: Deck preserves its active timeline.
    if (!speaker || speaker.closed || deck.position.scene < 0) return;
    speaker.postMessage(
      {
        type: MESSAGE,
        command: 'state',
        ...deck.position,
        annotations: annotations.snapshot(),
        video: video?.snapshot(),
        curtained,
        caption:
          deck.surfaces.dom.querySelector('[data-handoff-prose="caption"]')?.textContent ?? '',
      },
      location.origin,
    );
  };
  const openPresenter = () => {
    if (speaker && !speaker.closed) {
      speaker.focus();
      void publish();
      return;
    }
    const url = new URL(presentationURL('presenter', deck.position));
    speaker = window.open(url.href, 'explanim-presenter', 'popup,width=1440,height=940');
    if (!speaker) report('Allow popups for this site, then press S again.');
  };
  const openExport = () => {
    const popup = window.open(presentationURL('export'), '_blank');
    if (!popup) report('Allow popups for this site, then press E again.');
  };
  const openRemote = () => {
    if (remote) return remote.open();
    if (!remoteLoading)
      remoteLoading = import('./remote/index.js')
        .then(async ({ installRemoteHost }) => {
          if (signal.aborted) return;
          remote = installRemoteHost(deck, mount, {
            scenes,
            annotations: { snapshot: annotations.snapshot, apply: annotate },
            video: {
              snapshot: () => video?.snapshot(),
              apply: (action) => video?.dispatch(action) ?? false,
            },
            curtain: { snapshot: () => curtained, apply: setCurtain },
            report,
          });
          await remote.open();
        })
        .catch(() => report('Remote control could not be opened.'))
        .finally(() => {
          remoteLoading = undefined;
        });
    return remoteLoading;
  };
  // Capture local input before Deck handles it. A delayed phone command must
  // never undo a deliberate correction made at the presentation computer.
  addEventListener(
    'keydown',
    (event) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.repeat ||
        (event.target as Element)?.closest?.('input,textarea,select,[contenteditable="true"]')
      )
        return;
      if (event.shiftKey && event.key.toLowerCase() === 'r') {
        event.preventDefault();
        remote?.takeOver();
        return;
      }
      if (event.key === '.') {
        event.preventDefault();
        remote?.localControl();
        setCurtain(!curtained);
        return;
      }
      if ((event.target as Element)?.closest?.('dialog[open]')) return;
      if (navigationAction(event) || ['g', 'G', 'd', 'D', '.'].includes(event.key))
        remote?.localControl();
    },
    { signal, capture: true },
  );
  mount.addEventListener(
    'click',
    (event) => {
      if ((event.target as Element)?.closest?.('.deck-controls')) remote?.localControl();
    },
    { signal, capture: true },
  );
  addEventListener(
    'keydown',
    (event) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.repeat ||
        (event.target as Element)?.closest?.(
          'input,textarea,select,[contenteditable="true"],dialog[open]',
        )
      )
        return;
      const annotation = annotationShortcut(event, annotations.state);
      if (annotation) {
        event.preventDefault();
        annotate(annotation);
        return;
      }
      const action = (
        {
          s: () => openPresenter(),
          e: openExport,
          f: fullscreen,
          r: openRemote,
          d: () =>
            controlVideo(
              event.shiftKey ? { type: 'restart' } : videoToggleAction(video?.snapshot()),
            ),
        } as Record<string, () => unknown>
      )[event.key.toLowerCase()];
      if (action) {
        event.preventDefault();
        action();
      }
    },
    { signal },
  );
  let cueScene = -1;
  const stopProgress = deck.onProgress(() => {
    annotate({ type: 'scene', scene: deck.position.scene });
    const at = deck.position;
    if (cueScene !== at.scene) {
      cueScene = at.scene;
      const scene = scenes?.[at.scene];
      if (scene?.video)
        void ensureVideo()
          .then((host) => {
            if (cueScene !== at.scene) return;
            host.select({ scene: scene.id, title: scene.title, video: scene.video! });
            if (curtained) host.dispatch({ type: 'pause' });
          })
          .catch((error) => report((error as Error).message));
      else video?.select();
    }
    publish();
  });
  signal.addEventListener('abort', stopProgress, { once: true });
  addEventListener(
    'message',
    (event) => {
      if (
        event.origin !== location.origin ||
        event.source !== speaker ||
        event.data?.type !== MESSAGE
      )
        return;
      if (event.data.command === 'annotation') {
        if (event.data.action?.type !== 'scene') annotate(event.data.action);
        return;
      }
      if (
        event.data.command === 'video' &&
        Number.isInteger(event.data.scene) &&
        validVideoAction(event.data.action)
      ) {
        remote?.localControl();
        controlVideo(event.data.action, event.data.scene);
        return;
      }
      if (event.data.command === 'curtain' && typeof event.data.visible === 'boolean') {
        remote?.localControl();
        setCurtain(event.data.visible);
        return;
      }
      if (event.data.command === 'goTo') {
        const { scene, step = 0 } = event.data;
        if (
          Number.isInteger(scene) &&
          Number.isInteger(step) &&
          scene >= 0 &&
          scene < deck.catalog.length &&
          step >= 0 &&
          step < deck.catalog[scene].steps
        ) {
          remote?.localControl();
          void deck.goTo(scene, step);
        }
        return;
      }
      const actions: Record<string, () => void> = {
        next: () => {
          remote?.localControl();
          deck.next();
        },
        prev: () => {
          remote?.localControl();
          deck.prev();
        },
        nextScene: () => {
          remote?.localControl();
          deck.nextScene();
        },
        prevScene: () => {
          remote?.localControl();
          deck.prevScene();
        },
        state: () => void publish(),
        focus: () => window.focus(),
      };
      actions[event.data.command]?.();
    },
    { signal },
  );
  return () => {
    events.abort();
    clearTimeout(statusTimer);
    video?.destroy();
    annotations.destroy();
    remote?.destroy();
    curtain.remove();
    document.body.classList.remove('presentation-curtained');
    status.remove();
  };
}
