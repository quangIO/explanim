import { Deck, type DeckOptions, type DeckProgress } from '../core/deck.js';
import type { Scene } from '../core/types.js';
import type { TransitionReport } from '../core/diagnostics.js';
import { loadStageFonts } from './fonts.js';
import { fitStage } from './layout.js';
import {
  installPresentationTools,
  presentationView,
  previewDeckOptions,
  startPresentationMode,
} from './tools.js';

export interface MountDeckOptions extends DeckOptions {
  fit?: boolean;
  tools?: boolean;
  /** Opt in explicitly, or use ?debug=1 in the Vite development server. */
  debug?: boolean;
  /** Color scheme applied to the host element and export views. Defaults to `'dark'`. */
  theme?: 'dark' | 'light';
  onProgress?: (progress: DeckProgress) => void;
}
export interface MountedDeck {
  readonly deck: Deck;
  readonly ready: Promise<void>;
  destroy(): void;
}

export interface PresentationOptions extends MountDeckOptions {
  title?: string;
  /** Pass the entry module's import.meta.hot to release the deck on replacement. */
  hot?: { dispose(callback: () => void): void };
}

/** Present one slide or a deck in the standard example host. */
export function present(slides: Scene | readonly Scene[], options?: PresentationOptions) {
  const mount = document.getElementById('app');
  if (!mount) throw new Error('present() requires a host element with id="app"');
  return mountPresentation(mount, 'id' in slides ? [slides] : slides, options);
}

/** Audience/embedded deck with one owner for resizing, tools and teardown. */
export function mountDeck(
  mount: HTMLElement,
  scenes: readonly Scene[],
  options: MountDeckOptions = {},
): MountedDeck {
  if (options.theme) mount.dataset.theme = options.theme;
  const debug =
    import.meta.env.DEV &&
    presentationView() !== 'preview' &&
    (options.debug ?? new URL(location.href).searchParams.get('debug') === '1');
  let inspector: { destroy(): void; transition(report: TransitionReport): void } | undefined;
  let disposed = false;
  const deck = new Deck(mount, scenes, {
    ...(presentationView() === 'preview' ? previewDeckOptions() : {}),
    ...options,
    profile: options.profile || debug,
    onTransition: debug
      ? (report) => {
          options.onTransition?.(report);
          inspector?.transition(report);
        }
      : options.onTransition,
  });
  const stopProgress = options.onProgress ? deck.onProgress(options.onProgress) : undefined;
  const stopFit =
    options.fit === false ? undefined : fitStage(deck.surfaces.dom.parentElement!, deck.size);
  const stopTools =
    options.tools === false ? undefined : installPresentationTools(deck, mount, scenes);
  const ready = (async () => {
    if (import.meta.env.DEV && debug) {
      const { installDevtools } = await import('../devtools/index.js');
      if (!disposed) inspector = installDevtools(deck, mount);
    }
    await loadStageFonts(deck.surfaces.dom);
    if (!disposed) await deck.start();
  })();
  return {
    deck,
    ready,
    destroy() {
      if (disposed) return;
      disposed = true;
      inspector?.destroy();
      stopProgress?.();
      stopFit?.();
      stopTools?.();
      deck.destroy();
    },
  };
}

/** Route presenter/export windows, then mount the audience deck. */
export async function mountPresentation(
  mount: HTMLElement,
  scenes: readonly Scene[],
  { title = document.title, hot, ...options }: PresentationOptions = {},
): Promise<MountedDeck | null> {
  if (options.theme) {
    mount.dataset.theme = options.theme;
    document.documentElement.dataset.theme = options.theme;
  }
  if (presentationView() === 'render') {
    const { mountRenderer } = await import('./render.js');
    mountRenderer(mount, scenes, options.size);
    return null;
  }
  if (await startPresentationMode(mount, scenes, title, { size: options.size })) return null;
  const session = mountDeck(mount, scenes, options);
  try {
    hot?.dispose(session.destroy);
    await session.ready;
    return session;
  } catch (error) {
    session.destroy();
    throw error;
  }
}
