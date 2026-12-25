import type { VideoSource } from '../../core/media.js';

export type VideoStatus =
  | 'loading'
  | 'ready'
  | 'playing'
  | 'buffering'
  | 'paused'
  | 'ended'
  | 'blocked'
  | 'error';

/** Small, serializable playback state. Media and player objects stay in the audience. */
export interface VideoState {
  scene: string;
  title: string;
  source: VideoSource;
  startSeconds?: number;
  status: VideoStatus;
  muted: boolean;
}

export type VideoAction =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'restart' }
  | { type: 'mute'; muted: boolean };

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const sourceURL = (value: unknown): value is string => {
  if (typeof value !== 'string' || !value || value.length > 2048) return false;
  try {
    const url = new URL(value, 'https://explanim.invalid/');
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
};

export function validVideoSource(value: unknown): value is VideoSource {
  if (!record(value)) return false;
  return value.type === 'youtube'
    ? typeof value.id === 'string' && /^[\w-]{11}$/.test(value.id)
    : value.type === 'file' && sourceURL(value.src);
}

export const validVideoStart = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function validVideoAction(value: unknown): value is VideoAction {
  return (
    record(value) &&
    ((typeof value.type === 'string' && ['play', 'pause', 'restart'].includes(value.type)) ||
      (value.type === 'mute' && typeof value.muted === 'boolean'))
  );
}

export function validVideoState(value: unknown): value is VideoState {
  return (
    record(value) &&
    typeof value.scene === 'string' &&
    /^[\w-]{1,100}$/.test(value.scene) &&
    typeof value.title === 'string' &&
    value.title.length <= 512 &&
    validVideoSource(value.source) &&
    (value.startSeconds === undefined || validVideoStart(value.startSeconds)) &&
    typeof value.status === 'string' &&
    ['loading', 'ready', 'playing', 'buffering', 'paused', 'ended', 'blocked', 'error'].includes(
      value.status,
    ) &&
    typeof value.muted === 'boolean'
  );
}

export const videoActionKey = (action: VideoAction): string =>
  action.type === 'mute' ? JSON.stringify(['mute', action.muted]) : action.type;

export const videoIsPlaying = (state?: VideoState): boolean =>
  state?.status === 'playing' || state?.status === 'buffering';

export const videoToggleAction = (state?: VideoState): VideoAction =>
  videoIsPlaying(state)
    ? { type: 'pause' }
    : { type: state?.status === 'ended' ? 'restart' : 'play' };

export const videoURL = (source: VideoSource, startSeconds = 0): string => {
  if (source.type === 'youtube')
    return `https://www.youtube.com/watch?v=${source.id}${startSeconds ? `&t=${startSeconds}s` : ''}`;
  return startSeconds ? `${source.src.split('#')[0]}#t=${startSeconds}` : source.src;
};

export const videoStatusText = (status: VideoStatus): string =>
  ({
    loading: 'Loading video…',
    ready: 'Ready to play',
    playing: 'Playing',
    buffering: 'Buffering…',
    paused: 'Paused',
    ended: 'Video finished',
    blocked: 'Press Play to start',
    error: 'Video unavailable',
  })[status];
