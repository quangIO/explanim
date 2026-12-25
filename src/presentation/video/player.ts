import type { VideoDefinition, VideoPlayer, VideoPlayerEvents } from './controller.js';
import { videoURL } from './state.js';

interface YouTubePlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getIframe(): HTMLIFrameElement;
  destroy(): void;
}
interface YouTubeOptions {
  host: string;
  videoId: string;
  width: string;
  height: string;
  playerVars: Record<string, string | number>;
  events: {
    onReady(event: { target: YouTubePlayer }): void;
    onStateChange(event: { target: YouTubePlayer; data: number }): void;
    onAutoplayBlocked(): void;
    onError(): void;
  };
}
interface YouTubeAPI {
  Player: new (element: HTMLElement, options: YouTubeOptions) => YouTubePlayer;
}
type YouTubeWindow = Window & {
  YT?: YouTubeAPI;
  onYouTubeIframeAPIReady?: () => void;
};

let apiLoading: Promise<YouTubeAPI> | undefined;
const aborted = () => new DOMException('Video slide closed.', 'AbortError');

/** Load the official API once, and only when an audience video needs it. */
function youtubeAPI(): Promise<YouTubeAPI> {
  const host = window as YouTubeWindow;
  if (host.YT?.Player) return Promise.resolve(host.YT);
  if (apiLoading) return apiLoading;
  const loading = new Promise<YouTubeAPI>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    const previous = host.onYouTubeIframeAPIReady;
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      script.onerror = null;
      if (host.onYouTubeIframeAPIReady === ready) host.onYouTubeIframeAPIReady = previous;
      if (error || !host.YT?.Player) {
        script.remove();
        reject(error ?? new Error('YouTube did not initialize.'));
      } else resolve(host.YT);
    };
    const ready = () => {
      try {
        previous?.();
      } finally {
        finish();
      }
    };
    const timeout = setTimeout(() => finish(new Error('YouTube could not be reached.')), 15000);
    host.onYouTubeIframeAPIReady = ready;
    script.onerror = () => finish(new Error('YouTube could not be reached.'));
    document.head.append(script);
  });
  apiLoading = loading;
  void loading.catch(() => {
    if (apiLoading === loading) apiLoading = undefined;
  });
  return loading;
}

async function youtubePlayer(
  mount: HTMLElement,
  definition: VideoDefinition,
  events: VideoPlayerEvents,
  signal: AbortSignal,
): Promise<VideoPlayer> {
  const api = await youtubeAPI();
  if (signal.aborted) throw aborted();
  if (definition.video.source.type !== 'youtube') throw new Error('Expected a YouTube video.');
  const id = definition.video.source.id;
  const startSeconds = definition.video.startSeconds ?? 0;
  return new Promise<VideoPlayer>((resolve, reject) => {
    const container = document.createElement('div');
    container.className = 'presentation-video-instance';
    const slot = document.createElement('div');
    container.append(slot);
    mount.replaceChildren(container);
    let instance: YouTubePlayer | undefined;
    let disposed = false;
    let settled = false;
    let volume: ReturnType<typeof setInterval> | undefined;
    const destroy = () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(timeout);
      clearInterval(volume);
      signal.removeEventListener('abort', cancel);
      try {
        instance?.destroy();
      } finally {
        container.remove();
      }
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      destroy();
      reject(error);
    };
    const cancel = () => {
      if (settled) destroy();
      else fail(aborted());
    };
    const timeout = setTimeout(() => fail(new Error('The video player did not load.')), 20000);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      instance = new api.Player(slot, {
        host: 'https://www.youtube-nocookie.com',
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: {
          // The controller requests playback only after muting the player.
          autoplay: 0,
          start: startSeconds,
          controls: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: location.origin,
          rel: 0,
        },
        events: {
          onReady({ target }) {
            if (disposed || signal.aborted || settled) return;
            clearTimeout(timeout);
            settled = true;
            const iframe = target.getIframe();
            iframe.title = definition.title;
            iframe.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
            iframe.allowFullscreen = true;
            iframe.referrerPolicy = 'strict-origin-when-cross-origin';
            // YouTube has no documented volume-change event. Poll only while this
            // player exists; unchanged state never produces a remote publication.
            volume = setInterval(() => events.muted(target.isMuted()), 1000);
            events.status('ready');
            resolve({
              play: () => target.playVideo(),
              pause: () => target.pauseVideo(),
              restart: () => target.seekTo(startSeconds, true),
              mute: (muted) => {
                if (muted) target.mute();
                else target.unMute();
                events.muted(muted);
              },
              destroy,
            });
          },
          onStateChange({ target, data }) {
            if (disposed) return;
            const status = (
              {
                '-1': 'ready',
                0: 'ended',
                1: 'playing',
                2: 'paused',
                3: 'buffering',
                5: 'ready',
              } as const
            )[data as -1 | 0 | 1 | 2 | 3 | 5];
            if (status) events.status(status);
            if (settled) events.muted(target.isMuted());
          },
          onAutoplayBlocked: () => {
            if (!disposed) events.status('blocked');
          },
          onError: () => {
            if (!settled) fail(new Error('YouTube cannot play this video.'));
            else if (!disposed) events.status('error');
          },
        },
      });
    } catch (error) {
      fail(error instanceof Error ? error : new Error('The video player could not start.'));
    }
  });
}

function filePlayer(
  mount: HTMLElement,
  definition: VideoDefinition,
  events: VideoPlayerEvents,
  signal: AbortSignal,
): VideoPlayer {
  if (signal.aborted) throw aborted();
  if (definition.video.source.type !== 'file') throw new Error('Expected a video file.');
  const startSeconds = definition.video.startSeconds ?? 0;
  const video = document.createElement('video');
  const listeners = new AbortController();
  const on = (name: string, status: Parameters<VideoPlayerEvents['status']>[0]) =>
    video.addEventListener(name, () => events.status(status), { signal: listeners.signal });
  video.controls = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.muted = definition.video.muted ?? true;
  if (definition.video.poster) video.poster = definition.video.poster;
  video.addEventListener(
    'loadedmetadata',
    () => {
      if (startSeconds) video.currentTime = startSeconds;
      events.status('ready');
    },
    { once: true, signal: listeners.signal },
  );
  on('playing', 'playing');
  on('pause', 'paused');
  on('waiting', 'buffering');
  on('ended', 'ended');
  on('error', 'error');
  video.addEventListener('volumechange', () => events.muted(video.muted), {
    signal: listeners.signal,
  });
  let disposed = false;
  const destroy = () => {
    if (disposed) return;
    disposed = true;
    listeners.abort();
    signal.removeEventListener('abort', destroy);
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  };
  signal.addEventListener('abort', destroy, { once: true });
  video.src = videoURL(definition.video.source, startSeconds);
  mount.replaceChildren(video);
  return {
    play: () => video.play(),
    pause: () => video.pause(),
    restart: () => {
      video.currentTime = startSeconds;
    },
    mute: (muted) => {
      video.muted = muted;
    },
    destroy,
  };
}

export async function createVideoPlayer(
  mount: HTMLElement,
  definition: VideoDefinition,
  events: VideoPlayerEvents,
  signal: AbortSignal,
): Promise<VideoPlayer> {
  return definition.video.source.type === 'youtube'
    ? youtubePlayer(mount, definition, events, signal)
    : filePlayer(mount, definition, events, signal);
}
